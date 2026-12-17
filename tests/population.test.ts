/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { readCaves, type BinLayout, type Cave } from '../src/game/layout.js';
import { createWalker, PIX_RADIUS, stepWalker, type Walker } from '../src/game/movement.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { Navigator } from '../src/game/navigator.js';
import { CAT_GAIT } from '../src/game/npc/cat.js';
import { CatBehaviour, type CatActivity } from '../src/game/npc/catBehaviour.js';
import { MedusaPatrol } from '../src/game/npc/medusaPatrol.js';
import { MOL_GAIT } from '../src/game/npc/mol.js';
import { isInRooms, MolBehaviour } from '../src/game/npc/molBehaviour.js';
import { Stroller } from '../src/game/npc/stroller.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import { CAT, CONTAINER, GUARDIAN, MEDUSA, MOL } from '../src/game/population.config.js';
import { planPatrols, resolvePlacement } from '../src/game/population.js';
import { ContainerShape } from '../src/game/props/containerShape.js';
import { createRandom } from '../src/game/random.js';
import { PIX_START } from '../src/game/start.js';
import { createNavGrid } from '../src/game/world.js';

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
  grid = createNavGrid(container, mapSize);
  shape = new ContainerShape(resolvePlacement(layout, grid, CONTAINER));
  grid.addStructure(shape.structure);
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
    const walker = createWalker(grid, PIX_START.x, PIX_START.z, 0);

    shape.setStage('closed');
    paths.refresh(shape.structure, 7);
    follow(walker, paths, x, z);
    expect(shape.contains(walker.x, walker.z)).toBe(false);

    shape.setStage('open');
    paths.refresh(shape.structure, 7);
    expect(follow(walker, paths, x, z - 0.5)).toBe(true);
    expect(shape.isInterior(walker.x, walker.z, 0)).toBe(true);
    expect(follow(walker, paths, PIX_START.x, PIX_START.z)).toBe(true);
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

describe('kot', () => {
  it('spaceruje tylko po swoim obszarze i zachowuje naturalną kolejność ruchów', () => {
    const { x, z, radius } = CAT.home;
    const stroller = new Stroller(
      grid,
      new Pathfinder(grid, mapSize),
      { x, z, yaw: 0 },
      CAT_GAIT,
      (px, pz) => Math.hypot(px - x, pz - z) <= radius + 1,
    );
    const behaviour = new CatBehaviour(CAT, createRandom(5), stroller);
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
    const seen = new Set<CatActivity>();
    let last = behaviour.activity;
    let clip = 0;
    for (let time = 0; time < 1200; time += DT) {
      clip += DT;
      behaviour.update(DT, clip > 1.5);
      stroller.update(DT);
      const { activity } = behaviour;
      if (activity !== last) {
        expect(allowed[last]).toContain(activity);
        last = activity;
        clip = 0;
      }
      seen.add(activity);
      const { walker } = stroller;
      expect(Math.hypot(walker.x - x, walker.z - z)).toBeLessThan(radius + 1.3);
      expect(grid.clearance(walker.x, walker.z)).toBeGreaterThan(0.15);
      if (activity !== 'walk' && activity !== 'run') {
        expect(stroller.speed).toBeLessThan(0.8);
      }
    }
    expect(seen.size).toBe(9);
  });
});

describe('Mól', () => {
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
  const walker = createWalker(grid, PIX_START.x, PIX_START.z, 0);
  expect(follow(walker, paths, 44.3, -49.5)).toBe(true);
}, 20_000);
