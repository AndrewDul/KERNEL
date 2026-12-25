import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Vec2 } from '../movement.js';
import { toWorld, type BoxFootprint } from '../structures.js';
import type { BuildingPlan } from './buildings.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import type { Triple } from './modelFile.js';
import { buildBoneMesh, type BoneMesh } from './boneMesh.js';
import { buildPart, forgetModel, loadModel, type ModelPart } from './villageGlb.js';
import { frameQueue } from './villageLoader.js';
import { fetchVillage } from './worldFile.js';

/** Punkt wnętrza z tools/village/interiors.py, w osiach domu: przód z drzwiami to +Z, podłoga to 0. */
export interface InteriorAnchor {
  kind: string;
  at: Triple;
  /** Obrót w stopniach. */
  yaw: number;
  id?: string;
  table?: string;
  chair?: string;
  /** Miejsce naczyń przed siedzącym oraz kierunek, po którym się je rozkłada. */
  place?: [number, number];
  side?: [number, number];
  size?: [number, number];
  scale?: number;
}

export interface InteriorSolid {
  x: number;
  z: number;
  y0: number;
  y1: number;
  hx: number;
  hz: number;
  yaw: number;
  tag: string | null;
}

export type InteriorFile = Readonly<
  Record<string, { anchors: InteriorAnchor[]; solids: InteriorSolid[] }>
>;

const DEGREES = Math.PI / 180;

/** Miejsce w świecie: położenie, wysokość i kierunek patrzenia. */
export interface Spot extends Vec2 {
  y: number;
  yaw: number;
}

/** Układ jednego wnętrza przeliczony na świat. Nie dotyka silnika, więc czytają go też testy. */
export class InteriorPlan {
  readonly house: string;
  readonly origin: Spot;
  readonly anchors: readonly InteriorAnchor[];
  readonly solids: readonly (BoxFootprint & { tag: string; height: number })[];

  constructor(plan: Pick<BuildingPlan, 'id' | 'x' | 'z' | 'yaw' | 'floor'>, file: InteriorFile) {
    const { anchors, solids } = file[plan.id] ?? { anchors: [], solids: [] };
    this.house = plan.id;
    this.origin = { x: plan.x, y: plan.floor, z: plan.z, yaw: plan.yaw * DEGREES };
    this.anchors = anchors;
    this.solids = solids.map(({ x, z, hx, hz, yaw, tag, y1 }) => ({
      ...toWorld(this.#frame, x, z),
      yaw: this.origin.yaw + yaw * DEGREES,
      halfX: hx,
      halfZ: hz,
      tag: tag ?? '',
      height: y1,
    }));
  }

  get #frame(): Vec2 & { yaw: number } {
    return this.origin;
  }

  /** Punkt domu w świecie. */
  place([x, y, z]: Triple, yaw = 0): Spot {
    return { ...toWorld(this.#frame, x, z), y: this.origin.y + y, yaw: this.origin.yaw + yaw };
  }

  find(kind: string, id: string): InteriorAnchor {
    const anchor = this.anchors.find((other) => other.kind === kind && other.id === id);
    if (anchor === undefined) {
      throw new Error(`Wnętrze ${this.house} nie ma punktu ${kind} ${id}.`);
    }
    return anchor;
  }

  spot(kind: string, id: string): Spot {
    const { at, yaw } = this.find(kind, id);
    return this.place(at, yaw * DEGREES);
  }

  /** Miejsce pracy albo oglądania. */
  use(id: string): Spot {
    return this.spot('use', id);
  }

  all(kind: string): readonly InteriorAnchor[] {
    return this.anchors.filter((anchor) => anchor.kind === kind);
  }
}

export async function loadInteriors(): Promise<InteriorFile> {
  return JSON.parse(new TextDecoder().decode(await fetchVillage('wnetrza.json'))) as InteriorFile;
}

/** Metry na piksel, od których wystarcza uproszczony wariant. */
const FAR_PIXEL = 0.024;

/** Jeden wariant szczegółów: węzły ruchomych części, wspólna siatka mebli i osobne szyby. */
interface FurnitureLevel {
  parts: ReadonlyMap<string, { node: TransformNode; pivot: Triple }>;
  /** Węzły w kolejności kości siatki. */
  solid: readonly TransformNode[];
  matrices: Float32Array;
  body: BoneMesh;
  glass: readonly Mesh[];
}

/** Meble jednego domu. Rysują się tylko przy odsłoniętym dachu, a ruchome części mają własne węzły. */
export class Interior {
  readonly plan: InteriorPlan;
  readonly node: TransformNode;
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #firstLod: number;
  #levels: FurnitureLevel[] = [];
  #level = 0;
  #isShown = false;
  readonly #casters: AbstractMesh[] = [];
  /** Wywoływane po wczytaniu siatek sektora i przed ich usunięciem. */
  onLoad: ((isLoaded: boolean) => void) | undefined;

  constructor(plan: InteriorPlan, scene: Scene, materials: VillageMaterials, firstLod: number) {
    this.plan = plan;
    this.#scene = scene;
    this.#materials = materials;
    this.#firstLod = Math.min(1, firstLod);
    const { x, y, z, yaw } = plan.origin;
    this.node = new TransformNode(`wnętrze ${plan.house}`, scene);
    this.node.position.set(x, y, z);
    this.node.rotation.y = yaw;
  }

  get isLoaded(): boolean {
    return this.#levels.length > 0;
  }

  get isShown(): boolean {
    return this.#isShown;
  }

  async load(): Promise<SectorContent> {
    const letter = this.plan.house.slice(-1);
    const names = (this.#firstLod === 0 ? [0, 1] : [1]).map(
      (level) => `wnetrze_${letter}_LOD${String(level)}`,
    );
    const models = await Promise.all(names.map((name) => loadModel(name)));
    names.forEach(forgetModel);
    const state = { isGone: false };
    const levels = await frameQueue.run(() =>
      models.map((model) => {
        const parts = new Map<string, { node: TransformNode; pivot: Triple }>();
        const glass: Mesh[] = [];
        const isGlass = ({ material }: ModelPart): boolean => material === 'Glass';
        for (const part of model.parts) {
          const name = `${this.plan.house}/${part.name}`;
          let node: TransformNode;
          if (isGlass(part)) {
            const mesh = buildPart(name, part, this.#scene, this.#materials.roomGlass);
            glass.push(mesh);
            node = mesh;
          } else {
            node = new TransformNode(name, this.#scene);
          }
          node.parent = this.node;
          node.position.fromArray(part.pivot);
          parts.set(isGlass(part) ? `${part.name}/szyba` : part.name, { node, pivot: part.pivot });
        }
        const own = model.parts.filter((part) => !isGlass(part));
        const matrices = new Float32Array(own.length * 16);
        return {
          parts,
          glass,
          matrices,
          solid: own.map(({ name }) => parts.get(name)?.node ?? this.node),
          body: buildBoneMesh(`${this.plan.house}/meble`, own, 1, matrices, this.#scene, this.#materials.room),
        };
      }),
    );
    if (!state.isGone) {
      this.#levels = levels;
      this.#apply();
      this.onLoad?.(true);
    }
    return {
      dispose: () => {
        state.isGone = true;
        this.onLoad?.(false);
        this.#levels = [];
        this.#casters.length = 0;
        for (const { parts, body } of levels) {
          body.mesh.skeleton?.dispose();
          body.mesh.dispose();
          for (const { node } of parts.values()) {
            node.dispose();
          }
        }
      },
    };
  }

  /** Przestawia ruchomą część w obu wariantach: przesunięcie od miejsca spoczynku i obrót. */
  move(name: string, change: (part: TransformNode, pivot: Triple) => void): void {
    for (const { parts } of this.#levels) {
      for (const key of [name, `${name}/szyba`]) {
        const part = parts.get(key);
        if (part !== undefined) {
          change(part.node, part.pivot);
        }
      }
    }
  }

  readonly casters = (): readonly AbstractMesh[] => this.#casters;

  update(open: number, pixelSize: number): void {
    const isShown = open > 0 && this.isLoaded;
    const level = this.#levels.length > 1 && pixelSize > FAR_PIXEL ? 1 : 0;
    if (isShown !== this.#isShown || level !== this.#level) {
      this.#isShown = isShown;
      this.#level = level;
      this.#apply();
    }
    const furniture = this.#isShown ? this.#levels[this.#level] : undefined;
    if (furniture !== undefined) {
      furniture.solid.forEach((node, index) => {
        node.computeWorldMatrix(true).copyToArray(furniture.matrices, index * 16);
      });
      furniture.body.send();
    }
  }

  #apply(): void {
    this.#casters.length = 0;
    this.node.setEnabled(this.#isShown);
    for (const [index, { body, glass }] of this.#levels.entries()) {
      const isOn = this.#isShown && index === this.#level;
      body.mesh.setEnabled(isOn);
      for (const pane of glass) {
        pane.setEnabled(isOn);
      }
      if (isOn) {
        this.#casters.push(body.mesh);
      }
    }
  }
}

/** Wnętrza wczytują się razem z sektorem domu. */
export class Interiors {
  readonly all: readonly Interior[];

  constructor(interiors: readonly Interior[], buildings: readonly BuildingPlan[]) {
    this.all = interiors;
    this.#sectors = new Map(buildings.map(({ id, sector }) => [id, sector]));
  }

  readonly #sectors: ReadonlyMap<string, string>;

  of(house: string): Interior {
    const interior = this.all.find(({ plan }) => plan.house === house);
    if (interior === undefined) {
      throw new Error(`Dom ${house} nie ma wnętrza.`);
    }
    return interior;
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    const own = this.all.filter(({ plan }) => this.#sectors.get(plan.house) === sector);
    if (own.length === 0) {
      return undefined;
    }
    const contents = await Promise.all(own.map((interior) => interior.load()));
    return {
      dispose: () => {
        for (const content of contents) {
          content.dispose();
        }
      },
    };
  };

  readonly casters = (): AbstractMesh[] => this.all.flatMap((interior) => [...interior.casters()]);
}
