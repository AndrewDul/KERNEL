/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { isInsideCave, readCaves, type BinLayout } from '../src/game/layout.js';
import { createWalker, PIX_RADIUS, stepWalker, type Walker } from '../src/game/movement.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { Navigator } from '../src/game/navigator.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import { editGlb } from '../src/game/glb.js';
import { batchLinks } from '../src/game/glbBatch.js';
import { isReplacedSector } from '../src/game/scrap/zones.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

/** Otwarta przestrzeń między podjazdem a wejściem do C02. */
const OPEN_GROUND = { x: 24, z: -1 } as const;
const MODELS = new URL('../public/assets/models/', import.meta.url);

/** Postać stojąca na otwartej przestrzeni niedaleko startu Pixa. */
const BYSTANDER = { x: 21.2, z: 1.5, radius: 0.4 } as const;

let grid: NavGrid;
let layout: BinLayout;

beforeAll(async () => {
  layout = JSON.parse(
    await readFile(new URL('The_Bin_layout.json', MODELS), 'utf8'),
  ) as BinLayout;
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const data = await readFile(new URL('The_Bin_Collision.glb', MODELS));
  const container = await LoadAssetContainerAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
  });
  grid = createNavGrid(container, layout.grid.size_uv[0], ZONES);
  engine.dispose();
}, 60_000);

/** Idzie po linii prostej do kolejnych punktów planu [u, v]. */
function walkTo(walker: Walker, points: [number, number][]): void {
  for (const [u, v] of points) {
    for (let i = 0; i < 3000; i++) {
      const dx = u - 62.5 - walker.x;
      const dz = v - 62.5 - walker.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.1) {
        break;
      }
      stepWalker(walker, { x: dx / distance, z: dz / distance }, grid, [], 1 / 60);
    }
    expect(Math.hypot(u - 62.5 - walker.x, v - 62.5 - walker.z)).toBeLessThan(0.15);
  }
}

describe('ruch po The Bin', () => {
  it('na otwartej przestrzeni jest wolna podłoga', () => {
    expect(grid.clearance(OPEN_GROUND.x, OPEN_GROUND.z)).toBeGreaterThan(1);
  });

  it('Pix wchodzi podjazdem na platformę 2,4 m', () => {
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
    walkTo(walker, [
      [91, 55.3],
      [96.5, 48],
    ]);
    expect(walker.y).toBeCloseTo(1.2, 1);
    walkTo(walker, [
      [102, 40.7],
      [106.8, 30],
    ]);
    expect(walker.y).toBeCloseTo(2.4, 2);
  });

  it('Pix nie spada z krawędzi platformy', () => {
    const walker = createWalker(grid, 106.8 - 62.5, 30 - 62.5, 0);
    for (let i = 0; i < 1800; i++) {
      stepWalker(walker, { x: -1, z: 0 }, grid, [], 1 / 60);
      expect(walker.y).toBeGreaterThan(2.3);
    }
  });

  it('Pix wchodzi do jaskini C02 i nie przenika ścian', () => {
    const walker = createWalker(grid, 98 - 62.5, 61 - 62.5, 0);
    walkTo(walker, [
      [111, 61],
      [112, 57.5],
      [119, 57.5],
    ]);
    const cave = readCaves(layout).find(({ id }) => id === 'C02');
    expect(cave && isInsideCave(cave, walker.x, walker.z, 0)).toBe(true);
    for (let i = 0; i < 900; i++) {
      stepWalker(walker, { x: 1, z: 0 }, grid, [], 1 / 60);
    }
    expect(walker.x).toBeLessThan(60.5);
    expect(grid.clearance(walker.x, walker.z)).toBeGreaterThan(PIX_RADIUS - 0.05);
  });

  it('Pix omija postać', () => {
    const walker = createWalker(grid, BYSTANDER.x - 1.5, BYSTANDER.z + 0.1, 0);
    for (let i = 0; i < 120; i++) {
      stepWalker(walker, { x: 1, z: 0 }, grid, [BYSTANDER], 1 / 60);
      expect(Math.hypot(walker.x - BYSTANDER.x, walker.z - BYSTANDER.z)).toBeGreaterThan(0.67);
    }
  });
});

/** Prowadzi Pixa do celu i przy każdym kroku sprawdza, czy stoi na wolnej podłodze. */
function navigate(walker: Walker, pathfinder: Pathfinder, x: number, z: number): boolean {
  const navigator = new Navigator(pathfinder);
  const route = navigator.goTo(walker, { x, z });
  let height = walker.y;
  for (let i = 0; i < 60 * 240 && navigator.isActive; i++) {
    const { x: fromX, z: fromZ } = walker;
    stepWalker(walker, navigator.steer(walker, 1 / 60), grid, pathfinder.obstacles, 1 / 60);
    if (
      grid.clearance(walker.x, walker.z) < PIX_RADIUS - 0.05 ||
      Math.hypot(walker.x - fromX, walker.z - fromZ) > 0.05 ||
      Math.abs(walker.y - height) > 0.12
    ) {
      throw new Error(`Przeskok albo przenikanie w ${String(walker.x)}, ${String(walker.z)}`);
    }
    height = walker.y;
  }
  return route?.exact === true && !navigator.isActive;
}

describe('trasa po wskazaniu celu', () => {
  let pathfinder: Pathfinder;

  beforeAll(() => {
    pathfinder = new Pathfinder(grid, layout.grid.size_uv[0]);
    pathfinder.setObstacles([BYSTANDER]);
  });

  it('prowadzi kolejno przez wszystkie dziewięć pokoi i z powrotem', () => {
    const rooms = readCaves(layout).flatMap((cave) => cave.rooms);
    expect(rooms).toHaveLength(9);
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
    for (const room of rooms) {
      // Środek pokoju z niewielkim przesunięciem, bo w samym środku może stać ściana.
      const x = (room.minX + room.maxX) / 2;
      const z = (room.minZ + room.maxZ) / 2;
      expect(navigate(walker, pathfinder, x, z), `pokój ${room.name}`).toBe(true);
      expect(Math.hypot(walker.x - x, walker.z - z)).toBeLessThan(0.1);
    }
    expect(navigate(walker, pathfinder, OPEN_GROUND.x, OPEN_GROUND.z)).toBe(true);
  }, 60_000);

  it('wchodzi podjazdem na platformę i schodzi z niej', () => {
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
    expect(navigate(walker, pathfinder, 44.3, -32.5)).toBe(true);
    expect(walker.y).toBeCloseTo(2.4, 2);
    expect(navigate(walker, pathfinder, OPEN_GROUND.x, OPEN_GROUND.z)).toBe(true);
    expect(walker.y).toBeLessThan(0.3);
  });

  it('omija postać stojącą na wprost', () => {
    const walker = createWalker(grid, BYSTANDER.x - 2, BYSTANDER.z, 0);
    expect(navigate(walker, pathfinder, BYSTANDER.x + 2, BYSTANDER.z)).toBe(true);
  });

  it('dla niedostępnego punktu wybiera najbliższe osiągalne miejsce', () => {
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
    // Ściana za jaskinią C02.
    const route = pathfinder.find(walker, { x: 62, z: 0 });
    const goal = route?.points.at(-1);
    expect(route?.exact).toBe(false);
    expect(goal && Math.hypot(goal.x - 62, goal.z)).toBeLessThan(3);
    navigate(walker, pathfinder, 62, 0);
    expect(goal && Math.hypot(goal.x - walker.x, goal.z - walker.z)).toBeLessThan(0.1);
  });

  it('zmiana celu w drodze działa od razu', () => {
    const navigator = new Navigator(pathfinder);
    const walker = createWalker(grid, OPEN_GROUND.x, OPEN_GROUND.z, 0);
    navigator.goTo(walker, { x: 10, z: -1 });
    for (let i = 0; i < 60; i++) {
      stepWalker(walker, navigator.steer(walker, 1 / 60), grid, [BYSTANDER], 1 / 60);
    }
    expect(walker.x).toBeLessThan(OPEN_GROUND.x - 0.5);
    navigator.goTo(walker, { x: walker.x, z: 12 });
    expect(navigator.steer(walker, 1 / 60).z).toBeGreaterThan(0.5);
  });
});

it.each(['The_Bin.glb', 'The_Bin_Lite.glb'])(
  'grupuje powtarzane elementy w %s',
  async (file) => {
    const data = await readFile(new URL(file, MODELS));
    const source = new Uint8Array(data).buffer;
    const { bytes, copies } = batchLinks(source);
    const header = new DataView(bytes.buffer);
    expect(header.getUint32(8, true)).toBe(bytes.length);
    const count = [...copies.values()].reduce((sum, list) => sum + list.length / 16, 0);
    expect(count).toBeGreaterThan(1000);
    expect(copies.size).toBeLessThan(count / 4);
    // Dekoracje stref Z01 i Z14 ustępują miejsca nowym stertom.
    editGlb(new Uint8Array(bytes).buffer, ({ nodes, scenes }) => {
      const drawn = scenes.flatMap((scene) => scene.nodes.map((index) => nodes[index]));
      expect(drawn.length).toBeGreaterThan(100);
      expect(drawn.some((node) => isReplacedSector(node?.extras?.sector_path))).toBe(false);
    });
  },
);

it('plik układu opisuje trzy jaskinie z grupami odsłaniania', () => {
  const caves = readCaves(layout);
  expect(caves.map(({ id }) => id)).toEqual(['C01', 'C02', 'C03']);
  expect([...(caves[0]?.groups ?? [])].sort()).toEqual([
    'C01_Front',
    'C01_Overhang',
    'C01_Roof',
  ]);
});
