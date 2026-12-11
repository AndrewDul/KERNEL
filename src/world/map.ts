import { MAP_N } from '../config';
import { rng } from '../art/canvas';

export type BlockKind = 'wall' | 'heap' | 'tall' | 'cliff' | 'prop';

export interface Tile {
  block: BlockKind | null;
  tex?: string;
  /** Cave pieces fade away when Pix is inside the cave. */
  cave?: 'front' | 'roof';
  /** Which cave the piece belongs to. */
  caveId?: string;
  /** Floor zone, tints the sand. */
  zone?: 'cables' | 'shards';
  floor: string;
}

export interface Decor {
  tex: string;
  i: number;
  j: number;
  flat?: boolean; // drawn on the ground layer
  inspect?: string; // text key when inspected
}

export interface BinMap {
  tiles: Tile[][];
  bits: { id: string; i: number; j: number }[];
  decor: Decor[];
}

export interface CaveDef {
  id: string;
  i0: number;
  i1: number;
  j0: number;
  j1: number;
  door: { i: number; j: number };
  /** 'j': carved into the north-east wall, opens towards +j. 'i': north-west wall, opens towards +i. */
  side: 'i' | 'j';
}

export interface ItemDef {
  id: string;
  kind: 'drink' | 'battery';
  i: number;
  j: number;
}

export interface PropDef {
  id: string;
  tex: string;
  i: number;
  j: number;
}

/** Important places of chapter 1. All coordinates are in tiles. */
export const POI = {
  spawn: { i: 8.6, j: 2.6 },
  caveInterior: { i0: 6, i1: 13, j0: 1, j1: 3 },
  caveDoor: { i: 9, j: 4 },
  caves: [
    { id: 'mol', i0: 6, i1: 13, j0: 1, j1: 3, door: { i: 9, j: 4 }, side: 'j' },
    { id: 'server', i0: 1, i1: 3, j0: 28, j1: 33, door: { i: 4, j: 30 }, side: 'i' },
  ] as CaveDef[],
  mol: { i: 10.5, j: 2.4 },
  /** Mól slowly walks between these spots in his home. */
  molWalk: [
    { i: 7.2, j: 2.6 },
    { i: 8.6, j: 2.05 },
    { i: 10.4, j: 1.8 },
    { i: 11.9, j: 2.6 },
    { i: 9.6, j: 3.2 },
  ],
  bed: { i: 6, j: 1 },
  desk: { i: 8, j: 1 },
  panel: { i: 13, j: 1 },
  /** Old Server Room: racks along the back wall. */
  racks: [
    { i: 1, j: 28 },
    { i: 1, j: 29 },
    { i: 1, j: 31 },
    { i: 1, j: 32 },
    { i: 1, j: 33 },
  ],
  items: [
    { id: 'drink1', kind: 'drink', i: 2.6, j: 30.4 },
    { id: 'drink2', kind: 'drink', i: 3.3, j: 32.6 },
    { id: 'battery1', kind: 'battery', i: 2.4, j: 33.4 },
  ] as ItemDef[],
  note: { i: 57.5, j: 15.5 },
  brokenBot: { i: 57, j: 18 },
  warden: { i: 17, j: 56 },
  plate: { i: 17.5, j: 54.3 },
  blocks: [
    { id: 'blk1', i: 22.5, j: 52.5 },
    { id: 'blk2', i: 12.5, j: 50.5 },
    { id: 'blk3', i: 21.5, j: 56.5 },
  ],
  container: { i: 48, j: 50 },
  lock: { i: 49, j: 51.6 },
  /** Mól's corner. The Scanners never fly in here and stop chasing at its border. */
  safeZone: { i0: 0, j0: 0, i1: 18, j1: 14 },
  /** Patrol loops of the two Scanners. Together they cover the whole Bin except Mól's corner. */
  scannerPaths: [
    [
      { i: 22.5, j: 17.5 },
      { i: 36.5, j: 9.5 },
      { i: 50.5, j: 10.5 },
      { i: 52.5, j: 24.5 },
      { i: 44.5, j: 32.5 },
      { i: 30.5, j: 28.5 },
    ],
    [
      { i: 8.5, j: 22.5 },
      { i: 10.5, j: 40.5 },
      { i: 22.5, j: 46.5 },
      { i: 36.5, j: 56.5 },
      { i: 52.5, j: 44.5 },
      { i: 42.5, j: 38.5 },
      { i: 26.5, j: 34.5 },
      { i: 14.5, j: 28.5 },
    ],
  ],
  fieldCovers: [
    { i: 30, j: 28 }, { i: 34, j: 31 }, { i: 29, j: 32 }, { i: 35, j: 27 }, { i: 32, j: 35 }, { i: 31, j: 24 },
    { i: 26, j: 14 }, { i: 40, j: 12 }, { i: 47, j: 16 }, { i: 50, j: 28 }, { i: 41, j: 35 },
    { i: 12, j: 34 }, { i: 15, j: 44 }, { i: 30, j: 50 }, { i: 44, j: 46 }, { i: 38, j: 42 }, { i: 20, j: 31 },
  ],
  /** Extra objects Pix can poke at. Text keys: world.<id>, world.<id>2 for the second time. */
  props: [
    { id: 'printer', tex: 'printer', i: 21, j: 8 },
    { id: 'vending', tex: 'vending', i: 30, j: 17 },
    { id: 'speaker', tex: 'speaker', i: 40, j: 22 },
    { id: 'hourglass', tex: 'hourglass', i: 11, j: 30 },
    { id: 'recycle', tex: 'recycle', i: 34, j: 45 },
    { id: 'cat', tex: 'cat', i: 45, j: 19 },
    { id: 'calc', tex: 'calc', i: 41, j: 47 },
    { id: 'folder', tex: 'folder', i: 26, j: 41 },
    { id: 'shield', tex: 'shield', i: 53, j: 34 },
  ] as PropDef[],
  checkpoints: [
    { i: 9.5, j: 5.6, r: 2.5 },
    { i: 28.0, j: 27.0, r: 3 },
    { i: 49.0, j: 53.0, r: 2.5 },
    { i: 17.5, j: 48.5, r: 3 },
    { i: 55.0, j: 15.0, r: 3 },
  ],
};

export function inSafeZone(i: number, j: number): boolean {
  const z = POI.safeZone;
  return i >= z.i0 && i < z.i1 && j >= z.j0 && j < z.j1;
}

/** Id of the cave Pix is in (interior or doorway), or null outside. */
export function caveAt(i: number, j: number): string | null {
  for (const c of POI.caves) {
    const inside = i >= c.i0 && i < c.i1 + 1 && j >= c.j0 && j < c.j1 + 1;
    const door = Math.floor(i) === c.door.i && Math.floor(j) === c.door.j;
    if (inside || door) return c.id;
  }
  return null;
}

export function inCave(i: number, j: number): boolean {
  return caveAt(i, j) !== null;
}

function inRect(i: number, j: number, i0: number, j0: number, i1: number, j1: number): boolean {
  return i >= i0 && i <= i1 && j >= j0 && j <= j1;
}

export function buildMap(): BinMap {
  const N = MAP_N;
  const r = rng(2026);
  const tiles: Tile[][] = [];
  for (let i = 0; i < N; i++) {
    tiles.push([]);
    for (let j = 0; j < N; j++) tiles[i].push({ block: null, floor: `floor_${Math.floor(r() * 4)}` });
  }
  const set = (i: number, j: number, t: Partial<Tile>): void => {
    if (i < 0 || j < 0 || i >= N || j >= N) return;
    Object.assign(tiles[i][j], t);
  };

  // Thick Bin walls along the two back edges.
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (i < 5 || j < 5) set(i, j, { block: 'wall', tex: `wall_${Math.floor(r() * 3)}` });
      if (i === N - 1 || j === N - 1) set(i, j, { block: 'cliff', tex: 'cliff' });
    }
  }

  // Caves carved into the walls: Mól's home and the Old Server Room.
  for (const c of POI.caves) {
    const floor = c.id === 'mol' ? 'floor_cave' : 'floor_server';
    for (let i = c.i0; i <= c.i1; i++) {
      for (let j = c.j0; j <= c.j1; j++) set(i, j, { block: null, tex: undefined, floor, cave: 'roof', caveId: c.id });
    }
    // Wall pieces in front of / beside the cave hide its inside, so they fade away too.
    const front = { cave: 'front' as const, caveId: c.id, floor };
    if (c.side === 'j') {
      for (let i = c.i0; i <= c.i1 + 4; i++) set(i, c.j1 + 1, front);
      for (let i = c.i1 + 1; i <= c.i1 + 4; i++) for (let j = c.j0; j <= c.j1; j++) set(i, j, front);
    } else {
      for (let j = c.j0; j <= c.j1 + 4; j++) set(c.i1 + 1, j, front);
      for (let j = c.j1 + 1; j <= c.j1 + 4; j++) for (let i = c.i0; i <= c.i1; i++) set(i, j, front);
    }
    // The doorway is walkable; its wall piece with an arch is only visual.
    set(c.door.i, c.door.j, { block: null, tex: c.side === 'j' ? 'wall_door' : 'wall_door_r', ...front });
  }
  for (const rk of POI.racks) set(rk.i, rk.j, { block: 'prop' });
  // Furniture.
  set(POI.bed.i, POI.bed.j, { block: 'prop' });
  set(POI.bed.i + 1, POI.bed.j, { block: 'prop' });
  set(POI.desk.i, POI.desk.j, { block: 'prop' });
  set(POI.panel.i, POI.panel.j, { block: 'prop' });

  // Reserved open areas (no random heaps).
  const reserved = (i: number, j: number): boolean =>
    inRect(i, j, 5, 4, 17, 8) || // in front of Mól's cave
    inRect(i, j, 5, 27, 9, 35) || // in front of the Old Server Room
    inRect(i, j, 27, 25, 37, 35) || // open sand in the middle
    inRect(i, j, 45, 48, 53, 55) || // container area
    inRect(i, j, 12, 50, 25, 58) || // Forgotten Corner
    inRect(i, j, 54, 12, 58, 21); // Edge viewpoint

  for (let i = 5; i < N - 1; i++) {
    for (let j = 5; j < N - 1; j++) {
      if (reserved(i, j)) continue;
      const dunes = inRect(i, j, 6, 6, 28, 28);
      const p = dunes ? 0.1 : i > 52 || j > 52 ? 0.025 : 0.045;
      if (r() < p) set(i, j, { block: 'heap', tex: `heap_${Math.floor(r() * 6)}` });
    }
  }

  // Cover for sneaking in the Scanner Field.
  for (const p of POI.fieldCovers) set(p.i, p.j, { block: 'tall', tex: `tall_${(p.i + p.j) % 3}` });

  // A ring of junk around the Forgotten Corner, open to the north-east.
  for (let a = 0; a < Math.PI * 2; a += 0.22) {
    const ci = 18 + Math.cos(a) * 6.5, cj = 54.5 + Math.sin(a) * 4.2;
    const ang = (a + Math.PI * 2) % (Math.PI * 2);
    if (ang > Math.PI * 1.25 && ang < Math.PI * 1.75) continue; // opening
    const ti = Math.floor(ci), tj = Math.floor(cj);
    if (tj >= N - 1 || ti < 5) continue;
    set(ti, tj, { block: r() < 0.3 ? 'tall' : 'heap', tex: r() < 0.3 ? `tall_${Math.floor(r() * 3)}` : `heap_${Math.floor(r() * 6)}` });
  }
  // Fix tall/heap tex mismatch from the random calls above.
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const t = tiles[i][j];
    if (t.block === 'tall' && !t.tex?.startsWith('tall')) t.tex = 'tall_0';
    if (t.block === 'heap' && !t.tex?.startsWith('heap')) t.tex = 'heap_0';
  }

  // Warden, container and edge props.
  set(POI.warden.i, POI.warden.j, { block: 'prop' });
  set(POI.container.i, POI.container.j, { block: 'prop' });
  set(POI.container.i + 1, POI.container.j, { block: 'prop' });
  set(POI.brokenBot.i, POI.brokenBot.j, { block: 'prop' });

  // Carve guaranteed paths between the important places.
  const carve = (a: { i: number; j: number }, b: { i: number; j: number }): void => {
    const steps = Math.ceil(Math.hypot(b.i - a.i, b.j - a.j) * 3);
    for (let s = 0; s <= steps; s++) {
      const ci = a.i + ((b.i - a.i) * s) / steps, cj = a.j + ((b.j - a.j) * s) / steps;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const ti = Math.floor(ci + di * 0.6), tj = Math.floor(cj + dj * 0.6);
        if (ti < 5 || tj < 5 || ti >= N - 1 || tj >= N - 1) continue;
        const t = tiles[ti][tj];
        if (t.block === 'heap' || t.block === 'tall') {
          if (POI.fieldCovers.some((p) => p.i === ti && p.j === tj)) continue;
          t.block = null;
          t.tex = undefined;
        }
      }
    }
  };
  const hub = { i: 18, j: 13 };
  carve({ i: 9.5, j: 5.5 }, hub);
  carve(hub, { i: 56, j: 15.5 });
  carve(hub, { i: 18, j: 36 });
  carve({ i: 18, j: 36 }, { i: 18, j: 50.5 });
  carve(hub, { i: 28, j: 27 });
  carve({ i: 28, j: 27 }, { i: 49, j: 52.5 });
  carve({ i: 18, j: 36 }, { i: 28, j: 27 });
  // Interactive props stand on their own tile.
  for (const p of POI.props) set(p.i, p.j, { block: 'prop', tex: undefined });
  for (const b of POI.blocks) set(Math.floor(b.i), Math.floor(b.j), { block: null, tex: undefined });

  // Bits scattered over walkable sand.
  const bits: BinMap['bits'] = [];
  let tries = 0;
  while (bits.length < 72 && tries < 8000) {
    tries++;
    const i = 5 + Math.floor(r() * (N - 7)), j = 5 + Math.floor(r() * (N - 7));
    if (tiles[i][j].block) continue;
    if (bits.some((b) => Math.abs(b.i - i - 0.5) + Math.abs(b.j - j - 0.5) < 3)) continue;
    bits.push({ id: `b${bits.length}`, i: i + 0.5, j: j + 0.5 });
  }
  bits.push({ id: 'bc1', i: 7.5, j: 3.4 }, { id: 'bc2', i: 12.4, j: 3.5 });
  bits.push({ id: 'bs1', i: 2.5, j: 28.6 }, { id: 'bs2', i: 3.4, j: 29.5 }, { id: 'bs3', i: 2.6, j: 31.7 }, { id: 'bs4', i: 3.5, j: 31.2 }, { id: 'bs5', i: 3.4, j: 33.5 });

  // Decorations.
  const decor: Decor[] = [];
  for (let k = 0; k < 140; k++) {
    decor.push({ tex: `dust_${k % 3}`, i: 5 + r() * (N - 6), j: 5 + r() * (N - 6), flat: true });
  }
  let placed = 0;
  while (placed < 22) {
    const i = 6 + Math.floor(r() * (N - 8)), j = 6 + Math.floor(r() * (N - 8));
    if (tiles[i][j].block || reserved(i, j)) continue;
    const isMonitor = placed % 2 === 0;
    decor.push({ tex: isMonitor ? 'monitor' : 'cable', i: i + 0.5, j: j + 0.5, flat: !isMonitor, inspect: isMonitor ? 'world.monitor' : undefined });
    placed++;
  }
  decor.push({ tex: 'shelf', i: 10.3, j: 1.0, flat: false });

  // Zones with their own look: a field of cables and a field of broken screens.
  for (let i = 5; i < N - 1; i++) for (let j = 5; j < N - 1; j++) {
    if (inRect(i, j, 30, 5, 46, 16)) tiles[i][j].zone = 'cables';
    if (inRect(i, j, 26, 44, 40, 56)) tiles[i][j].zone = 'shards';
  }
  const freeSpot = (i0: number, j0: number, i1: number, j1: number): { i: number; j: number } | null => {
    for (let n = 0; n < 40; n++) {
      const i = i0 + Math.floor(r() * (i1 - i0)), j = j0 + Math.floor(r() * (j1 - j0));
      if (!tiles[i][j].block) return { i: i + 0.5, j: j + 0.5 };
    }
    return null;
  };
  for (let k = 0; k < 18; k++) {
    const p = freeSpot(30, 5, 46, 16);
    if (p) decor.push({ tex: k % 3 === 0 ? 'puddle' : 'cable', i: p.i, j: p.j, flat: true });
  }
  for (let k = 0; k < 16; k++) {
    const p = freeSpot(26, 44, 40, 56);
    if (p) decor.push({ tex: k % 4 === 0 ? 'winicon' : 'shards', i: p.i, j: p.j, flat: k % 4 !== 0 });
  }
  for (let k = 0; k < 10; k++) {
    const p = freeSpot(6, 6, N - 3, N - 3);
    if (p) decor.push({ tex: 'puddle', i: p.i, j: p.j, flat: true });
  }
  for (let k = 0; k < 6; k++) {
    const p = freeSpot(8, 8, N - 4, N - 4);
    if (p && !reserved(Math.floor(p.i), Math.floor(p.j))) decor.push({ tex: 'sign', i: p.i, j: p.j, inspect: 'world.sign' });
  }
  // Cables hanging down the Bin walls (skip the cave fronts).
  for (let i = 19; i < N - 2; i += 3 + Math.floor(r() * 4)) decor.push({ tex: `wallcable_${i % 2}`, i: i + 0.5, j: 5 });
  for (let j = 7; j < N - 2; j += 3 + Math.floor(r() * 4)) {
    if (j >= 26 && j <= 38) continue;
    decor.push({ tex: `wallcable_${j % 2}`, i: 5, j: j + 0.5 });
  }

  return { tiles, bits, decor };
}
