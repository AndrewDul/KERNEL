import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  chipDrop,
  DEVICE_TIMES,
  DeviceDesk,
  isLedger,
  newLedger,
} from '../src/game/devices/ledger.js';
import {
  DEVICES,
  DEVICE_SHAPES,
  deviceApproach,
  deviceFootprint,
} from '../src/game/devices/devices.config.js';
import { addDeviceCollisions } from '../src/game/devices/devices.js';
import { isInsideCave, readCaves, type BinLayout, type Cave } from '../src/game/layout.js';
import { createWalker, PIX_RADIUS, stepWalker } from '../src/game/movement.js';
import { Navigator } from '../src/game/navigator.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { hallStructure, officeStructure } from '../src/game/office/officeRoom.js';
import { Pathfinder, WALK_CLEARANCE } from '../src/game/pathfinder.js';
import { CATS, CONTAINER, GUARDIAN } from '../src/game/population.config.js';
import { resolvePlacement } from '../src/game/population.js';
import { ContainerShape } from '../src/game/props/containerShape.js';
import { QUALITY } from '../src/game/quality.js';
import { fanAngle } from '../src/game/scrap/movingParts.js';
import { scrapLevel } from '../src/game/scrap/scrapField.js';
import { eventAt } from '../src/game/scrap/timing.js';
import { PLACES } from '../src/game/story/places.js';
import { newStory, parseStory } from '../src/game/story/state.js';
import { distanceToBox, toWorld } from '../src/game/structures.js';
import { atlasOf, theBinFiles } from '../src/game/theBinModels.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

const MODELS = new URL('../public/assets/models/', import.meta.url);
const START = { x: 24, z: -1 };

let grid: NavGrid;
/** Siatka bez urządzeń, żeby sprawdzić, czy nie stoją w stertach. */
let bare: NavGrid;
let caves: Cave[];
let layout: BinLayout;
let paths: Pathfinder;

beforeAll(async () => {
  layout = JSON.parse(
    await readFile(new URL('The_Bin_layout.json', MODELS), 'utf8'),
  ) as BinLayout;
  caves = readCaves(layout);
  const size = layout.grid.size_uv[0];
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const data = await readFile(new URL('The_Bin_Collision.glb', MODELS));
  const container = await LoadAssetContainerAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
  });
  bare = createNavGrid(container, size, ZONES);
  grid = createNavGrid(container, size, ZONES);
  grid.addStructure(new ContainerShape(resolvePlacement(layout, grid, CONTAINER)).structure);
  addDeviceCollisions(grid);
  grid.addStructure(officeStructure());
  grid.addStructure(hallStructure());
  paths = new Pathfinder(grid, size);
  const guardian = resolvePlacement(layout, grid, GUARDIAN);
  paths.setObstacles([{ ...guardian, radius: GUARDIAN.obstacleRadius }]);
  engine.dispose();
}, 60_000);

const isReachable = (x: number, z: number): boolean =>
  paths.find(START, { x, z })?.exact === true;

describe('sterty', () => {
  it('zajmują 17 stref i 117 elementów, a S_Disc_A jest w wersji z Quality Lab', () => {
    expect(ZONES.map(({ id }) => id)).toEqual(
      Array.from({ length: 17 }, (_, index) => `Z${String(index + 1).padStart(2, '0')}`),
    );
    const items = ZONES.flatMap(({ instances }) => instances);
    expect(items).toHaveLength(117);
    expect(new Set(items.map(({ id }) => id)).size).toBe(117);
    expect(items.filter(({ model }) => model === 'S_Disc_A').map(({ id }) => id)).toEqual([
      'Z06_02',
      'Z08_01',
      'Z10_02',
      'Z12_08',
      'Z17_03',
    ]);
    expect(atlasOf('S_Disc_A')).toBe('quality-lab');
    expect(atlasOf('S_Disc_B')).toBe('assets');
  });

  it('stoją na podłodze', () => {
    for (const { origin, instances } of ZONES) {
      for (const { id, position } of instances) {
        const floor = bare.floorHeight(origin[0] + position[0], origin[2] + position[2]);
        expect(Math.abs((floor ?? Infinity) - origin[1] - position[1]), id).toBeLessThan(0.08);
      }
    }
  });

  it('mają pełne wnętrza brył i wolne środki zakrętów', () => {
    for (const { origin, colliders } of ZONES) {
      for (const { name, footXZ } of colliders) {
        const x = footXZ.reduce((sum, [value]) => sum + value, 0) / footXZ.length;
        const z = footXZ.reduce((sum, [, value]) => sum + value, 0) / footXZ.length;
        expect(bare.clearance(origin[0] + x, origin[2] + z), name).toBe(0);
      }
    }
    // Wnętrza sterty Z02, Z11, Z12, Z13 i Z04, do których prowadzi otwarta strona.
    for (const [x, z] of [
      [-22, -34],
      [-9, 5],
      [-34, 10.5],
      [10, 11],
      [9, -31],
    ] as const) {
      expect(isReachable(x, z), `${String(x)}, ${String(z)}`).toBe(true);
    }
  });

  it('nie zastawiają jaskiń, kotów ani miejsc misji', () => {
    for (const { id, rooms } of caves) {
      for (const { minX, maxX, minZ, maxZ } of rooms) {
        expect(isReachable((minX + maxX) / 2, (minZ + maxZ) / 2), id).toBe(true);
      }
    }
    for (const { id, home } of CATS) {
      expect(grid.clearance(home.x, home.z), id).toBeGreaterThan(2);
      expect(isReachable(home.x, home.z), id).toBe(true);
    }
    for (const { x, z } of [PLACES.note]) {
      expect(isReachable(x, z)).toBe(true);
    }
    for (const { x, z } of PLACES.batteries) {
      expect(isReachable(x, z), `bateria ${String(x)}, ${String(z)}`).toBe(true);
      expect(caves.some((cave) => isInsideCave(cave, x, z, 0))).toBe(true);
    }
  });
});

describe('urządzenia', () => {
  it('jest ich dziewięć: po jednym i trzy oddalone automaty', () => {
    const count = new Map<string, number>();
    for (const { model } of DEVICES) {
      count.set(model, (count.get(model) ?? 0) + 1);
    }
    expect(Object.fromEntries(count)).toEqual({
      NPC_Printer: 1,
      NPC_Calculator: 1,
      Vending: 3,
      CRT_99: 1,
      CRT_404: 1,
      CRT_Update: 1,
      LCD_Broken: 1,
    });
    expect(new Set(DEVICES.map(({ id }) => id)).size).toBe(9);
    expect(new Set(DEVICES.map(({ phase }) => phase)).size).toBe(9);
    const machines = DEVICES.filter(({ model }) => model === 'Vending');
    for (const a of machines) {
      for (const b of machines) {
        if (a !== b) {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(40);
        }
      }
    }
  });

  it('nie stoją w stertach ani ścianach, a Pix może do każdego podejść', () => {
    for (const config of DEVICES) {
      const { halfX, halfZ } = DEVICE_SHAPES[config.model];
      const box = deviceFootprint(config);
      for (const [sideX, sideZ] of [
        [0, 0],
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        const { x, z } = toWorld(box, sideX * halfX, sideZ * halfZ);
        expect(bare.clearance(x, z), config.id).toBeGreaterThan(0.2);
      }
      expect(grid.clearance(config.x, config.z), config.id).toBeLessThan(0);
      const spot = deviceApproach(config);
      expect(grid.clearance(spot.x, spot.z), config.id).toBeGreaterThan(WALK_CLEARANCE);
      expect(distanceToBox(box, spot.x, spot.z), config.id).toBeGreaterThan(PIX_RADIUS);
      expect(isReachable(spot.x, spot.z), config.id).toBe(true);
      // Pix patrzy z podejścia prosto na urządzenie.
      const ahead = Math.atan2(config.x - spot.x, config.z - spot.z);
      expect(Math.cos(ahead - spot.yaw), config.id).toBeGreaterThan(0.999);
    }
  });

  it('drukarka stoi blisko wejścia do domu Patcha, ale poza jego drogą', () => {
    const printer = DEVICES.find(({ id }) => id === 'NPC_PRINTER');
    const entrance = { x: -42.1, z: -46.2 };
    const distance = Math.hypot((printer?.x ?? 0) - entrance.x, (printer?.z ?? 0) - entrance.z);
    expect(distance).toBeGreaterThan(3);
    expect(distance).toBeLessThan(7);
    // Korytarz i pas przed wejściem zostają wolne.
    for (let z = -49; z <= -40; z += 0.5) {
      expect(grid.clearance(entrance.x, z)).toBeGreaterThan(WALK_CLEARANCE);
    }
  });
});

it('Pix obchodzi pieszo wszystkie urządzenia, sterty, jaskinie i miejsca misji', () => {
  const walker = createWalker(grid, START.x, START.z, 0);
  const stops = [
    ...DEVICES.map((config) => ({ name: config.id, ...deviceApproach(config) })),
    ...caves.flatMap(({ id, rooms }) =>
      rooms.map(({ minX, maxX, minZ, maxZ }) => ({
        name: id,
        x: (minX + maxX) / 2,
        z: (minZ + maxZ) / 2,
      })),
    ),
    // Obok każdej sterty, po stronie najbliższego wolnego miejsca.
    ...ZONES.map(({ id, origin, colliders }) => ({ name: id, ...beside(origin, colliders) })),
  ];
  for (const { name, x, z } of stops) {
    const navigator = new Navigator(paths);
    navigator.goTo(walker, { x, z });
    for (let i = 0; i < 60 * 150 && navigator.isActive; i++) {
      stepWalker(walker, navigator.steer(walker, 1 / 60), grid, paths.obstacles, 1 / 60);
    }
    expect(Math.hypot(walker.x - x, walker.z - z), name).toBeLessThan(0.6);
  }
}, 60_000);

/** Wolne miejsce najbliżej środka strefy. */
function beside(
  [x, , z]: [number, number, number],
  colliders: (typeof ZONES)[number]['colliders'],
): { x: number; z: number } {
  const points = colliders.flatMap(({ footXZ }) => footXZ);
  const centerX = x + points.reduce((sum, point) => sum + point[0], 0) / points.length;
  const centerZ = z + points.reduce((sum, point) => sum + point[1], 0) / points.length;
  for (let radius = 0; radius < 20; radius += 0.5) {
    for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 12) {
      const spot = {
        x: centerX + radius * Math.sin(angle),
        z: centerZ + radius * Math.cos(angle),
      };
      if (grid.clearance(spot.x, spot.z) > 1 && isReachable(spot.x, spot.z)) {
        return spot;
      }
    }
  }
  throw new Error('Do strefy nie da się podejść.');
}

describe('wypłaty i wydruki', () => {
  it('chip wypada raz, a drugi odbiór i powtórzony numer są odrzucane', () => {
    const ledger = newLedger();
    let saves = 0;
    const desk = new DeviceDesk(ledger, () => {
      saves++;
    });
    expect(desk.dispense('VENDING_01', { id: 'a', amount: 3 }, 10)).toBe(true);
    // Wypłata jest zapisana, zanim skończy się animacja.
    expect(saves).toBe(1);
    expect(desk.payoutPhase('VENDING_01', 10.1)).toBe('motor');
    expect(desk.payoutPhase('VENDING_01', 10.6)).toBe('fall');
    expect(desk.take('VENDING_01', 10.6)).toBeUndefined();
    expect(desk.isRejecting('VENDING_01', 10.7)).toBe(true);
    expect(desk.isRejecting('VENDING_02', 10.7)).toBe(false);
    expect(desk.payoutPhase('VENDING_02', 10.7)).toBeUndefined();
    expect(desk.dispense('VENDING_02', { id: 'a', amount: 3 }, 11)).toBe(false);
    expect(desk.payoutPhase('VENDING_01', 11.3)).toBe('tray');
    expect(desk.take('VENDING_01', 11.3)).toEqual({ id: 'a', amount: 3 });
    expect(desk.take('VENDING_01', 11.4)).toBeUndefined();
    expect(desk.dispense('VENDING_01', { id: 'a', amount: 3 }, 12)).toBe(false);
  });

  it('wydruk wysuwa się, czeka i daje się oderwać raz', () => {
    const ledger = newLedger();
    const desk = new DeviceDesk(ledger, () => undefined);
    expect(desk.tear(0)).toBeUndefined();
    expect(desk.feed('map', 0)).toBe(true);
    expect(desk.tear(1)).toBeUndefined();
    expect(desk.printing(DEVICE_TIMES.feed)?.phase).toBe('ready');
    expect(desk.tear(3)).toBe('map');
    desk.update(3.2);
    expect(desk.printing(3.2)?.phase).toBe('cut');
    desk.update(3.6);
    expect(desk.printing(3.6)).toBeUndefined();
    expect(desk.feed('map', 4)).toBe(false);
  });

  it('po wczytaniu zapisu chip leży na tacy, a stary zapis dostaje pusty stan', () => {
    const story = newStory();
    story.devices.waiting.VENDING_03 = { id: 'b', amount: 1 };
    const loaded = parseStory(JSON.stringify(story));
    expect(loaded?.devices).toEqual(story.devices);
    const desk = new DeviceDesk(loaded?.devices ?? newLedger(), () => undefined);
    expect(desk.payoutPhase('VENDING_03', 0)).toBe('tray');

    const old: Record<string, unknown> = { ...newStory() };
    delete old['devices'];
    expect(parseStory(JSON.stringify(old))?.devices).toEqual(newLedger());
    expect(isLedger({ ...newLedger(), waiting: { VENDING_01: 5 } })).toBe(false);
  });

  it('chip spada z podajnika na tacę i nie przenika jej dna', () => {
    const spawn = { x: 0, y: 0.526, z: 0.52 };
    const exit = { x: 0, y: 0.291, z: 0.57 };
    expect(chipDrop(DEVICE_TIMES.fall, spawn, exit)).toEqual(spawn);
    for (let time = 0; time < 3; time += 1 / 60) {
      expect(chipDrop(time, spawn, exit).y).toBeGreaterThanOrEqual(exit.y);
    }
    expect(chipDrop(Infinity, spawn, exit)).toEqual(exit);
    expect(chipDrop(DEVICE_TIMES.tray, spawn, exit).y).toBeCloseTo(exit.y, 2);
  });
});

describe('efekty i warianty', () => {
  it('przerwy między zdarzeniami mieszczą się w podanym zakresie i zależą od fazy', () => {
    const starts = (phase: number): number[] => {
      const found: number[] = [];
      let last: number | undefined;
      for (let time = 0; time < 600; time += 0.05) {
        const { index, elapsed } = eventAt(time, phase, 14, 25);
        expect(elapsed).toBeGreaterThanOrEqual(0);
        if (last !== undefined && index !== last) {
          found.push(time);
        }
        last = index;
      }
      return found;
    };
    const events = starts(0.3);
    for (const [index, time] of events.slice(1).entries()) {
      const gap = time - (events[index] ?? 0);
      expect(gap).toBeGreaterThan(13.9);
      expect(gap).toBeLessThan(25.1);
    }
    expect(Math.abs((events[0] ?? 0) - (starts(0.8)[0] ?? 0))).toBeGreaterThan(0.5);
  });

  it('wentylator nie przeskakuje między kolejnymi ruchami', () => {
    let last = fanAngle(0, 0.4);
    for (let time = 0; time < 300; time += 1 / 60) {
      const angle = fanAngle(time, 0.4);
      expect(Math.abs(angle - last)).toBeLessThan(4);
      last = angle;
    }
  });

  it('wariant zależy od gęstości obrazu i nie miga na granicy', () => {
    expect(scrapLevel(90, 3, 2)).toBe(0);
    expect(scrapLevel(66, 3, 2)).toBe(1);
    expect(scrapLevel(66, 3, 0)).toBe(0);
    expect(scrapLevel(20, 3, 0)).toBe(2);
    expect(scrapLevel(90, 2, 1)).toBe(0);
    expect(scrapLevel(20, 2, 0)).toBe(1);
    expect(scrapLevel(90, 1, 0)).toBe(0);
  });

  it('każda jakość pobiera istniejące pliki i jeden rozmiar tekstur obu atlasów', () => {
    for (const quality of Object.values(QUALITY)) {
      const files = theBinFiles(quality);
      for (const file of files) {
        expect(existsSync(new URL(file, MODELS)), file).toBe(true);
      }
      const size = quality.name === 'high' ? '2048' : '1024';
      const textures = files.filter((file) => file.endsWith('.png'));
      expect(textures).toHaveLength(8);
      expect(textures.every((file) => file.includes(size))).toBe(true);
    }
  });
});

describe('Gabinet za drugą dolną jaskinią', () => {
  const mouth = { x: 45.7, z: 14.8 };
  const office = { x: 47.6, z: 50 };

  it('ma otwarty próg, przez który Pix przechodzi zwykłym krokiem', () => {
    const walker = createWalker(grid, mouth.x, mouth.z, 0);
    for (let i = 0; i < 1200 && walker.z < 47; i++) {
      stepWalker(walker, { x: 0, z: 1 }, grid, [], 1 / 60);
    }
    expect(walker.z).toBeGreaterThan(46.9);
  });

  it('ma tylko to jedno wejście', () => {
    const route = paths.find(START, office);
    expect(route?.exact).toBe(true);
    const crossed = (route?.points ?? []).some(({ x, z }) => x < 44 && z > 30);
    expect(crossed).toBe(false);
  });
});
