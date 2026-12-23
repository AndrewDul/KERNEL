import type { Material } from '@babylonjs/core/Materials/material.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { floorHalfDepth, type ViewArea } from '../view.js';
import { buildGround, SECTOR, type GroundMeta } from './terrain.js';
import { loadWorldFile } from './worldFile.js';

/** Sektory grywalne mają numery 0–2. Pierścień −1 i 3 to krajobraz za granicą wsi. */
const FIRST = -1;
const LAST = 3;
const ORIGIN = -96;
/** Sektor wczytuje się, zanim wejdzie w kadr, a znika dopiero dużo dalej. */
const LOAD_MARGIN = 26;
const KEEP_MARGIN = 52;

/** Zawartość jednego wczytanego sektora. */
export interface SectorContent {
  /** Usuwa siatki i bufory sektora. */
  dispose: () => void;
}

/** Wczytuje to, co leży w sektorze poza terenem, na przykład rośliny i budynki. */
export type SectorLayer = (id: string) => Promise<SectorContent | undefined>;

interface Sector {
  id: string;
  minX: number;
  minZ: number;
  state: 'empty' | 'loading' | 'ready';
  contents: SectorContent[];
  terrain: Mesh | undefined;
  water: Mesh | undefined;
  /** Numer próby. Wynik wczytywania porzuconego w międzyczasie jest wyrzucany. */
  attempt: number;
}

/** Wczytuje i usuwa sektory zależnie od kadru. */
export class SectorManager {
  readonly #scene: Scene;
  readonly #terrainMaterial: Material;
  readonly #waterMaterial: Material;
  readonly #layers: readonly SectorLayer[];
  readonly #sectors: Sector[] = [];
  readonly terrains: Mesh[] = [];
  readonly waters: Mesh[] = [];

  constructor(
    scene: Scene,
    materials: { terrain: Material; water: Material },
    layers: readonly SectorLayer[],
  ) {
    this.#scene = scene;
    this.#terrainMaterial = materials.terrain;
    this.#waterMaterial = materials.water;
    this.#layers = layers;
    for (let row = FIRST; row <= LAST; row++) {
      for (let column = FIRST; column <= LAST; column++) {
        this.#sectors.push({
          id: `${String(column)}_${String(row)}`,
          minX: ORIGIN + column * SECTOR,
          minZ: ORIGIN + row * SECTOR,
          state: 'empty',
          contents: [],
          terrain: undefined,
          water: undefined,
          attempt: 0,
        });
      }
    }
  }

  /** Numery wczytanych sektorów, potrzebne w testach i narzędziach. */
  get loaded(): string[] {
    return this.#sectors.filter(({ state }) => state === 'ready').map(({ id }) => id);
  }

  get isSettled(): boolean {
    return this.#sectors.every(({ state }) => state !== 'loading');
  }

  /** Zwraca obietnicę, która kończy się po wczytaniu wszystkiego, co widać w kadrze. */
  update(view: ViewArea): Promise<void> {
    const wanted: Promise<void>[] = [];
    for (const sector of this.#sectors) {
      const distance = distanceToView(view, sector);
      if (sector.state === 'empty' && distance < LOAD_MARGIN) {
        wanted.push(this.#load(sector));
      } else if (sector.state === 'ready' && distance > KEEP_MARGIN) {
        this.#unload(sector);
      }
      const isInView = distance < 2;
      sector.terrain?.setEnabled(isInView);
      sector.water?.setEnabled(isInView);
    }
    return Promise.all(wanted).then(() => undefined);
  }

  async #load(sector: Sector): Promise<void> {
    sector.state = 'loading';
    const attempt = ++sector.attempt;
    try {
      const [file, ...contents] = await Promise.all([
        loadWorldFile<GroundMeta>(`sektory/teren_${sector.id}.dat`),
        ...this.#layers.map((layer) => layer(sector.id)),
      ]);
      if (attempt !== sector.attempt || this.#scene.isDisposed) {
        for (const content of contents) {
          content?.dispose();
        }
        return;
      }
      const { terrain, water } = buildGround(
        this.#scene,
        file,
        this.#terrainMaterial,
        this.#waterMaterial,
      );
      sector.terrain = terrain;
      this.terrains.push(terrain);
      if (water !== undefined) {
        sector.water = water;
        this.waters.push(water);
      }
      sector.contents = contents.filter((content) => content !== undefined);
      sector.state = 'ready';
    } catch (error) {
      // Brak jednego sektora nie zatrzymuje gry. Następna próba ruszy przy kolejnym wejściu w kadr.
      console.error(`Nie udało się wczytać sektora ${sector.id}.`, error);
      sector.state = 'empty';
    }
  }

  #unload(sector: Sector): void {
    for (const [mesh, list] of [
      [sector.terrain, this.terrains],
      [sector.water, this.waters],
    ] as const) {
      if (mesh !== undefined) {
        list.splice(list.indexOf(mesh), 1);
        mesh.dispose();
      }
    }
    for (const content of sector.contents) {
      content.dispose();
    }
    sector.terrain = undefined;
    sector.water = undefined;
    sector.contents = [];
    sector.state = 'empty';
  }
}

/**
 * Odległość kadru od kwadratu sektora w metrach. Kadr leży na podłodze jako prostokąt obrócony
 * o 45°, więc wystarczy porównać oba obrysy na osiach kadru i świata.
 */
export function distanceToView(
  view: ViewArea,
  { minX, minZ }: { minX: number; minZ: number },
  size: number = SECTOR,
): number {
  const half = size / 2;
  // Kadr patrzy na punkt na wysokości tułowia, a teren jest niżej. Różnica mieści się w zapasie.
  const dx = minX + half - view.x;
  const dz = minZ + half - view.z;
  const depth = floorHalfDepth(view);
  const reach = (view.halfWidth + depth) * Math.SQRT1_2;
  const right = Math.abs((dx - dz) * Math.SQRT1_2);
  const up = Math.abs((dx + dz) * Math.SQRT1_2);
  const diagonal = half * Math.SQRT2;
  return Math.max(
    Math.abs(dx) - half - reach,
    Math.abs(dz) - half - reach,
    right - diagonal - view.halfWidth,
    up - diagonal - depth,
  );
}
