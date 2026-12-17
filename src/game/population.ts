import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { readAnchor, type BinLayout, type Cave } from './layout.js';
import type { AtmosphereSource } from './models.js';
import type { Obstacle, Vec2 } from './movement.js';
import type { NavGrid } from './navGrid.js';
import { Cat } from './npc/cat.js';
import { FlightMap } from './npc/flightMap.js';
import { Guardian } from './npc/guardian.js';
import { MedusaSwarm } from './npc/medusaSwarm.js';
import { Mol } from './npc/mol.js';
import { PatrolRoute } from './npc/patrolRoute.js';
import { Pathfinder } from './pathfinder.js';
import { GUARDIAN, MEDUSA, MOL, type PlacementConfig } from './population.config.js';
import type { ViewArea } from './view.js';

export interface PopulationModels {
  medusa: readonly AssetContainer[];
  cat: AssetContainer;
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

/** Planuje pętle patrolu. Osobna funkcja, bo testy sprawdzają nią konfigurację tras. */
export function planPatrols(
  mapSize: number,
  grid: NavGrid,
  surfaceHeight: (x: number, z: number) => number,
): PatrolRoute[] {
  const flight = new FlightMap(mapSize, (x, z) => grid.floorHeight(x, z), surfaceHeight);
  const paths = new Pathfinder(flight, mapSize, MEDUSA.clearance);
  return MEDUSA.routes.map((stops) => PatrolRoute.plan(stops, paths));
}

/** Wszyscy mieszkańcy mapy poza Pixem: MEDUSY, kot, Mól i wyłączony strażnik. */
export class Population {
  readonly meshes: AbstractMesh[];
  /** Postacie, które się poruszają, jako przeszkody dla Pixa. */
  readonly moving: readonly Obstacle[];
  /** Nieruchome przeszkody. */
  readonly fixed: readonly Obstacle[];
  readonly medusas: MedusaSwarm;
  readonly cat: Cat;
  readonly mol: Mol;
  readonly guardian: Guardian;
  readonly #pix: Obstacle;

  constructor(
    models: PopulationModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    layout: BinLayout,
    caves: readonly Cave[],
    grid: NavGrid,
    surfaceHeight: (x: number, z: number) => number,
    pixRadius: number,
  ) {
    const mapSize = layout.grid.size_uv[0];
    const place = resolvePlacement(layout, grid, GUARDIAN);
    this.guardian = new Guardian(models.guardian, scene, atmosphere);
    this.guardian.place(place.x, place.y, place.z, place.yaw);
    this.fixed = [{ x: place.x, z: place.z, radius: GUARDIAN.obstacleRadius }];

    // Kot i Mól omijają Pixa jak każdą inną przeszkodę, ale na niego nie reagują.
    this.#pix = { x: 0, z: 0, radius: pixRadius };
    const paths = new Pathfinder(grid, mapSize);
    paths.setMoving([this.#pix]);
    this.cat = new Cat(models.cat, scene, atmosphere, grid, paths);
    const home = caves.find(({ id }) => id === MOL.cave);
    if (home === undefined) {
      throw new Error(`Mapa nie ma jaskini ${MOL.cave}.`);
    }
    this.mol = new Mol(models.mol, scene, atmosphere, grid, paths, home);
    this.moving = [this.cat.obstacle, this.mol.obstacle];

    this.medusas = new MedusaSwarm(
      models.medusa,
      scene,
      atmosphere,
      planPatrols(mapSize, grid, surfaceHeight),
      (x, z) => grid.floorHeight(x, z) ?? 0,
      surfaceHeight,
    );
    this.meshes = [
      ...this.guardian.meshes,
      ...this.cat.meshes,
      ...this.mol.meshes,
      ...this.medusas.meshes,
    ];
  }

  update(dt: number, time: number, pix: Vec2, view: ViewArea, pixelsHigh: number): void {
    this.#pix.x = pix.x;
    this.#pix.z = pix.z;
    this.cat.update(dt, view);
    this.mol.update(dt, view);
    this.medusas.update(dt, time, view, pixelsHigh);
  }
}
