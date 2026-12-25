import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { ClipLibrary } from './animation/clips.js';
import { readAnchor, type BinLayout, type Cave } from './layout.js';
import type { AtmosphereSource } from './models.js';
import type { Obstacle, Vec2 } from './movement.js';
import type { NavGrid } from './navGrid.js';
import { Cat } from './npc/cat.js';
import { CatBodies, type CatModels } from './npc/catBodies.js';
import type { Workstation } from './home/workstation.js';
import { FlightMap } from './npc/flightMap.js';
import { Guardian } from './npc/guardian.js';
import { MedusaSwarm } from './npc/medusaSwarm.js';
import { Mol } from './npc/mol.js';
import { WardenWalk } from './npc/wardenWalk.js';
import { PatrolRoute } from './npc/patrolRoute.js';
import { Pathfinder } from './pathfinder.js';
import {
  CAT_MOTION,
  CATS,
  GUARDIAN,
  MEDUSA,
  MOL,
  type CatId,
  type PlacementConfig,
} from './population.config.js';
import type { ViewArea } from './view.js';

export interface PopulationModels {
  medusa: readonly AssetContainer[];
  cats: CatModels;
  mol: AssetContainer;
  guardian: AssetContainer;
}

/** Miejsce na mapie wyznaczone przez punkt z układu mapy i przesunięcie z konfiguracji. */
export function resolvePlacement(
  layout: BinLayout,
  grid: NavGrid,
  { anchor, offset, yawDegrees }: PlacementConfig,
): { x: number; y: number; z: number; yaw: number } {
  const point = readAnchor(layout, anchor);
  const x = point.x + offset.x;
  const z = point.z + offset.z;
  return { x, y: grid.floorHeight(x, z) ?? point.y, z, yaw: (yawDegrees * Math.PI) / 180 };
}

/** Najdłuższe szukanie drogi w pościgu. Dalszy cel jednostka osiąga w kilku etapach. */
const FLIGHT_LIMIT = 9000;

/** Planuje pętle patrolu. Osobna funkcja, bo testy sprawdzają nią konfigurację tras. */
export function planPatrols(
  mapSize: number,
  grid: NavGrid,
  surfaceHeight: (x: number, z: number) => number,
  flight = new FlightMap(mapSize, (x, z) => grid.floorHeight(x, z), surfaceHeight),
): PatrolRoute[] {
  const paths = new Pathfinder(flight, mapSize, MEDUSA.clearance);
  return MEDUSA.routes.map((stops) => PatrolRoute.plan(stops, paths));
}

/** Mniej wolnego miejsca wokół Strażnika niż tyle metrów to przejście, którego nie może zastawić. */
const WARDEN_ROOM = 1.9;

/** Wszyscy mieszkańcy mapy poza Pixem: MEDUSY, koty, Patch i stary strażnik. */
export class Population {
  readonly meshes: AbstractMesh[];
  /** Postacie, które się poruszają, jako przeszkody dla Pixa. */
  moving: readonly Obstacle[];
  /** Nieruchome przeszkody. */
  fixed: readonly Obstacle[];
  readonly medusas: MedusaSwarm;
  readonly cats: readonly Cat[];
  readonly mol: Mol;
  readonly guardian: Guardian;
  readonly #pix: Obstacle;
  readonly #pixRadius: number;
  /** Trasy Patcha i kotów. Przed ruchem każdego ustawia się pozostałych jako przeszkody. */
  readonly #molPaths: Pathfinder;
  readonly #grid: NavGrid;
  #warden: WardenWalk | undefined;
  readonly #catPaths: Pathfinder;
  readonly #others = new Map<Obstacle, readonly Obstacle[]>();

  constructor(
    models: PopulationModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    layout: BinLayout,
    caves: readonly Cave[],
    grid: NavGrid,
    surfaceHeight: (x: number, z: number) => number,
    pixRadius: number,
    desk: Workstation,
    nestClips: ClipLibrary,
  ) {
    const mapSize = layout.grid.size_uv[0];
    const place = resolvePlacement(layout, grid, GUARDIAN);
    this.guardian = new Guardian(models.guardian, scene, atmosphere);
    this.guardian.place(place.x, place.y, place.z, place.yaw);
    this.fixed = [{ x: place.x, z: place.z, radius: GUARDIAN.obstacleRadius }];

    // Koty i Patch omijają Pixa jak każdą inną przeszkodę, ale na niego nie reagują.
    this.#pixRadius = pixRadius;
    this.#pix = { x: 0, z: 0, radius: pixRadius };
    const paths = new Pathfinder(grid, mapSize);
    paths.setObstacles(this.fixed);
    this.#molPaths = paths;
    this.#grid = grid;
    // Kot jest dużo węższy od Pixa, więc z jego odstępami utknąłby za meblami i innymi kotami.
    const catPaths = new Pathfinder(grid, mapSize, CAT_MOTION.bodyGap);
    catPaths.setObstacles(this.fixed);
    this.#catPaths = catPaths;
    const bodies = new CatBodies(models.cats, scene, atmosphere, nestClips);
    this.cats = CATS.map((config) => new Cat(config, bodies, scene, grid, catPaths));
    const home = caves.find(({ id }) => id === MOL.cave);
    if (home === undefined) {
      throw new Error(`Mapa nie ma jaskini ${MOL.cave}.`);
    }
    this.mol = new Mol(models.mol, scene, atmosphere, grid, paths, home, desk);
    this.moving = [];
    this.refreshMoving();

    const flight = new FlightMap(mapSize, (x, z) => grid.floorHeight(x, z), surfaceHeight);
    this.medusas = new MedusaSwarm(
      models.medusa,
      scene,
      atmosphere,
      planPatrols(mapSize, grid, surfaceHeight, flight),
      (x, z) => grid.floorHeight(x, z) ?? 0,
      surfaceHeight,
    );
    // Pościg mieści się w węższych przejściach niż spokojny patrol, ale nadal omija ściany i dachy.
    const chase = new Pathfinder(flight, mapSize, 1.2);
    this.medusas.path = (from, to) => chase.find(from, to, { limit: FLIGHT_LIMIT })?.points;
    this.medusas.canFly = (x, z) => flight.clearance(x, z) > 1;
    this.medusas.exits = caves.map(({ threshold }) => threshold);
    this.meshes = [
      ...this.guardian.meshes,
      ...this.cats.flatMap(({ meshes }) => meshes),
      ...this.mol.meshes,
      ...this.medusas.meshes,
    ];
  }

  /** Pix stoi przy ścianie i trzyma dźwignię, więc Patch może przejść tuż obok niego. */
  squeezePix(isNarrow: boolean): void {
    this.#pix.radius = isNarrow ? -0.45 : this.#pixRadius;
  }

  /** Strażnik wstał: przestaje być stałą przeszkodą i chodzi za Pixem. */
  freeWarden(pix: () => Vec2): WardenWalk {
    if (this.#warden === undefined) {
      const [body] = this.fixed;
      this.fixed = [];
      this.#molPaths.setObstacles([]);
      this.#catPaths.setObstacles([]);
      this.#warden = new WardenWalk(this.guardian, this.#grid, this.#molPaths, pix);
      this.#wardenBody = body === undefined ? undefined : { ...body, radius: 0.7 };
      this.refreshMoving();
    }
    return this.#warden;
  }

  #wardenBody: Obstacle | undefined;
  /** Towarzysze, przez których Pix może przejść. */
  #passable: readonly Obstacle[] = [];

  get #isWardenInTightSpot(): boolean {
    const body = this.#wardenBody;
    return body !== undefined && this.#grid.clearance(body.x, body.z) < WARDEN_ROOM;
  }

  cat(id: CatId): Cat {
    const cat = this.cats.find((other) => other.id === id);
    if (cat === undefined) {
      throw new Error(`Nie ma kota ${id}.`);
    }
    return cat;
  }

  /** Koty idące za Pixem nie zastawiają mu drogi. Wywoływać po zmianie ich stanu. */
  refreshMoving(): void {
    const { obstacle } = this.mol;
    const warden = this.#wardenBody;
    const bodies = [
      ...this.cats.filter((cat) => !cat.isFollowing).map((cat) => cat.obstacle),
      obstacle,
      ...(warden === undefined ? [] : [warden]),
    ];
    for (const self of bodies) {
      this.#others.set(self, [this.#pix, ...bodies.filter((other) => other !== self)]);
    }
    // Towarzysz w korytarzu odciąłby Pixowi jedyną drogę. Patch sam się usuwa, a Strażnik przepuszcza w ciasnocie.
    this.#passable = [
      ...(this.mol.isOut ? [obstacle] : []),
      ...(warden !== undefined && this.#isWardenInTightSpot ? [warden] : []),
    ];
    this.moving = bodies.filter((body) => !this.#passable.includes(body));
  }

  /** Przelicza trasy wokół drzwi, szuflady albo taboretu, które zmieniły położenie. */
  refreshPaths(center: Vec2, radius: number): void {
    this.#molPaths.refresh(center, radius);
    this.#catPaths.refresh(center, radius);
  }

  /** `prey` to tułów Pixa, gdy MEDUSY mogą go atakować. Zwraca liczbę ich trafień. */
  update(
    dt: number,
    time: number,
    pix: Vec2,
    prey: Vector3 | undefined,
    view: ViewArea,
    pixelsHigh: number,
  ): number {
    this.#pix.x = pix.x;
    this.#pix.z = pix.z;
    for (const cat of this.cats) {
      this.#catPaths.setMoving(this.#othersFor(cat.obstacle));
      cat.update(dt, view, pixelsHigh);
    }
    this.#molPaths.setMoving(this.#othersFor(this.mol.obstacle));
    this.mol.update(dt, view);
    if (this.#warden !== undefined && this.#wardenBody !== undefined) {
      this.#molPaths.setMoving(this.#othersFor(this.#wardenBody));
      this.#warden.update(dt);
      Object.assign(this.#wardenBody, { x: this.#warden.place.x, z: this.#warden.place.z });
    }
    const isMolPassable = this.#passable.includes(this.mol.obstacle);
    const isWardenPassable = this.#wardenBody !== undefined && this.#passable.includes(this.#wardenBody);
    if (isMolPassable !== this.mol.isOut || isWardenPassable !== this.#isWardenInTightSpot) {
      this.refreshMoving();
    }
    this.guardian.update(dt);
    return this.medusas.update(dt, time, prey, view, pixelsHigh);
  }

  #othersFor(self: Obstacle): readonly Obstacle[] {
    const others = this.#others.get(self) ?? [];
    // W ciasnocie Pix mija towarzysza na styk i nie może go przed sobą pchać.
    return this.#passable.includes(self) && this.#grid.clearance(self.x, self.z) < WARDEN_ROOM
      ? others.filter((other) => other !== this.#pix)
      : others;
  }
}
