import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BIT_FINDS,
  BITS_TOTAL,
  CASE_BITS,
  CAT_BITS,
  collectFind,
  HEAP_BITS,
  VENDING_BITS,
  vendingPayout,
} from '../src/game/bits/bits.js';
import { deviceApproach, DEVICES } from '../src/game/devices/devices.config.js';
import { addDeviceCollisions } from '../src/game/devices/devices.js';
import { DeviceDesk, type VendingId } from '../src/game/devices/ledger.js';
import { isInsideCave, readCaves, type BinLayout } from '../src/game/layout.js';
import { PIX_RADIUS } from '../src/game/movement.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import { CONTAINER, GUARDIAN } from '../src/game/population.config.js';
import { resolvePlacement } from '../src/game/population.js';
import { ContainerShape } from '../src/game/props/containerShape.js';
import { PLACES } from '../src/game/story/places.js';
import { addCaseCollision, caseApproach } from '../src/game/story/questProps.js';
import { newStory, parseStory, type StoryState } from '../src/game/story/state.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

const MACHINES = Object.keys(VENDING_BITS) as VendingId[];

/** Używa automatu tak jak gra: naciska przycisk i zabiera to, co leży na tacy. */
function useMachine(state: StoryState, machine: VendingId): void {
  const desk = new DeviceDesk(state.devices, () => undefined);
  const payout = vendingPayout(machine);
  if (payout !== undefined && !desk.isRedeemed(payout.id)) {
    desk.dispense(machine, payout, 0);
  }
  state.bits += desk.take(machine, 10)?.amount ?? 0;
}

describe('bity', () => {
  it('w całym The Bin jest ich dokładnie 255', () => {
    const state = newStory();
    for (const find of BIT_FINDS) {
      expect(collectFind(state, find), find.id).toBe(true);
    }
    for (const machine of MACHINES) {
      useMachine(state, machine);
    }
    expect(state.bits + CAT_BITS + HEAP_BITS + CASE_BITS).toBe(BITS_TOTAL);
    expect(HEAP_BITS).toBe(50);
    expect(BITS_TOTAL).toBe(255);
  });

  it('po wczytaniu zapisu niczego nie da się zebrać drugi raz', () => {
    const state = newStory();
    BIT_FINDS.forEach((find) => collectFind(state, find));
    MACHINES.forEach((machine) => {
      useMachine(state, machine);
    });
    const loaded = parseStory(JSON.stringify(state));
    if (loaded === undefined) {
      throw new Error('Zapis się nie wczytał.');
    }
    expect(BIT_FINDS.some((find) => collectFind(loaded, find))).toBe(false);
    MACHINES.forEach((machine) => {
      useMachine(loaded, machine);
    });
    expect(loaded.bits).toBe(state.bits);
  });

  it('starszy zapis bez znalezisk zachowuje bity za koty', () => {
    const old: Record<string, unknown> = { ...newStory(), bits: 15 };
    delete old['bitsFound'];
    expect(parseStory(JSON.stringify(old))).toMatchObject({ bits: 15, bitsFound: [] });
  });

  it('zapis sprzed misji drukarki oddaje nadwyżkę, więc razem nadal jest 255', () => {
    const old: Record<string, unknown> = {
      ...newStory(),
      bits: 219 + 21 + CAT_BITS,
      bitsFound: BIT_FINDS.map(({ id }) => id),
    };
    delete old['printerQuest'];
    const loaded = parseStory(JSON.stringify(old));
    expect(loaded && loaded.bits + HEAP_BITS + CASE_BITS).toBe(BITS_TOTAL);
    // Drugie wczytanie niczego już nie zabiera.
    expect(parseStory(JSON.stringify(loaded))?.bits).toBe(loaded?.bits);
  });

  it('automaty dają 1, 0 i 20 bitów', () => {
    expect(Object.values(VENDING_BITS).sort((a, b) => a - b)).toEqual([0, 1, 20]);
  });
});

describe('miejsca bitów', () => {
  let grid: NavGrid;
  let layout: BinLayout;
  let paths: Pathfinder;
  let guardian: { x: number; z: number };

  beforeAll(async () => {
    const models = new URL('../public/assets/models/', import.meta.url);
    layout = JSON.parse(
      await readFile(new URL('The_Bin_layout.json', models), 'utf8'),
    ) as BinLayout;
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const data = await readFile(new URL('The_Bin_Collision.glb', models));
    const container = await LoadAssetContainerAsync(new Uint8Array(data), scene, {
      pluginExtension: '.glb',
    });
    const size = layout.grid.size_uv[0];
    grid = createNavGrid(container, size, ZONES);
    grid.addStructure(new ContainerShape(resolvePlacement(layout, grid, CONTAINER)).structure);
    addDeviceCollisions(grid);
    addCaseCollision(grid);
    paths = new Pathfinder(grid, size);
    guardian = resolvePlacement(layout, grid, GUARDIAN);
    paths.setObstacles([{ ...guardian, radius: GUARDIAN.obstacleRadius }]);
    engine.dispose();
  }, 60_000);

  it('Pix dojdzie do każdej garści, a żadna nie leży na innym przedmiocie', () => {
    expect(new Set(BIT_FINDS.map(({ id }) => id)).size).toBe(BIT_FINDS.length);
    const others = [
      ...DEVICES,
      ...DEVICES.map(deviceApproach),
      PLACES.note,
      PLACES.plate,
      ...PLACES.blocks,
      ...PLACES.batteries,
      ...PLACES.sheets,
      PLACES.heap.approach,
      PLACES.suitcase,
    ];
    for (const { id, x, z } of BIT_FINDS) {
      expect(grid.clearance(x, z), id).toBeGreaterThan(0.85);
      expect(paths.find({ x: 24, z: -1 }, { x, z })?.exact, id).toBe(true);
      for (const other of others) {
        expect(Math.hypot(other.x - x, other.z - z), id).toBeGreaterThan(2);
      }
    }
  });

  it('Pix dojdzie do kartek, do sterty z mapy i do walizki', () => {
    const spots = [...PLACES.sheets, PLACES.heap.approach, caseApproach()];
    for (const { x, z } of spots) {
      const name = `${String(x)} ${String(z)}`;
      expect(grid.clearance(x, z), name).toBeGreaterThan(PIX_RADIUS);
      expect(paths.find({ x: 24, z: -1 }, { x, z })?.exact, name).toBe(true);
    }
    const south = readCaves(layout).find(({ id }) => id === 'C03');
    expect(south && isInsideCave(south, PLACES.suitcase.x, PLACES.suitcase.z, 0)).toBe(true);
    const { heap } = PLACES;
    expect(Math.hypot(heap.x - guardian.x, heap.z - guardian.z)).toBeLessThan(6);
  });

  it('leżą w obu jaskiniach, przy strażniku i przy kontenerze', () => {
    const near = (x: number, z: number, radius: number): number =>
      BIT_FINDS.filter((find) => Math.hypot(find.x - x, find.z - z) < radius).length;
    const caves = readCaves(layout);
    for (const id of ['C02', 'C03']) {
      const cave = caves.find((other) => other.id === id);
      const inside = BIT_FINDS.filter(({ x, z }) => cave && isInsideCave(cave, x, z, 0));
      expect(inside.length, id).toBeGreaterThanOrEqual(4);
    }
    const container = resolvePlacement(layout, grid, CONTAINER);
    expect(near(guardian.x, guardian.z, 13)).toBeGreaterThanOrEqual(4);
    expect(near(container.x, container.z, 7)).toBe(4);
  });
});
