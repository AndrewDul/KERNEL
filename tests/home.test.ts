/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DRAWER_SPOT,
  LAMP_SPOT,
  MOL_FIT,
  MUG_SPOT,
  PIX_FIT,
} from '../src/game/home/deskScripts.js';
import { createDeskStructure, DESK_SCALE, WORKSTATION } from '../src/game/home/workstation.js';
import { isInside, readCaves, type BinLayout, type Cave } from '../src/game/layout.js';
import { PIX_RADIUS, type Vec2 } from '../src/game/movement.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { MOL_GAIT } from '../src/game/npc/mol.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import { CONTAINER, GUARDIAN, MOL } from '../src/game/population.config.js';
import { resolvePlacement } from '../src/game/population.js';
import { ContainerShape } from '../src/game/props/containerShape.js';
import { PLACES } from '../src/game/story/places.js';
import { toWorld } from '../src/game/structures.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

const MODELS = new URL('../public/assets/models/', import.meta.url);

let grid: NavGrid;
let home: Cave;
let pathfinder: Pathfinder;

beforeAll(async () => {
  const layout = JSON.parse(
    await readFile(new URL('The_Bin_layout.json', MODELS), 'utf8'),
  ) as BinLayout;
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const data = await readFile(new URL('The_Bin_Collision.glb', MODELS));
  const container = await LoadAssetContainerAsync(new Uint8Array(data), scene, {
    pluginExtension: '.glb',
  });
  const size = layout.grid.size_uv[0];
  grid = createNavGrid(container, size, ZONES);
  grid.addStructure(new ContainerShape(resolvePlacement(layout, grid, CONTAINER)).structure);
  grid.addStructure(createDeskStructure());
  pathfinder = new Pathfinder(grid, size);
  const { x, z } = resolvePlacement(layout, grid, GUARDIAN);
  pathfinder.setObstacles([{ x, z, radius: GUARDIAN.obstacleRadius }]);
  const cave = readCaves(layout).find(({ id }) => id === MOL.cave);
  if (cave === undefined) {
    throw new Error('Brak domu Móla.');
  }
  home = cave;
  engine.dispose();
}, 60_000);

const atDesk = ({ x, z }: Vec2): Vec2 => toWorld(WORKSTATION, x * DESK_SCALE, z * DESK_SCALE);

describe('dom Móla', () => {
  it('biurko stoi w lewej części jaskini i blokuje przejście', () => {
    const [room] = home.rooms;
    expect(room).toBeDefined();
    if (room !== undefined) {
      expect(isInside(room, WORKSTATION.x, WORKSTATION.z, 0)).toBe(true);
      expect(WORKSTATION.x).toBeLessThan((room.minX + room.maxX) / 2);
    }
    expect(grid.clearance(WORKSTATION.x, WORKSTATION.z)).toBeLessThan(PIX_RADIUS);
  });

  it('Pix i Mól mają dokąd podejść do każdego przedmiotu', () => {
    const spots = [PIX_FIT, LAMP_SPOT, MUG_SPOT, DRAWER_SPOT].map(({ approach }) => approach);
    for (const spot of spots) {
      const { x, z } = atDesk(spot);
      expect(grid.clearance(x, z)).toBeGreaterThanOrEqual(PIX_RADIUS);
      // Trasa może skończyć się o kratkę od biurka. Ostatni krok robi sama scenka.
      const end = pathfinder.find(PLACES.wakeUp, { x, z })?.points.at(-1);
      expect(end).toBeDefined();
      expect(Math.hypot((end?.x ?? 0) - x, (end?.z ?? 0) - z)).toBeLessThan(0.4);
    }
    const mol = atDesk(MOL_FIT.approach);
    expect(grid.clearance(mol.x, mol.z)).toBeGreaterThanOrEqual(MOL_GAIT.radius);
  });
});

describe('przedmioty misji', () => {
  it('Pix dochodzi do każdego z nich z miejsca startu', () => {
    for (const place of [
      PLACES.note,
      PLACES.plate,
      ...PLACES.blocks,
      ...PLACES.batteries,
    ]) {
      expect(pathfinder.find(PLACES.wakeUp, place)?.exact, JSON.stringify(place)).toBe(true);
    }
  });
});
