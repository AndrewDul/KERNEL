import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { floorHalfDepth, planeOffset, type ViewArea } from '../view.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import { buildPart, loadModel, type ModelPart } from './villageGlb.js';
import { loadWorldFile } from './worldFile.js';

/** Model powielany w wielu miejscach. Opisy zapisuje world.py. */
export interface ModelPlan {
  radius: number;
  height: number;
  /** Drzewa kołyszą się na wietrze. */
  tree?: boolean;
  /** Drobiazg, który nie rzuca cienia na niższych ustawieniach. */
  small?: boolean;
}

interface ObjectsMeta {
  models: string[];
}

/** Liczby na jeden egzemplarz w pliku sektora: x, y, z, obrót w radianach i skala. */
const STRIDE = 5;
const MATRIX = 16;
/** Kadr może się przesunąć o tyle metrów, zanim lista widocznych egzemplarzy się odświeży. */
const SLACK = 2.5;
/** Wysokości kadru w metrach, od których wystarcza kolejny uproszczony wariant. */
const LOD_HEIGHTS = [15, 25] as const;
const LEVELS = 3;

export function lodFor(view: ViewArea, first: number): number {
  const height = view.halfHeight * 2;
  const level = height < LOD_HEIGHTS[0] ? 0 : height < LOD_HEIGHTS[1] ? 1 : 2;
  return Math.min(LEVELS - 1, Math.max(first, level));
}

interface Chunk {
  matrices: Float32Array;
  /** Środek i promień każdego egzemplarza: x, y, z, r. */
  bounds: Float32Array;
}

/** Wszystkie wczytane egzemplarze jednego modelu, rysowane jednym poleceniem na materiał. */
class Kind {
  readonly name: string;
  readonly plan: ModelPlan;
  readonly chunks = new Set<Chunk>();
  readonly #scene: Scene;
  readonly #materialFor: (part: ModelPart) => Material;
  readonly #levels: (Mesh[] | 'loading' | undefined)[] = [];
  #buffer = new Float32Array(0);
  #shown: Mesh[] = [];
  visible = 0;

  constructor(
    name: string,
    plan: ModelPlan,
    scene: Scene,
    materialFor: (part: ModelPart) => Material,
  ) {
    this.name = name;
    this.plan = plan;
    this.#scene = scene;
    this.#materialFor = materialFor;
  }

  get meshes(): readonly Mesh[] {
    return this.visible > 0 ? this.#shown : [];
  }

  isReady(level: number): boolean {
    return Array.isArray(this.#levels[level]);
  }

  async load(level: number): Promise<void> {
    if (this.#levels[level] !== undefined) {
      return;
    }
    this.#levels[level] = 'loading';
    try {
      const model = await loadModel(`${this.name}_LOD${String(level)}`);
      if (this.#scene.isDisposed) {
        return;
      }
      this.#levels[level] = model.parts.map((part) => {
        const mesh = buildPart(
          `${this.name}/${part.name}`,
          part,
          this.#scene,
          this.#materialFor(part),
          true,
        );
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.doNotSyncBoundingInfo = true;
        mesh.freezeWorldMatrix();
        mesh.setEnabled(false);
        return mesh;
      });
    } catch (error) {
      this.#levels[level] = undefined;
      throw error;
    }
  }

  /** Zbiera macierze egzemplarzy blisko kadru. */
  gather(view: ViewArea, level: number): void {
    const meshes = this.#levels[level];
    if (!Array.isArray(meshes)) {
      return;
    }
    let total = 0;
    for (const { bounds } of this.chunks) {
      total += bounds.length / 4;
    }
    if (this.#buffer.length < total * MATRIX) {
      this.#buffer = new Float32Array(Math.ceil(total * 1.5) * MATRIX);
    }
    let count = 0;
    for (const { bounds, matrices } of this.chunks) {
      for (let i = 0; i < bounds.length / 4; i++) {
        const x = bounds[i * 4] ?? 0;
        const y = bounds[i * 4 + 1] ?? 0;
        const z = bounds[i * 4 + 2] ?? 0;
        const radius = bounds[i * 4 + 3] ?? 0;
        if (isNeeded(view, x, y, z, radius)) {
          this.#buffer.set(
            matrices.subarray(i * MATRIX, (i + 1) * MATRIX),
            count * MATRIX,
          );
          count += 1;
        }
      }
    }
    if (this.#shown !== meshes) {
      for (const mesh of this.#shown) {
        mesh.setEnabled(false);
      }
    }
    for (const mesh of meshes) {
      if (count > 0) {
        mesh.thinInstanceSetBuffer(
          'matrix',
          this.#buffer.subarray(0, count * MATRIX),
          MATRIX,
          false,
        );
      }
      mesh.setEnabled(count > 0);
    }
    this.#shown = meshes;
    this.visible = count;
  }
}

/** Czy przedmiot widać w kadrze albo wpada w niego jego cień. Słońce świeci z południowego zachodu. */
function isNeeded(view: ViewArea, x: number, y: number, z: number, radius: number): boolean {
  const { right, up } = planeOffset(view, x, y, z);
  const reach = radius + SLACK;
  return (
    right < view.halfWidth + reach &&
    right > -view.halfWidth - reach - radius * 1.4 &&
    Math.abs(up) < floorHalfDepth(view) + reach * Math.sqrt(3)
  );
}

/** Drzewa, płoty, kamienie i inne przedmioty wsi rysowane w wielu kopiach. */
export class Instances {
  readonly #kinds = new Map<string, Kind>();
  readonly #scene: Scene;
  readonly #firstLod: number;
  readonly #castsSmall: boolean;
  readonly #casters: AbstractMesh[] = [];
  readonly #plans: Readonly<Record<string, ModelPlan>>;
  readonly #materials: VillageMaterials;
  #last = { x: Infinity, z: 0, height: 0, level: -1 };
  #isDirty = true;
  #level = 0;

  constructor(
    scene: Scene,
    plans: Readonly<Record<string, ModelPlan>>,
    materials: VillageMaterials,
    options: { firstLod: number; castsSmall: boolean },
  ) {
    this.#scene = scene;
    this.#plans = plans;
    this.#materials = materials;
    this.#firstLod = options.firstLod;
    this.#castsSmall = options.castsSmall;
  }

  #kind(name: string): Kind {
    let kind = this.#kinds.get(name);
    if (kind === undefined) {
      const plan = this.#plans[name];
      if (plan === undefined) {
        throw new Error(`Spis świata nie opisuje modelu ${name}.`);
      }
      const { leaf, tree, solid } = this.#materials;
      kind = new Kind(name, plan, this.#scene, (part) =>
        part.material === 'Leaf' ? leaf : plan.tree === true ? tree : solid,
      );
      this.#kinds.set(name, kind);
    }
    return kind;
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    const file = await loadWorldFile<ObjectsMeta>(`sektory/obiekty_${sector}.dat`);
    const added: [Kind, Chunk][] = [];
    for (const name of file.meta.models) {
      const kind = this.#kind(name);
      added.push([kind, createChunk(file.get(name, 'Float32'), kind.plan)]);
    }
    await Promise.all(added.map(([kind]) => kind.load(this.#level)));
    for (const [kind, chunk] of added) {
      kind.chunks.add(chunk);
    }
    this.#isDirty = true;
    return {
      dispose: () => {
        for (const [kind, chunk] of added) {
          kind.chunks.delete(chunk);
        }
        this.#isDirty = true;
      },
    };
  };

  readonly casters = (): readonly AbstractMesh[] => this.#casters;

  /** Liczba rysowanych egzemplarzy według modelu, do testów i narzędzi. */
  get counts(): Record<string, number> {
    return Object.fromEntries(
      [...this.#kinds.values()].map((kind) => [kind.name, kind.visible]),
    );
  }

  update(view: ViewArea): void {
    const level = lodFor(view, this.#firstLod);
    const height = view.halfHeight * 2;
    const { x, z } = this.#last;
    const isMoved =
      Math.hypot(view.x - x, view.z - z) > SLACK * 0.6 ||
      height > this.#last.height * 1.03 ||
      height < this.#last.height * 0.9;
    this.#level = level;
    if (!this.#isDirty && !isMoved && level === this.#last.level) {
      return;
    }
    let isComplete = true;
    this.#casters.length = 0;
    for (const kind of this.#kinds.values()) {
      if (kind.chunks.size === 0 && kind.visible === 0) {
        continue;
      }
      if (kind.isReady(level)) {
        kind.gather(view, level);
      } else {
        isComplete = false;
        kind.load(level).catch((error: unknown) => {
          console.error(`Nie udało się wczytać modelu ${kind.name}.`, error);
        });
        // Do czasu wczytania zostaje poprzedni wariant.
        const other = [0, 1, 2].find((index) => kind.isReady(index));
        if (other !== undefined) {
          kind.gather(view, other);
        }
      }
      if (this.#castsSmall || kind.plan.small !== true) {
        this.#casters.push(...kind.meshes);
      }
    }
    this.#isDirty = !isComplete;
    this.#last = { x: view.x, z: view.z, height, level };
  }
}

function createChunk(data: Float32Array, plan: ModelPlan): Chunk {
  const count = data.length / STRIDE;
  const matrices = new Float32Array(count * MATRIX);
  const bounds = new Float32Array(count * 4);
  const radius = Math.max(plan.radius, plan.height / 2);
  for (let i = 0; i < count; i++) {
    const [x = 0, y = 0, z = 0, yaw = 0, scale = 1] = data.subarray(i * STRIDE);
    const c = Math.cos(yaw) * scale;
    const s = Math.sin(yaw) * scale;
    matrices.set([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, y, z, 1], i * MATRIX);
    bounds.set([x, y + (plan.height * scale) / 2, z, radius * scale], i * 4);
  }
  return { matrices, bounds };
}
