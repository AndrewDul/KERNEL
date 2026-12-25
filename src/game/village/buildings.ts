import { frameQueue } from './villageLoader.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { ViewArea } from '../view.js';
import { OPEN_HOUSES, type Climate } from './climate.js';
import { isNeeded, type Shade } from './instances.js';
import type { SectorContent } from './sectors.js';
import type { Point } from './world.js';
import { buildPart, forgetModel, loadModel } from './villageGlb.js';
import { LodFade } from './lodFade.js';
import type { VillageMaterials } from './materials.js';

/** Budynek zapisany w swiat.json. Wszystkie położenia są w metrach świata. */
export interface BuildingPlan {
  id: string;
  model: string;
  sector: string;
  x: number;
  y: number;
  z: number;
  /** Obrót w stopniach. */
  yaw: number;
  radius: number;
  height: number;
  /** Prostokąt pokoi: najmniejsze i największe x oraz z. */
  interior: [number, number, number, number];
  floor: number;
  doors: { x: number; z: number }[];
  /** Punkty na przyszłe wyposażenie: pokoje, lada, kuchnia, szyld, lampy i skrzynki. */
  points: Point[];
}

const OPEN_TIME = 0.55;
const DOOR_TIME = 0.5;
/** Drzwi rozsuwają się, zanim Pix do nich dojdzie. */
const DOOR_REACH = 2.3;
const DOOR_ANGLE = 1.72;
/** Metry na piksel, od których wystarcza uproszczony model, i zapas przy powrocie. */
const FAR_PIXEL = 0.024;
const FAR_BACK = 0.92;

interface Leaf {
  mesh: Mesh;
  hinge: number;
}

/** Wczytany dom: jego części i stan odsłonięcia. */
export class Building {
  readonly plan: BuildingPlan;
  readonly #node: TransformNode;
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #levels: (Mesh[] | undefined)[] = [];
  readonly #leaves: Leaf[] = [];
  /** Koło młyńskie obraca się wokół własnej osi Z. */
  readonly #wheels: { mesh: Mesh; spin: number }[] = [];
  readonly #casters: AbstractMesh[] = [];
  readonly #fade = new LodFade();
  readonly #loading: (Promise<void> | undefined)[] = [];
  #shown = -1;
  #wanted = -1;
  #door = 0;
  /** Zamknięte skrzydła nie otwierają się przed Pixem, na przykład gdy puka. */
  isShut = false;
  #isDisposed = false;
  /** Od 0 (dach na miejscu) do 1 (wnętrze odsłonięte). */
  open = 0;

  constructor(plan: BuildingPlan, scene: Scene, materials: VillageMaterials) {
    this.plan = plan;
    this.#scene = scene;
    this.#materials = materials;
    this.#node = new TransformNode(plan.id, scene);
    this.#node.position.set(plan.x, plan.y, plan.z);
    this.#node.rotation.y = (plan.yaw * Math.PI) / 180;
  }

  #has(level: number): boolean {
    return this.#levels[level] !== undefined;
  }

  /** Trwające wczytywanie jest jedno. `update` pyta co klatkę i bez tego powstawały kopie domu. */
  load(level: number): Promise<void> {
    if (this.#has(level)) {
      this.#show(level);
      return Promise.resolve();
    }
    const loading = (this.#loading[level] ??= this.#build(level).finally(() => {
      this.#loading[level] = undefined;
    }));
    return loading;
  }

  async #build(level: number): Promise<void> {
    const name = `${this.plan.model}_LOD${String(level)}`;
    const model = await loadModel(name);
    if (this.#isDisposed) {
      return;
    }
    // Każdy dom jest jeden, więc po zbudowaniu siatek dane z pliku są zbędne.
    forgetModel(name);
    this.#levels[level] = await frameQueue.run(() => (this.#isDisposed ? [] : model.parts).map((part) => {
      const mesh = buildPart(
        `${this.plan.id}/${part.name}`,
        part,
        this.#scene,
        part.material === 'Glass'
          ? this.#materials.glass
          : part.name === 'roof'
            ? this.#materials.roof
            : this.#materials.house,
      );
      mesh.parent = this.#node;
      mesh.position.fromArray(part.pivot);
      mesh.metadata = { part: part.name, isGlass: part.material === 'Glass' };
      if (part.spin !== 0) {
        this.#wheels.push({ mesh, spin: part.spin });
      }
      if (part.hinge !== 0) {
        this.#leaves.push({ mesh, hinge: part.hinge });
      }
      mesh.computeWorldMatrix(true);
      if (part.hinge === 0 && part.spin === 0) {
        mesh.freezeWorldMatrix();
      }
      mesh.setEnabled(false);
      return mesh;
    }));
    this.#show(level);
  }

  #show(level: number): void {
    if (this.#wanted >= 0 && this.#wanted !== level) {
      return;
    }
    const before = this.#levels[this.#shown];
    const after = this.#levels[level] ?? [];
    for (const mesh of after) {
      mesh.setEnabled(true);
    }
    if (before !== undefined && before !== after) {
      this.#fade.start(before, after);
    }
    this.#shown = level;
    this.#collectCasters();
  }

  #collectCasters(): void {
    this.#casters.length = 0;
    for (const mesh of this.#levels[this.#shown] ?? []) {
      const { isGlass } = mesh.metadata as { isGlass: boolean };
      // Zdjęty dach i ściany nadal rzucają cień, więc słońce wpada do pokoju tylko oknami.
      if (!isGlass) {
        this.#casters.push(mesh);
      }
    }
  }

  isMissing(level: number): boolean {
    return this.#levels[level] === undefined;
  }

  get casters(): readonly AbstractMesh[] {
    return this.#casters;
  }

  update(
    elapsed: number,
    hero: { x: number; z: number },
    view: ViewArea,
    level: number,
    shade: Shade,
  ): void {
    const { plan } = this;
    this.#fade.update(elapsed);
    this.#wanted = level;
    if (this.#wanted !== this.#shown) {
      if (this.#levels[this.#wanted] !== undefined) {
        this.#show(this.#wanted);
      } else {
        void this.load(this.#wanted).catch((error: unknown) => {
          console.error(`Nie udało się wczytać budynku ${plan.id}.`, error);
        });
      }
    }
    const isVisible = isNeeded(
      view,
      plan.x,
      plan.y + plan.height / 2,
      plan.z,
      plan.radius + 4,
      shade,
    );
    this.#node.setEnabled(isVisible);
    for (const { mesh, spin } of this.#wheels) {
      mesh.rotation.z = (mesh.rotation.z + spin * elapsed) % (2 * Math.PI);
    }
    const step = elapsed / OPEN_TIME;
    this.open = this.isInside(hero.x, hero.z)
      ? Math.min(1, this.open + step)
      : Math.max(0, this.open - step);
    const isNear = !this.isShut && plan.doors.some(
      (door) => Math.hypot(hero.x - door.x, hero.z - door.z) < DOOR_REACH,
    );
    const turn = elapsed / DOOR_TIME;
    const before = this.#door;
    this.#door = isNear
      ? Math.min(1, this.#door + turn)
      : Math.max(0, this.#door - turn);
    if (before !== this.#door || before === 0) {
      const eased = this.#door * this.#door * (3 - 2 * this.#door);
      for (const { mesh, hinge } of this.#leaves) {
        mesh.rotation.y = hinge * eased * DOOR_ANGLE;
      }
    }
  }

  isInside(x: number, z: number): boolean {
    const [minX, minZ, maxX, maxZ] = this.plan.interior;
    const margin = 0.3;
    return x > minX - margin && x < maxX + margin && z > minZ - margin && z < maxZ + margin;
  }

  dispose(): void {
    this.#isDisposed = true;
    this.#node.dispose(false, false);
  }
}

/** Domy wczytanych sektorów. Odsłania wnętrze tego, w którym jest Pix. */
export class Buildings {
  readonly #plans: readonly BuildingPlan[];
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #climate: Climate;
  readonly #firstLod: number;
  readonly #loaded = new Set<Building>();
  readonly #slots: (Building | undefined)[] = Array.from({ length: OPEN_HOUSES });
  #level = 0;

  constructor(
    scene: Scene,
    plans: readonly BuildingPlan[],
    materials: VillageMaterials,
    climate: Climate,
    firstLod: number,
  ) {
    this.#scene = scene;
    this.#plans = plans;
    this.#materials = materials;
    this.#climate = climate;
    this.#firstLod = firstLod;
  }

  /** Trzyma drzwi domu zamknięte albo znowu pozwala im otwierać się przed Pixem. */
  shut(id: string, isShut: boolean): void {
    for (const building of this.#loaded) {
      if (building.plan.id === id) {
        building.isShut = isShut;
      }
    }
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    const plans = this.#plans.filter((plan) => plan.sector === sector);
    if (plans.length === 0) {
      return undefined;
    }
    const buildings = plans.map((plan) => new Building(plan, this.#scene, this.#materials));
    await Promise.all(
      buildings.map((building) => building.load(Math.max(this.#firstLod, this.#level))),
    );
    for (const building of buildings) {
      this.#loaded.add(building);
    }
    return {
      dispose: () => {
        for (const building of buildings) {
          this.#loaded.delete(building);
          const slot = this.#slots.indexOf(building);
          if (slot >= 0) {
            this.#slots[slot] = undefined;
            this.#climate.setHouse(slot, undefined);
          }
          building.dispose();
        }
      },
    };
  };

  /** Wczytuje zawczasu drugi wariant domu. */
  prefetch(): Promise<void> | undefined {
    for (const building of this.#loaded) {
      for (let level = this.#firstLod; level <= Math.max(1, this.#firstLod); level++) {
        if (building.isMissing(level)) {
          return building.load(level).catch((error: unknown) => {
            console.error(`Nie udało się wczytać budynku ${building.plan.id}.`, error);
          });
        }
      }
    }
    return undefined;
  }

  /** Jak bardzo odsłonięte jest wnętrze domu, od 0 do 1. */
  openness(id: string): number {
    for (const building of this.#loaded) {
      if (building.plan.id === id) {
        return building.open;
      }
    }
    return 0;
  }

  readonly casters = (): AbstractMesh[] =>
    [...this.#loaded].flatMap((building) => [...building.casters]);

  /** Dom, w którym jest dany punkt. */
  at(x: number, z: number): BuildingPlan | undefined {
    return this.#plans.find(({ interior: [minX, minZ, maxX, maxZ] }) => {
      return x > minX && x < maxX && z > minZ && z < maxZ;
    });
  }

  get level(): number {
    return Math.max(this.#firstLod, this.#level);
  }

  update(
    elapsed: number,
    hero: { x: number; z: number },
    view: ViewArea,
    shade: Shade,
  ): void {
    const limit = FAR_PIXEL * (this.#level === 1 ? FAR_BACK : 1);
    this.#level = this.#climate.pixelSize > limit ? 1 : 0;
    for (const building of this.#loaded) {
      building.update(elapsed, hero, view, this.level, shade);
      let slot = this.#slots.indexOf(building);
      if (building.open > 0 && slot < 0) {
        slot = this.#slots.indexOf(undefined);
        if (slot >= 0) {
          this.#slots[slot] = building;
        }
      }
      if (slot < 0) {
        continue;
      }
      if (building.open <= 0) {
        this.#slots[slot] = undefined;
        this.#climate.setHouse(slot, undefined);
        continue;
      }
      const [minX, minZ, maxX, maxZ] = building.plan.interior;
      const { floor } = building.plan;
      this.#climate.setHouse(slot, { minX, minZ, maxX, maxZ, floor, open: building.open });
    }
  }
}
