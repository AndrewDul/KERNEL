/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { handsBusy } from '../src/game/items/bag.js';
import { createItem } from '../src/game/items/store.js';
import { canReach, layTail } from '../src/game/animation/tail.js';
import { editGlb } from '../src/game/glb.js';
import { EscapeLink, isCrossed, isSeated, READY_AT } from '../src/game/home/escapeLink.js';
import { HOME_LAYOUT, NEST_APPROACH, nestOf } from '../src/game/home/homeLayout.js';
import { HomeRoom } from '../src/game/home/homeRoom.js';
import { createDeskStructure } from '../src/game/home/workstation.js';
import { pluggedPose, plugPins, socketPins } from '../src/game/home/panelScripts.js';
import { Reservations } from '../src/game/home/reservations.js';
import { aroundLeaf } from '../src/game/home/storageScripts.js';
import { enterCave } from '../src/game/caveVisit.js';
import { isInsideCave, isNearHome, readCaves, type Cave } from '../src/game/layout.js';
import type { BinLayout } from '../src/game/layout.js';
import { GAME_SCALE } from '../src/game/gameScale.js';
import { createWalker, PIX_RADIUS, stepWalker, type Vec2 } from '../src/game/movement.js';
import { Navigator } from '../src/game/navigator.js';
import { Stroller } from '../src/game/npc/stroller.js';
import type { NavGrid } from '../src/game/navGrid.js';
import { CAT_MOTION } from '../src/game/population.config.js';
import { Pathfinder } from '../src/game/pathfinder.js';
import { hasRoom, inventory } from '../src/game/story/quests.js';
import { newStory, parseStory } from '../src/game/story/state.js';
import type { Puppet } from '../src/game/animation/script.js';
import { MOL_GAIT } from '../src/game/npc/mol.js';
import { MOL_START, onStage, ROUNDS } from '../src/game/rebirth/molScene.js';
import { WORKPLACE } from '../src/game/rebirth/rebirth.js';
import { PLACES } from '../src/game/story/places.js';
import { distanceToBox, type BoxFootprint } from '../src/game/structures.js';
import type { ViewArea } from '../src/game/view.js';
import { createNavGrid } from '../src/game/world.js';
import { ZONES } from './zones.js';

const MODELS = new URL('../public/assets/models/', import.meta.url);
const CATS = ['CAT_01', 'CAT_02', 'CAT_03', 'CAT_04', 'CAT_05', 'CAT_06'];
/** Kadr, w którym nic nie jest widoczne. Ruch mebli i kolizje od niego nie zależą. */
const VIEW: ViewArea = { x: 0, y: 0, z: 0, halfWidth: 1, halfHeight: 1 };

let room: HomeRoom;
let grid: NavGrid;
let size: number;
let caves: Cave[];

const run = (seconds: number): void => {
  for (let time = 0; time < seconds; time += 1 / 60) {
    room.update(1 / 60, VIEW, 900);
  }
};

beforeAll(async () => {
  const scene = new Scene(new NullEngine());
  scene.useRightHandedSystem = true;
  const load = async (bytes: Uint8Array) =>
    LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb' });
  // Bez tekstur, których środowisko testów nie potrafi zdekodować.
  const loadPlain = async (name: string) => {
    const file = await readFile(new URL(name, MODELS));
    const plain = editGlb(new Uint8Array(file).buffer, (document) => {
      for (const material of document.materials ?? []) {
        delete material.pbrMetallicRoughness?.baseColorTexture;
        delete material.pbrMetallicRoughness?.metallicRoughnessTexture;
        delete material.normalTexture;
        delete material.occlusionTexture;
        delete material.emissiveTexture;
      }
    });
    return load(plain);
  };
  const files = ['home/Mol_Home_Lite.glb', 'home/Plants_Lite.glb'];
  room = new HomeRoom(await Promise.all(files.map(loadPlain)), scene, () => {
    throw new Error('Test niczego nie rysuje.');
  });
  const layout = JSON.parse(
    await readFile(new URL('The_Bin_layout.json', MODELS), 'utf8'),
  ) as BinLayout;
  [size] = layout.grid.size_uv;
  caves = readCaves(layout);
  const collision = await readFile(new URL('The_Bin_Collision.glb', MODELS));
  grid = createNavGrid(await load(new Uint8Array(collision)), size, ZONES);
  grid.addStructure(createDeskStructure());
  room.addTo(grid);
}, 60_000);

beforeEach(() => {
  room.actors = [];
});

it('Patch ma dość wolnej podłogi, żeby złożyć Pixa z części', () => {
  const pix = { walker: { ...WORKPLACE, y: 0, velocityX: 0, velocityZ: 0 } } as Puppet;
  expect(grid.clearance(WORKPLACE.x, WORKPLACE.z)).toBeGreaterThan(1);
  for (const point of [MOL_START, ...ROUNDS.flatMap(({ path, near }) => [...path, near])]) {
    const { x, z } = onStage(pix, point);
    expect(grid.clearance(x, z), JSON.stringify(point)).toBeGreaterThan(MOL_GAIT.radius);
  }
});

describe('meble w domu Patcha', () => {
  it('każda rzecz z planu ma model, a każdy kot swoje legowisko', () => {
    for (const { id } of HOME_LAYOUT) {
      expect(room.get(id).id).toBe(id);
    }
    expect(new Set(CATS.map(nestOf)).size).toBe(6);
  });

  it('Pix dochodzi z wejścia do każdego mebla, a koty do każdego legowiska', () => {
    const pathfinder = new Pathfinder(grid, size);
    const distance = (spot: Vec2): number => {
      const end = pathfinder.find(PLACES.wakeUp, spot)?.points.at(-1);
      return end === undefined ? Infinity : Math.hypot(end.x - spot.x, end.z - spot.z);
    };
    for (const [id, x, z] of [
      ['bench', 0.5, 1.75],
      ['sideboard', 0, 1.25],
      ['panel', 0, 1.7],
      ['bookcase', 0, 1.2],
      ['wardrobe', 0, 1.3],
      ['bed', -1.9, 0.5],
      ['nightstand', 0, 1.15],
      ...CATS.map((cat) => [nestOf(cat), 0, NEST_APPROACH] as const),
    ] as const) {
      expect(distance(room.get(id).at(x, 0, z)), id).toBeLessThan(0.5);
    }
  });

  it('rośliny nie wchodzą w meble, a otwierane drzwi i szuflady w rośliny', () => {
    const plants = [...room.pieces].filter(({ id }) => id.startsWith('plant'));
    const movers = [...room.pieces].filter(({ id }) => !id.startsWith('plant'));
    expect(plants).toHaveLength(7);
    const solids = (): BoxFootprint[] => movers.flatMap(({ structure }) => [...structure.solids]);
    const check = (when: string): void => {
      for (const plant of plants) {
        const { x, z } = plant.node.getAbsolutePosition();
        const gap = Math.min(...solids().map((box) => distanceToBox(box, x, z)));
        // Najszersza donica ma 32 cm promienia.
        expect(gap, `${plant.id} ${when}`).toBeGreaterThan(
          plant.model === 'SnakePlant' ? 0.21 : 0.3,
        );
      }
    };
    check('na początku');
    for (const [id, open, close] of [
      ...['DoorL', 'DoorR'].flatMap((part) =>
        ['wardrobe', 'sideboard'].map((id) => [id, `${part}_Open`, `${part}_Close`] as const),
      ),
      ['panel', 'DoorOpen', 'DoorClose'],
      ...[1, 2, 3, 4, 5, 6].map((n) => {
        const drawer = `Drawer${String(n)}`;
        return ['bench', `${drawer}_Open`, `${drawer}_Close`] as const;
      }),
      ['nightstand', 'Drawer3_Open', 'Drawer3_Close'],
    ] as const) {
      const piece = room.get(id);
      piece.run(open);
      for (let step = 0; step < 8; step++) {
        run(0.25);
        check(`${id} ${open}`);
      }
      piece.run(close);
      run(2);
    }
  });

  it('przed każdym legowiskiem kot ma dość miejsca, żeby dojść do niego sam', () => {
    for (const cat of CATS) {
      const { x, z } = room.get(nestOf(cat)).at(0, 0, NEST_APPROACH);
      expect(grid.clearance(x, z), cat).toBeGreaterThanOrEqual(CAT_MOTION.clearance);
    }
  });

  it('sześć kotów z korytarza dochodzi do legowisk, choć stoją w szeregu', () => {
    const home = caves.find(({ id }) => id === 'C01') as Cave;
    const paths = new Pathfinder(grid, size, CAT_MOTION.bodyGap);
    const gait = {
      speed: CAT_MOTION.runSpeed,
      radius: 0.4,
      acceleration: 3,
      turnRate: 6,
      maxTurn: 4,
    };
    const cats = CATS.map((id, index) => {
      const start = { x: -42.1, z: -47.8 + index, yaw: Math.PI };
      const isHome = (x: number, z: number): boolean => isNearHome(home, x, z);
      const stroller = new Stroller(grid, paths, start, gait, isHome);
      return { id, stroller, goal: room.get(nestOf(id)).at(0, 0, NEST_APPROACH) };
    });
    const left = ({ stroller, goal }: (typeof cats)[number]): number =>
      Math.hypot(stroller.walker.x - goal.x, stroller.walker.z - goal.z);
    for (let step = 0; step < 30 * 90; step++) {
      for (const cat of cats) {
        paths.setMoving(
          cats
            .filter((other) => other !== cat)
            .map(({ stroller: { walker } }) => ({ x: walker.x, z: walker.z, radius: 0.32 })),
        );
        if (!cat.stroller.isMoving && step % 30 === 0 && left(cat) > 0.3) {
          cat.stroller.goTo(cat.goal);
        }
        cat.stroller.update(1 / 30);
      }
    }
    for (const cat of cats) {
      expect(left(cat), cat.id).toBeLessThan(0.3);
    }
  });

  it('po dywanie się chodzi', () => {
    const { x, z } = room.get('rug').node.getAbsolutePosition();
    expect(grid.clearance(x, z)).toBeGreaterThan(PIX_RADIUS);
  });

  it('drzwi stają przed postacią, ruszają po jej odejściu i zmieniają kolizje', () => {
    const wardrobe = room.get('wardrobe');
    const edge = (): Vector3 => wardrobe.point('DoorL_Hand');
    const closed = edge();
    const { x, z } = wardrobe.at(-0.95, 0, 1.15);
    room.actors = [{ x, z, radius: 0.3 }];
    const track = wardrobe.run('DoorL_Open');
    run(4);
    expect(track.isDone).toBe(false);
    expect(track.isBlocked).toBe(true);
    const stopped = edge();
    expect(Vector3.Distance(stopped, closed)).toBeGreaterThan(0.1);
    expect(Math.hypot(stopped.x - x, stopped.z - z)).toBeGreaterThan(0.25);
    const before = grid.clearance(edge().x, edge().z);
    room.actors = [];
    run(4);
    expect(track.isDone).toBe(true);
    expect(Vector3.Distance(edge(), stopped)).toBeGreaterThan(0.1);
    expect(before).toBeLessThan(0.2);
    wardrobe.run('DoorL_Close');
    run(4);
    expect(Vector3.Distance(edge(), closed)).toBeLessThan(0.001);
  });

  it('szuflady otwierają się niezależnie, a ich zawartość jedzie z nimi', () => {
    const bench = room.get('bench');
    const item = room.get('spare driver');
    const start = item.node.getAbsolutePosition().clone();
    const other = bench.point('Hand_1');
    bench.run('Drawer3_Open');
    run(3);
    expect(Vector3.Distance(item.node.getAbsolutePosition().clone(), start)).toBeGreaterThan(0.3);
    expect(Vector3.Distance(bench.point('Hand_1'), other)).toBeLessThan(1e-4);
    bench.run('Drawer3_Close');
    run(3);
    expect(Vector3.Distance(item.node.getAbsolutePosition().clone(), start)).toBeLessThan(0.001);
  });

  it('odłożony przedmiot wraca dokładnie na miejsce', () => {
    const book = room.get('read');
    const { position } = book.homePose();
    book.hold(new Vector3(-40, 1, -55), Quaternion.Identity());
    expect(Vector3.Distance(book.node.getAbsolutePosition(), position)).toBeGreaterThan(1);
    book.putBack();
    expect(Vector3.Distance(book.node.getAbsolutePosition(), position)).toBeLessThan(1e-4);
  });
});

describe('szafa połączeniowa', () => {
  const plugged = (crossed: boolean, shift = 0) => {
    const pose = pluggedPose(room.get('panel'), GAME_SCALE.pix, crossed);
    pose.position.x += shift;
    return plugPins(pose, GAME_SCALE.pix);
  };

  it('uznaje tylko oba bolce we właściwych gniazdach, do 2 mm', () => {
    const socket = socketPins(room.get('panel'));
    expect(isSeated(plugged(false), socket)).toBe(true);
    expect(isSeated(plugged(false, 0.0014), socket)).toBe(true);
    expect(isSeated(plugged(false, 0.003), socket)).toBe(false);
    expect(isSeated(plugged(true), socket)).toBe(false);
    expect(isCrossed(plugged(true), socket)).toBe(true);
  });

  it('zgłasza gotowość raz na podłączenie i tylko przy obu kontaktach', () => {
    const onReady = vi.fn();
    const link = new EscapeLink(() => undefined, onReady);
    const hold = (seconds: number, pins: boolean, lever: boolean): void => {
      for (let time = 0; time < seconds; time += 0.02) {
        link.update(0.02, pins, lever);
      }
    };
    // Sam klip albo jedna strona nie wystarczą.
    hold(READY_AT * 3, true, false);
    hold(READY_AT * 3, false, true);
    // Zerwany styk zeruje rozruch.
    hold(READY_AT * 0.8, true, true);
    hold(0.1, false, true);
    hold(READY_AT * 0.8, true, true);
    expect(onReady).not.toHaveBeenCalled();
    hold(READY_AT * 4, true, true);
    expect(link.state).toBe('ready');
    expect(onReady).toHaveBeenCalledTimes(1);
    // Ponowne chwycenie dźwigni w tym samym podłączeniu nie zgłasza jej drugi raz.
    hold(0.1, true, false);
    hold(READY_AT * 2, true, true);
    expect(onReady).toHaveBeenCalledTimes(1);
    hold(0.1, false, false);
    hold(READY_AT * 2, true, true);
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('przewód zachowuje długość odcinków i trafia w cel', () => {
    const lengths = Array.from({ length: 16 }, () => 0.09);
    const base = new Vector3(0, 0.7, 0);
    const tip = new Vector3(0.5, 0.95, -0.6);
    const points = layTail(base, new Vector3(0, 0, 1), tip, new Vector3(0, 0, -1), lengths, 0.04);
    for (const [index, length] of lengths.entries()) {
      const from = points[index] ?? Vector3.Zero();
      const to = points[index + 1] ?? Vector3.Zero();
      expect(Vector3.Distance(from, to)).toBeCloseTo(length, 4);
    }
    expect(Vector3.Distance(points.at(-1) ?? base, tip)).toBeLessThan(0.0005);
    expect(canReach(base, new Vector3(0, 0.7, 3), lengths)).toBe(false);
  });
});

describe('drzwi i wejścia', () => {
  it('Pix omija otwarte skrzydło z odstępem, a wolną drogą idzie prosto', () => {
    const hinge = { x: 0, z: 0 };
    const tip = { x: 0, z: 1.5 };
    const from = { x: -0.7, z: 0.8 };
    const to = { x: 0.6, z: 0.7 };
    const path = [from, ...aroundLeaf(hinge, tip, from, to, 0.55), to];
    for (const [index, end] of path.slice(1).entries()) {
      const start = path[index] ?? end;
      for (let share = 0; share <= 1; share += 0.05) {
        const x = start.x + (end.x - start.x) * share;
        const z = start.z + (end.z - start.z) * share;
        const gap = Math.hypot(x, z - Math.max(0, Math.min(1.5, z)));
        expect(gap).toBeGreaterThan(0.5);
      }
    }
    expect(aroundLeaf(hinge, tip, from, { x: -0.6, z: 2 }, 0.55)).toEqual([]);
    expect(aroundLeaf(hinge, tip, { x: -1, z: 3 }, { x: 1, z: 3 }, 0.55)).toEqual([]);
  });

  it('z zewnątrz da się wskazać każde miejsce w każdej jaskini', () => {
    const navigator = new Navigator(new Pathfinder(grid, size));
    for (const cave of caves) {
      for (const { minX, maxX, minZ, maxZ } of cave.areas) {
        for (let x = minX + 0.1; x < maxX; x += 2.7) {
          for (let z = minZ + 0.1; z < maxZ; z += 2.7) {
            const place = `${cave.id} ${String(x)} ${String(z)}`;
            expect(enterCave(navigator, PLACES.wakeUp, cave, { x, z }), place).toBe(true);
            const { goal } = navigator;
            expect(isInsideCave(cave, goal?.x ?? 0, goal?.z ?? 0, 0), place).toBe(true);
          }
        }
      }
    }
  }, 30_000);

  it('postacie, które na siebie weszły, mogą się rozejść', () => {
    const { x, z } = PLACES.wakeUp;
    const other = { x: x + 0.6, z, radius: 0.8 };
    const walker = createWalker(grid, x, z, 0);
    for (let i = 0; i < 180; i++) {
      stepWalker(walker, { x: -1, z: 0 }, grid, [other], 1 / 60);
    }
    expect(Math.hypot(walker.x - other.x, walker.z - other.z)).toBeGreaterThan(1.4);
  });
});

describe('rezerwacje mebli', () => {
  it('z mebla korzysta jedna osoba, a zwolnić go może tylko ona', () => {
    const reservations = new Reservations<'pix' | 'mol'>();
    expect(reservations.claim('bed', 'mol')).toBe(true);
    expect(reservations.claim('bed', 'pix')).toBe(false);
    expect(reservations.claim('bench', 'pix')).toBe(true);
    reservations.release('bed', 'pix');
    expect(reservations.userOf('bed')).toBe('mol');
    reservations.releaseAll('mol');
    expect(reservations.claim('bed', 'pix')).toBe(true);
    expect(reservations.userOf('bench')).toBe('pix');
  });
});

describe('książka i zapis', () => {
  it('starszy zapis bez pól domu dalej działa', () => {
    const { homeLightsOff, hasBook, knowsPanel, ...old } = newStory();
    const story = parseStory(JSON.stringify(old));
    expect(story?.homeLightsOff).toEqual(homeLightsOff);
    expect(story?.hasBook).toBe(hasBook);
    expect(story?.knowsPanel).toBe(knowsPanel);
  });

  it('zabrana książka zostaje w ekwipunku po wczytaniu i ma ikonę', () => {
    const story = parseStory(JSON.stringify({ ...newStory(), hasBook: true }));
    const books = story === undefined ? [] : inventory(story).filter(({ id }) => id === 'book');
    expect(books).toHaveLength(1);
    expect(books[0]?.icon).toBe('book128.png');
  });

  it('z zajętymi rękami Pix książki nie weźmie', () => {
    expect(hasRoom(newStory())).toBe(true);
    const story = newStory();
    expect(handsBusy(story)).toBe(false);
    // Każda czynność w domu sprawdza to samo, zanim pokaże kafelek.
    createItem(story.bin.store, 'tv', { in: 'hands' });
    expect(handsBusy(story)).toBe(true);
  });
});
