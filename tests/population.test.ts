/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDeviceCollisions } from '../src/game/devices/devices.js';
import { isInsideCave, readCaves, type BinLayout, type Cave } from '../src/game/layout.js';
import {
  createWalker,
  PIX_RADIUS,
  stepWalker,
  type Obstacle,
  type Walker,
} from '../src/game/movement.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { Navigator } from '../src/game/navigator.js';
import { createCatLife } from '../src/game/npc/cat.js';
import type { CatActivity } from '../src/game/npc/catBehaviour.js';
import { MedusaPatrol } from '../src/game/npc/medusaPatrol.js';
import { MOL_GAIT } from '../src/game/npc/mol.js';
import { isInRooms, MolBehaviour } from '../src/game/npc/molBehaviour.js';
import { Stroller } from '../src/game/npc/stroller.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import {
  CAT_MOTION,
  CATS,
  CONTAINER,
  GUARDIAN,
  MEDUSA,
  MOL,
  type CatConfig,
} from '../src/game/population.config.js';
import { planPatrols, resolvePlacement } from '../src/game/population.js';
import { ContainerShape } from '../src/game/props/containerShape.js';
import { createRandom } from '../src/game/random.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

/** Otwarta przestrzeń między podjazdem a wejściem do C02. */
const OPEN_GROUND = { x: 24, z: -1 } as const;
const MODELS = new URL('../public/assets/models/', import.meta.url);
const DT = 1 / 30;

let grid: NavGrid;
let layout: BinLayout;
let mapSize: number;
let shape: ContainerShape;
let home: Cave;

beforeAll(async () => {
  layout = JSON.parse(
    await readFile(new URL('The_Bin_layout.json', MODELS), 'utf8'),
  ) as BinLayout;
  mapSize = layout.grid.size_uv[0];
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const data = await readFile(new URL('The_Bin_Collision.glb', MODELS));
  const container = await LoadAssetContainerAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
  });
  grid = createNavGrid(container, mapSize, ZONES);
  shape = new ContainerShape(resolvePlacement(layout, grid, CONTAINER));
  grid.addStructure(shape.structure);
  addDeviceCollisions(grid);
  home = readCaves(layout).find(({ id }) => id === MOL.cave) as Cave;
  engine.dispose();
}, 60_000);

function follow(walker: Walker, paths: Pathfinder, x: number, z: number): boolean {
  const navigator = new Navigator(paths);
  const route = navigator.goTo(walker, { x, z });
  for (let i = 0; i < 60 * 120 && navigator.isActive; i++) {
    const { x: fromX, y: fromY, z: fromZ } = walker;
    stepWalker(walker, navigator.steer(walker, 1 / 60), grid, paths.obstacles, 1 / 60);
    expect(grid.clearance(walker.x, walker.z)).toBeGreaterThan(PIX_RADIUS - 0.05);
    expect(Math.hypot(walker.x - fromX, walker.z - fromZ)).toBeLessThan(0.05);
    expect(Math.abs(walker.y - fromY)).toBeLessThan(0.03);
  }
  return route?.exact === true && Math.hypot(walker.x - x, walker.z - z) < 0.15;
}

describe('kontener RESTORE', () => {
  it('zamknięty nie wpuszcza Pixa, a po otwarciu da się wejść i wyjść bez skoków', () => {
    const { x, z } = shape.structure;
    const paths = new Pathfinder(grid, mapSize);
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);

    shape.setStage('closed');
    paths.refresh(shape.structure, 7);
    follow(walker, paths, x, z);
    expect(shape.contains(walker.x, walker.z)).toBe(false);

    shape.setStage('open');
    paths.refresh(shape.structure, 7);
    expect(follow(walker, paths, x, z - 0.5)).toBe(true);
    expect(shape.isInterior(walker.x, walker.z, 0)).toBe(true);
    expect(follow(walker, paths, OPEN_GROUND.x, OPEN_GROUND.z)).toBe(true);
  });

  it('ściany i otwarte skrzydła pozostają przeszkodami', () => {
    shape.setStage('open');
    const { x, z } = shape.structure;
    const inside = createWalker(grid, x, z, 0);
    for (let i = 0; i < 600; i++) {
      stepWalker(inside, { x: 1, z: 0 }, grid, [], 1 / 60);
    }
    expect(inside.x).toBeLessThan(x + 1.5 - 0.2);
    // Środek skrzydła odchylonego na zewnątrz.
    expect(grid.clearance(x + 1.55, z + 3.6)).toBeLessThan(PIX_RADIUS);
  });
});

describe('MEDUSY', () => {
  it('ma sześć niezależnych tras nad wolną podłogą', () => {
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;
    const routes = planPatrols(mapSize, grid, (x, z) =>
      grid.clearance(x, z) > 0 ? floorAt(x, z) : 10,
    );
    expect(routes).toHaveLength(6);
    const units = routes.map(
      (route, index) => new MedusaPatrol(MEDUSA, route, createRandom(index), floorAt),
    );
    const scans = units.map(() => 0);
    const together: number[] = [];
    let previous = units.map(({ x, y, z, yaw }) => ({ x, y, z, yaw }));
    for (let time = 0; time < 240; time += DT) {
      for (const [index, unit] of units.entries()) {
        unit.update(DT);
        const last = previous[index];
        expect(grid.clearance(unit.x, unit.z)).toBeGreaterThan(0.8);
        expect(unit.y - floorAt(unit.x, unit.z)).toBeGreaterThan(MEDUSA.flightHeight - 0.5);
        expect(Math.hypot(unit.x - (last?.x ?? 0), unit.z - (last?.z ?? 0))).toBeLessThan(0.06);
        expect(Math.abs(unit.y - (last?.y ?? 0))).toBeLessThan(0.06);
        if (unit.activity === 'SCAN') {
          scans[index] = (scans[index] ?? 0) + DT;
        }
      }
      together.push(units.filter(({ activity }) => activity === 'SCAN').length);
      previous = units.map(({ x, y, z, yaw }) => ({ x, y, z, yaw }));
    }
    expect(Math.min(...scans)).toBeGreaterThan(20);
    expect(Math.min(...together)).toBeLessThan(2);
    expect(new Set(units.map(({ x }) => x.toFixed(2))).size).toBe(6);
  });
});

describe('koty', () => {
  const allowed: Record<CatActivity, CatActivity[]> = {
    idle: ['walk', 'run', 'sitDown', 'lieDown'],
    walk: ['idle'],
    run: ['idle'],
    sitDown: ['sit'],
    sit: ['standUp'],
    standUp: ['idle'],
    lieDown: ['sleep'],
    sleep: ['wakeUp'],
    wakeUp: ['idle'],
  };
  /** Ułamek czasu, jaki każdy kot spędził na danym zajęciu. */
  const shares = new Map<string, Record<CatActivity, number>>();

  it('jest ich sześć, każdy w innym miejscu poza jaskiniami', () => {
    const ids = ['CAT_01', 'CAT_02', 'CAT_03', 'CAT_04', 'CAT_05', 'CAT_06'];
    expect(CATS.map(({ id }) => id)).toEqual(ids);
    const caves = readCaves(layout);
    for (const { home } of CATS) {
      expect(grid.clearance(home.x, home.z)).toBeGreaterThan(CAT_MOTION.clearance + 1);
      expect(caves.some((cave) => isInsideCave(cave, home.x, home.z, home.radius))).toBe(false);
      for (const { home: other } of CATS) {
        if (other !== home) {
          const gap = Math.hypot(home.x - other.x, home.z - other.z);
          expect(gap).toBeGreaterThan(home.radius + other.radius + 5);
        }
      }
    }
  });

  it('zaczynają od różnych zajęć', () => {
    expect(new Set(CATS.map(({ start }) => start)).size).toBe(5);
  });

  it.each(CATS)(
    '$id zostaje w swoim obszarze i zachowuje kolejność ruchów',
    (config) => {
      const { x, z, radius } = config.home;
      const random = createRandom(Number(config.id.slice(-2)));
      const paths = new Pathfinder(grid, mapSize);
      const { stroller, behaviour } = createCatLife(config, random, grid, paths);
      const time: Partial<Record<CatActivity, number>> = {};
      let last = behaviour.activity;
      let clip = 0;
      for (let step = 0; step < 3600 / DT; step++) {
        clip += DT;
        behaviour.update(DT, clip > 1.5);
        stroller.update(DT);
        const { activity } = behaviour;
        if (activity !== last) {
          expect(allowed[last]).toContain(activity);
          last = activity;
          clip = 0;
        }
        time[activity] = (time[activity] ?? 0) + DT / 3600;
        const { walker } = stroller;
        const isInside = Math.hypot(walker.x - x, walker.z - z) < radius + 1.3;
        // Pix zmieści się między kotem a ścianą.
        const isPassable = grid.clearance(walker.x, walker.z) > CAT_MOTION.clearance - 0.2;
        const height = walker.y - (grid.floorHeight(walker.x, walker.z) ?? NaN);
        if (!isInside || !isPassable || !(Math.abs(height) < 0.05)) {
          throw new Error(`${config.id} w złym miejscu: ${JSON.stringify(walker)}`);
        }
      }
      expect(Object.keys(time)).toHaveLength(9);
      shares.set(config.id, time as Record<CatActivity, number>);
    },
    30_000,
  );

  it('różnią się charakterem', () => {
    const most = (activity: CatActivity): string | undefined =>
      [...shares].sort(([, a], [, b]) => b[activity] - a[activity])[0]?.[0];
    expect(most('sit')).toBe('CAT_02');
    expect(most('run')).toBe('CAT_03');
    expect(most('walk')).toBe('CAT_04');
    expect(most('sleep')).toBe('CAT_05');
  });

  it('kot sam przechodzi do nowego obszaru', () => {
    const config = CATS[0] as CatConfig;
    const paths = new Pathfinder(grid, mapSize);
    const { stroller, behaviour } = createCatLife(config, createRandom(2), grid, paths);
    behaviour.territory = { x: 5, z: 5, radius: 3 };
    for (let step = 0; step < 600 / DT; step++) {
      behaviour.update(DT, true);
      stroller.update(DT);
    }
    expect(Math.hypot(stroller.walker.x - 5, stroller.walker.z - 5)).toBeLessThan(4.3);
  });

  it('omijają się nawzajem i omijają Pixa', () => {
    const config = CATS[0] as CatConfig;
    const home = { ...config.home, radius: 2.5 };
    const others: Obstacle[] = [{ x: home.x + 1, z: home.z + 1, radius: PIX_RADIUS }];
    const cats = [1, 2, 3].map((seed) => {
      const paths = new Pathfinder(grid, mapSize);
      const shifted = { ...config, home: { ...home, x: home.x - 1 + seed * 0.7 } };
      const life = createCatLife(shifted, createRandom(seed), grid, paths);
      const obstacle = { x: life.stroller.walker.x, z: life.stroller.walker.z, radius: 0.16 };
      others.push(obstacle);
      return { ...life, paths, obstacle };
    });
    for (const { paths, obstacle } of cats) {
      paths.setMoving(others.filter((other) => other !== obstacle));
    }
    let closest = Infinity;
    for (let step = 0; step < 900 / DT; step++) {
      for (const { behaviour, stroller, obstacle } of cats) {
        behaviour.update(DT, true);
        stroller.update(DT);
        obstacle.x = stroller.walker.x;
        obstacle.z = stroller.walker.z;
      }
      for (const { obstacle } of cats) {
        for (const other of others) {
          if (other !== obstacle) {
            const gap = Math.hypot(obstacle.x - other.x, obstacle.z - other.z) - other.radius;
            closest = Math.min(closest, gap);
          }
        }
      }
    }
    expect(closest).toBeGreaterThan(0.1);
  });
});

describe('Patch', () => {
  it('odwiedza oba pokoje i nigdy nie opuszcza domu', () => {
    const [room] = home.rooms;
    expect(room).toBeDefined();
    const start = {
      x: ((room?.minX ?? 0) + (room?.maxX ?? 0)) / 2,
      z: ((room?.minZ ?? 0) + (room?.maxZ ?? 0)) / 2,
      yaw: 0,
    };
    const stroller = new Stroller(
      grid,
      new Pathfinder(grid, mapSize),
      start,
      MOL_GAIT,
      (x, z) => isInRooms(home, x, z),
    );
    const behaviour = new MolBehaviour(MOL, createRandom(3), stroller, home);
    const visited = new Set<string>();
    let rest = 0;
    for (let time = 0; time < 900; time += DT) {
      behaviour.update(DT);
      stroller.update(DT);
      const { x, z } = stroller.walker;
      expect(isInRooms(home, x, z)).toBe(true);
      expect(grid.clearance(x, z)).toBeGreaterThan(0.3);
      rest += behaviour.isResting ? DT : 0;
      for (const { name, minX, maxX, minZ, maxZ } of home.rooms) {
        if (x > minX && x < maxX && z > minZ && z < maxZ) {
          visited.add(name);
        }
      }
    }
    expect(visited.size).toBe(home.rooms.length);
    expect(rest).toBeGreaterThan(60);
  });
});

it('strażnik siedzi na wzniesieniu i nie blokuje przejścia', () => {
  const place = resolvePlacement(layout, grid, GUARDIAN);
  expect(place.y).toBeCloseTo(2.4, 1);
  const paths = new Pathfinder(grid, mapSize);
  paths.setObstacles([{ x: place.x, z: place.z, radius: GUARDIAN.obstacleRadius }]);
  const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
  expect(follow(walker, paths, 44.3, -49.5)).toBe(true);
}, 20_000);
