import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { floorHalfDepth, planeOffset, type ViewArea } from '../view.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import { buildLeafDepth, buildPart, loadModel, type ModelPart } from './villageGlb.js';
import { LodFade } from './lodFade.js';
import { frameQueue } from './villageLoader.js';
import { loadObjects } from './villageObjects.js';

/** Model powielany w wielu miejscach. Opisy zapisuje world.py. */
export interface ModelPlan {
  radius: number;
  height: number;
  /** Drzewa kołyszą się na wietrze. */
  tree?: boolean;
  /** Drobiazg, który nie rzuca cienia na niższych ustawieniach. */
  small?: boolean;
}

/** Liczby na jeden egzemplarz w pliku sektora: x, y, z, obrót w radianach i skala. */
const STRIDE = 5;
const MATRIX = 16;
/** Kadr może się przesunąć o tyle metrów, zanim lista widocznych egzemplarzy się odświeży. */
const SLACK = 2.5;
/** Metry na piksel, od których wystarcza kolejny uproszczony wariant. */
const LOD_PIXELS = [0.0195, 0.046] as const;
/** Zapas przy powrocie, żeby zoom na granicy nie przełączał wariantów w kółko. */
const LOD_BACK = 0.92;
const LEVELS = 3;
/** Od tego wariantu cień drzew rysuje jeszcze prostszy model, niewidoczny w samym obrazie. */
const PROXY_FROM = 1;
const IN_IMAGE = 0x0fffffff;

/** Wariant zależy od wielkości piksela, więc na małym ekranie uproszczenia zaczynają się bliżej. */
export function lodFor(pixelSize: number, first: number, current = 0): number {
  const limit = (level: number): number =>
    (LOD_PIXELS[level] ?? Infinity) * (current > level ? LOD_BACK : 1);
  const level = pixelSize < limit(0) ? 0 : pixelSize < limit(1) ? 1 : 2;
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
  readonly #leafDepth: Material;
  /** Bliźniaki siatek liści, które zapisują głębię. */
  readonly #twins = new Map<Mesh, Mesh>();
  /** Ile egzemplarzy mieści bufor każdej siatki. */
  readonly #room = new Map<Mesh, number>();
  #buffer = new Float32Array(0);
  #shown: Mesh[] = [];
  #proxies: Mesh[] = [];
  readonly #fade = new LodFade();
  visible = 0;

  constructor(
    name: string,
    plan: ModelPlan,
    scene: Scene,
    materialFor: (part: ModelPart) => Material,
    leafDepth: Material,
  ) {
    this.#leafDepth = leafDepth;
    this.name = name;
    this.plan = plan;
    this.#scene = scene;
    this.#materialFor = materialFor;
  }

  get meshes(): readonly Mesh[] {
    return this.visible > 0 ? this.#shown : [];
  }

  /** Siatki do mapy cieni. */
  get casters(): readonly Mesh[] {
    const proxies = this.#proxies;
    return this.visible > 0 &&
      proxies.length > 0 &&
      proxies.every((mesh) => mesh.isEnabled())
      ? proxies
      : this.meshes;
  }

  /** Prowadzi przejście między wariantami. */
  update(elapsed: number): void {
    this.#fade.update(elapsed);
  }

  isReady(level: number): boolean {
    return Array.isArray(this.#levels[level]);
  }

  isMissing(level: number): boolean {
    return this.#levels[level] === undefined;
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
      this.#levels[level] = await frameQueue.run(() => model.parts.map((part) => {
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
        if (part.material === 'Leaf') {
          const twin = buildLeafDepth(mesh, this.#leafDepth);
          twin.setEnabled(false);
          this.#twins.set(mesh, twin);
        }
        return mesh;
      }));
    } catch (error) {
      this.#levels[level] = undefined;
      throw error;
    }
  }

  /** Wariant, który ma rzucać cień zamiast pokazywanego. */
  loadProxy(level: number): Promise<void> | undefined {
    return this.plan.tree === true &&
      level >= PROXY_FROM &&
      level + 1 < LEVELS &&
      this.#levels[level + 1] === undefined
      ? this.load(level + 1)
      : undefined;
  }

  #hide(meshes: readonly Mesh[]): void {
    for (const mesh of meshes) {
      mesh.setEnabled(false);
      this.#twins.get(mesh)?.setEnabled(false);
    }
  }

  /** Głębia liści do odbicia w wodzie. Mapa cieni jej nie potrzebuje. */
  get depths(): readonly Mesh[] {
    return this.casters.flatMap((mesh) => this.#twins.get(mesh) ?? []);
  }

  #place(meshes: readonly Mesh[], count: number, layerMask: number): void {
    for (const mesh of meshes) {
      if (count > (this.#room.get(mesh) ?? 0)) {
        // Zapas miejsca, żeby bufor nie powstawał od nowa przy każdym kroku kamery.
        const room = this.#buffer.length / MATRIX;
        mesh.thinInstanceSetBuffer('matrix', this.#buffer.slice(), MATRIX, false);
        this.#room.set(mesh, room);
        mesh.thinInstanceCount = count;
      } else if (count > 0) {
        mesh.thinInstancePartialBufferUpdate(
          'matrix',
          this.#buffer.subarray(0, count * MATRIX),
          0,
        );
        mesh.thinInstanceCount = count;
      }
      mesh.layerMask = layerMask;
      mesh.setEnabled(count > 0);
      const twin = this.#twins.get(mesh);
      if (twin !== undefined) {
        twin.layerMask = layerMask;
        twin.setEnabled(count > 0);
      }
    }
  }

  /** Zbiera macierze egzemplarzy blisko kadru. */
  gather(view: ViewArea, level: number, shade: Shade): void {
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
        if (isNeeded(view, x, y, z, radius, shade)) {
          this.#buffer.set(
            matrices.subarray(i * MATRIX, (i + 1) * MATRIX),
            count * MATRIX,
          );
          count += 1;
        }
      }
    }
    if (this.#shown !== meshes) {
      if (count > 0 && this.visible > 0) {
        // Liście mają w każdym wariancie te same kępy, więc zamieniają się bez przejścia.
        const isLeaf = (mesh: Mesh): boolean => this.#twins.has(mesh);
        this.#hide(this.#shown.filter(isLeaf));
        this.#fade.start(
          this.#shown.filter((mesh) => !isLeaf(mesh)),
          meshes.filter((mesh) => !isLeaf(mesh)),
        );
      } else {
        this.#fade.finish();
        this.#hide(this.#shown);
      }
    }
    this.#place(meshes, count, IN_IMAGE);
    const simpler = this.#levels[level + 1];
    const proxies =
      this.plan.tree === true && level >= PROXY_FROM && Array.isArray(simpler)
        ? simpler
        : [];
    if (this.#proxies !== proxies) {
      this.#hide(this.#proxies.filter((mesh) => !meshes.includes(mesh)));
    }
    this.#place(proxies, count, 0);
    this.#proxies = proxies;
    this.#shown = meshes;
    this.visible = count;
  }
}

/** O ile metrów przesuwa się cień na każdy metr wysokości, w osiach świata. */
export interface Shade {
  x: number;
  z: number;
}

/** Czy przedmiot widać w kadrze albo wpada w niego jego cień. */
export function isNeeded(
  view: ViewArea,
  x: number,
  y: number,
  z: number,
  radius: number,
  shade: Shade,
): boolean {
  const { right, up } = planeOffset(view, x, y, z);
  const reach = radius + SLACK;
  // Czubek cienia leży na ziemi, dwa promienie poniżej wierzchołka przedmiotu.
  const tipX = shade.x * radius * 2;
  const tipZ = shade.z * radius * 2;
  const tipRight = (tipX - tipZ) * Math.SQRT1_2;
  const tipUp = -(tipX + tipZ) * Math.SQRT1_2;
  const depth = floorHalfDepth(view) + reach * Math.sqrt(3);
  return (
    right + Math.min(0, tipRight) < view.halfWidth + reach &&
    right + Math.max(0, tipRight) > -view.halfWidth - reach &&
    up + Math.min(0, tipUp) < depth &&
    up + Math.max(0, tipUp) > -depth
  );
}

/** Drzewa, płoty, kamienie i inne przedmioty wsi rysowane w wielu kopiach. */
export class Instances {
  readonly #kinds = new Map<string, Kind>();
  readonly #scene: Scene;
  readonly #firstLod: number;
  readonly #castsSmall: boolean;
  /** Gęstość łąki. Rośliny leżą w tym samym pliku co przedmioty. */
  readonly #density: number;
  readonly #casters: AbstractMesh[] = [];
  readonly #depths: AbstractMesh[] = [];
  readonly #plans: Readonly<Record<string, ModelPlan>>;
  readonly #materials: VillageMaterials;
  #last = { x: Infinity, z: 0, height: 0, level: -1, shade: { x: 0, z: 0 } };
  #isDirty = true;
  #level = 0;
  /** Wariant narzucony w studiu graficznym. */
  forcedLod: number | undefined;

  get level(): number {
    return this.#level;
  }

  constructor(
    scene: Scene,
    plans: Readonly<Record<string, ModelPlan>>,
    materials: VillageMaterials,
    options: { firstLod: number; castsSmall: boolean; density: number },
  ) {
    this.#scene = scene;
    this.#plans = plans;
    this.#materials = materials;
    this.#firstLod = options.firstLod;
    this.#castsSmall = options.castsSmall;
    this.#density = options.density;
  }

  #kind(name: string): Kind {
    let kind = this.#kinds.get(name);
    if (kind === undefined) {
      // Dodatkowe odmiany krzewów nie mają własnego opisu, bo różnią się tylko układem gałęzi.
      const plan = this.#plans[name] ?? this.#plans[name.replace(/_\d$/, '_0')];
      if (plan === undefined) {
        throw new Error(`Spis świata nie opisuje modelu ${name}.`);
      }
      const { leaf, leafDepth, tree, solid } = this.#materials;
      kind = new Kind(
        name,
        plan,
        this.#scene,
        (part) =>
          part.material === 'Leaf' ? leaf : plan.tree === true ? tree : solid,
        leafDepth,
      );
      this.#kinds.set(name, kind);
    }
    return kind;
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    const { models } = await loadObjects(sector, this.#density);
    const added: [Kind, Chunk][] = [];
    for (const [name, places] of models) {
      const kind = this.#kind(name);
      added.push([kind, createChunk(places, kind.plan)]);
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

  readonly leafDepths = (): readonly AbstractMesh[] => this.#depths;

  /** Liczba rysowanych egzemplarzy według modelu, do testów i narzędzi. */
  get counts(): Record<string, number> {
    return Object.fromEntries(
      [...this.#kinds.values()].map((kind) => [kind.name, kind.visible]),
    );
  }

  #prepareProxy(kind: Kind, level: number): void {
    kind
      .loadProxy(level)
      ?.then(() => {
        this.#isDirty = true;
      })
      .catch((error: unknown) => {
        console.error(`Nie udało się wczytać cienia modelu ${kind.name}.`, error);
      });
  }

  /** Wczytuje zawczasu brakujący wariant, żeby zoom nie czekał na plik. */
  prefetch(): Promise<void> | undefined {
    for (const kind of this.#kinds.values()) {
      for (let level = this.#firstLod; kind.chunks.size > 0 && level < LEVELS; level++) {
        if (kind.isMissing(level)) {
          return kind.load(level).catch((error: unknown) => {
            console.error(`Nie udało się wczytać modelu ${kind.name}.`, error);
          });
        }
      }
    }
    return undefined;
  }

  update(elapsed: number, view: ViewArea, pixelSize: number, shade: Shade): void {
    for (const kind of this.#kinds.values()) {
      kind.update(elapsed);
    }
    const level = this.forcedLod ?? lodFor(pixelSize, this.#firstLod, this.#level);
    const height = view.halfHeight * 2;
    const { x, z } = this.#last;
    const isMoved =
      Math.hypot(view.x - x, view.z - z) > SLACK * 0.6 ||
      height > this.#last.height * 1.03 ||
      height < this.#last.height * 0.9 ||
      Math.hypot(shade.x - this.#last.shade.x, shade.z - this.#last.shade.z) > 0.08;
    this.#level = level;
    if (!this.#isDirty && !isMoved && level === this.#last.level) {
      return;
    }
    let isComplete = true;
    this.#casters.length = 0;
    this.#depths.length = 0;
    for (const kind of this.#kinds.values()) {
      if (kind.chunks.size === 0 && kind.visible === 0) {
        continue;
      }
      if (kind.isReady(level)) {
        kind.gather(view, level, shade);
        this.#prepareProxy(kind, level);
      } else {
        isComplete = false;
        kind.load(level).catch((error: unknown) => {
          console.error(`Nie udało się wczytać modelu ${kind.name}.`, error);
        });
        // Do czasu wczytania zostaje poprzedni wariant.
        const other = [0, 1, 2].find((index) => kind.isReady(index));
        if (other !== undefined) {
          kind.gather(view, other, shade);
        }
      }
      if (this.#castsSmall || kind.plan.small !== true) {
        this.#casters.push(...kind.casters);
        this.#depths.push(...kind.depths);
      }
    }
    this.#isDirty = !isComplete;
    this.#last = { x: view.x, z: view.z, height, level, shade: { ...shade } };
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
