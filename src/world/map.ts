import { MAP_N, WORLD_N } from '../config';
import { rng } from '../art/canvas';

/** Junk heap pictures: the four pack heaps plus the composed ones with LEDs (tools/heaps.py). */
export const HEAP_TEX = ['heap_0', 'heap_1', 'heap_2', 'heap_3', ...Array.from({ length: 12 }, (_, k) => `jheap_${k}`)];
export const TALL_TEX = ['tall_0', ...Array.from({ length: 5 }, (_, k) => `jtall_${k}`)];
const isHeapTex = (t?: string): boolean => !!t && /^j?heap_/.test(t);
const isTallTex = (t?: string): boolean => !!t && /^j?tall_/.test(t);

export type BlockKind = 'wall' | 'heap' | 'tall' | 'cliff' | 'prop' | 'void';

export interface Tile {
  block: BlockKind | null;
  tex?: string;
  /** Cave pieces fade away when Pix is inside the cave. */
  cave?: 'front' | 'roof';
  /** Which cave the piece belongs to. */
  caveId?: string;
  /** Floor zone, tints the sand. */
  zone?: 'cables' | 'shards';
  /** Part of the Old Office building (minimap colour). */
  building?: boolean;
  /** Office floor outside the playable room (only scenery). */
  outside?: boolean;
  floor: string;
}

export interface Decor {
  tex: string;
  i: number;
  j: number;
  flat?: boolean; // drawn on the ground layer
  inspect?: string; // text key when inspected
  /** Long furniture along i: its tiles, so it can be drawn in slices that sort with Pix. */
  foot?: { i: number; j: number; w: number };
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
  kind: 'drink' | 'battery' | 'mug' | 'cursor';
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
  spawn: { i: 10.6, j: 4.6 },
  caveInterior: { i0: 5, i1: 20, j0: 1, j1: 9 },
  caveDoor: { i: 11, j: 10 },
  /** Mól's home pushes out of the north-east wall as a big block of wall mass. */
  caveBump: { i0: 5, i1: 24, j0: 5, j1: 10 },
  caves: [
    { id: 'mol', i0: 5, i1: 20, j0: 1, j1: 9, door: { i: 11, j: 10 }, side: 'j' },
    { id: 'server', i0: 1, i1: 8, j0: 26, j1: 35, door: { i: 9, j: 30 }, side: 'i' },
    { id: 'secret', i0: 1, i1: 8, j0: 49, j1: 56, door: { i: 9, j: 52 }, side: 'i' },
  ] as CaveDef[],
  /** Chest in the Old Server Room, opened with the code from the secret cave. */
  chest: { i: 1, j: 30 },
  codeNote: { i: 2.6, j: 50.8 },
  /** The Old Office building in the south-west and its three floors (rooms beyond the Bin). */
  building: { i0: 7, i1: 13, j0: 62, j1: 68, door: { i: 13, j: 65 } },
  outsideDoor: { i: 14.7, j: 65.5 },
  rooms: [
    { i0: 124, j0: 6 },
    { i0: 124, j0: 60 },
    { i0: 124, j0: 114 },
  ],
  /** Lost cats of Mól. One of them sleeps on the top floor of the Old Office. */
  cats: [
    { id: 'cat1', i: 45.5, j: 19.5 },
    { id: 'cat2', i: 30.5, j: 63.5 },
    { id: 'cat3', i: 127.4, j: 122.6 },
    { id: 'cat4', i: 63.5, j: 42.5 },
    { id: 'cat5', i: 36.5, j: 30.5 },
  ],
  /** Where the rescued cats sit in Mól's home. */
  catHome: [
    { i: 7.2, j: 4.6 },
    { i: 13.5, j: 3.6 },
    { i: 16.4, j: 5.4 },
    { i: 8.2, j: 7.4 },
    { i: 14.6, j: 7.4 },
  ],
  mol: { i: 11.5, j: 3.0 },
  /** Mól slowly walks between these spots in his home. */
  molWalk: [
    { i: 8.5, j: 3.6 },
    { i: 10.5, j: 3.4 },
    { i: 13.5, j: 3.6 },
    { i: 17.5, j: 4.6 },
    { i: 15.5, j: 6.6 },
    { i: 9.5, j: 6.6 },
    { i: 12.5, j: 5.2 },
  ],
  bed: { i: 6, j: 1 },
  desk: { i: 10, j: 1 },
  panel: { i: 17, j: 1 },
  /** More furniture in Mól's home (blocking). */
  homeProps: [
    // One free tile between pieces along the walls, so no piece stands in front of another.
    { tex: 'circuit_crate', i: 5, j: 3 },
    { tex: 'rack_0', i: 5, j: 6 },
    { tex: 'rack_1', i: 5, j: 7 },
    { tex: 'cat_module_nest', i: 15, j: 1 },
  ],
  /** Old Server Room: racks along the back wall. */
  racks: [
    { i: 1, j: 26 },
    { i: 1, j: 27 },
    { i: 1, j: 33 },
    { i: 1, j: 34 },
    { i: 1, j: 35 },
  ],
  items: [
    { id: 'drink1', kind: 'drink', i: 2.6, j: 28.4 },
    { id: 'drink2', kind: 'drink', i: 3.3, j: 32.2 },
    { id: 'battery1', kind: 'battery', i: 2.6, j: 34.5 },
    { id: 'battery2', kind: 'battery', i: 2.4, j: 53.6 },
    { id: 'mug', kind: 'mug', i: 129.5, j: 65.5 },
    { id: 'cursor', kind: 'cursor', i: 130.5, j: 117.5 },
  ] as ItemDef[],
  note: { i: 69.5, j: 15.5 },
  brokenBot: { i: 69, j: 18 },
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
  safeZone: { i0: 0, j0: 0, i1: 25, j1: 16 },
  /** Patrol loops of the four Scanners. Together they cover the whole Bin except Mól's corner. */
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
    [
      { i: 26.5, j: 62.5 },
      { i: 40.5, j: 67.5 },
      { i: 54.5, j: 66.5 },
      { i: 48.5, j: 60.5 },
      { i: 34.5, j: 59.5 },
      { i: 22.5, j: 67.5 },
    ],
    [
      { i: 62.5, j: 22.5 },
      { i: 67.5, j: 34.5 },
      { i: 66.5, j: 50.5 },
      { i: 62.5, j: 64.5 },
      { i: 58.5, j: 52.5 },
      { i: 60.5, j: 36.5 },
    ],
  ],
  fieldCovers: [
    { i: 30, j: 28 }, { i: 34, j: 31 }, { i: 29, j: 32 }, { i: 35, j: 27 }, { i: 32, j: 35 }, { i: 31, j: 24 },
    { i: 26, j: 14 }, { i: 40, j: 12 }, { i: 47, j: 16 }, { i: 50, j: 28 }, { i: 41, j: 35 },
    { i: 12, j: 34 }, { i: 15, j: 44 }, { i: 30, j: 50 }, { i: 44, j: 46 }, { i: 38, j: 42 }, { i: 20, j: 31 },
  ],
  /** Extra objects Pix can poke at. Text keys: world.<id>, world.<id>2 for the second time. */
  props: [
    { id: 'printer', tex: 'printer', i: 21, j: 12 },
    { id: 'vending', tex: 'vending', i: 30, j: 17 },
    { id: 'speaker', tex: 'speaker', i: 40, j: 22 },
    { id: 'hourglass', tex: 'hourglass', i: 15, j: 34 },
    { id: 'recycle', tex: 'recycle', i: 34, j: 45 },
    { id: 'calc', tex: 'calc', i: 41, j: 47 },
    { id: 'folder', tex: 'folder', i: 26, j: 41 },
    { id: 'shield', tex: 'shield', i: 53, j: 34 },
  ] as PropDef[],
  checkpoints: [
    { i: 11.5, j: 10.6, r: 2.5 },
    { i: 28.0, j: 27.0, r: 3 },
    { i: 49.0, j: 53.0, r: 2.5 },
    { i: 17.5, j: 48.5, r: 3 },
    { i: 67.0, j: 15.0, r: 3 },
    { i: 16.0, j: 65.5, r: 2.5 },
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

/** Pix is inside the Old Office (its rooms are beyond the Bin). */
export function inRoom(i: number, _j?: number): boolean {
  return i >= MAP_N;
}

/** Which floor of the Old Office (0, 1, 2), or -1 outside. */
export function roomAt(i: number, j: number): number {
  if (i < MAP_N) return -1;
  return POI.rooms.findIndex((r) => j >= r.j0 - 2 && j < r.j0 + ROOM_SIZE + ROOM_MARGIN + 2);
}

/** Position on the Bin map: inside the Old Office counts as its door. */
export function binPos(i: number, j: number): { i: number; j: number } {
  return inRoom(i) ? { i: POI.outsideDoor.i, j: POI.outsideDoor.j } : { i, j };
}

export const ROOM_SIZE = 20;
/** Office floor visible around each room (behind low partitions), so the screen is always full. */
export const ROOM_MARGIN = 12;

function inRect(i: number, j: number, i0: number, j0: number, i1: number, j1: number): boolean {
  return i >= i0 && i <= i1 && j >= j0 && j <= j1;
}


export function buildMap(secretOpen = false): BinMap {
  const N = MAP_N;
  const WN = WORLD_N;
  const r = rng(2026);
  const tiles: Tile[][] = [];
  for (let i = 0; i < WN; i++) {
    tiles.push([]);
    for (let j = 0; j < WN; j++) {
      const out = i >= N || j >= N;
      tiles[i].push(out ? { block: 'void', floor: '' } : { block: null, floor: `floor_${Math.floor(r() * 4)}` });
    }
  }
  const set = (i: number, j: number, t: Partial<Tile>): void => {
    if (i < 0 || j < 0 || i >= WN || j >= WN) return;
    Object.assign(tiles[i][j], t);
  };

  // Thick Bin walls along the two back edges.
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (i < 5 || j < 5) set(i, j, { block: 'wall', tex: `wall_${Math.floor(r() * 3)}` });
      else if (i === N - 1 || j === N - 1) set(i, j, { block: 'cliff', tex: 'cliff' });
    }
  }
  // The two wall bands run on past the edge of the Bin, so the corners never show the void.
  for (let a = N; a < N + 32; a++) {
    for (let b = 0; b < 5; b++) {
      set(a, b, { block: 'wall', tex: 'wall_0' });
      set(b, a, { block: 'wall', tex: 'wall_0' });
    }
  }
  // Mól's home is deep: a block of wall mass pushes out into the Bin and the cave is carved into it.
  const cb = POI.caveBump;
  for (let i = cb.i0; i <= cb.i1; i++) for (let j = cb.j0; j <= cb.j1; j++) set(i, j, { block: 'wall', tex: `wall_${(i + j) % 3}` });

  // Caves carved into the walls: Mól's home and the Old Server Room.
  for (const c of POI.caves) {
    if (c.side === 'i') {
      for (let i = c.i0; i <= c.i1 + 1; i++) for (let j = c.j0 - 1; j <= c.j1 + 4; j++) set(i,j,{block:'wall', tex:'wall_0'});
    }
    const floor = c.id === 'server' ? 'floor_server' : 'floor_cave';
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
    // The secret cave stays hidden behind a cracked wall until Pix knows where to push.
    if (c.id === 'secret' && !secretOpen) set(c.door.i, c.door.j, { block: 'wall', tex: 'wall_crack' });
  }
  set(POI.chest.i, POI.chest.j, { block: 'prop' });

  // The Old Office: a solid block of a building with a door on its east face.
  const bd = POI.building;
  for (let i = bd.i0; i <= bd.i1; i++) {
    for (let j = bd.j0; j <= bd.j1; j++) set(i, j, { block: 'wall', tex: `bwall_${(i * 3 + j) % 3}`, building: true });
  }
  set(bd.door.i, bd.door.j, { block: 'wall', tex: 'bwall_door', building: true });
  for (const rk of POI.racks) set(rk.i, rk.j, { block: 'prop' });
  // Furniture.
  set(POI.bed.i, POI.bed.j, { block: 'prop' });
  set(POI.bed.i + 1, POI.bed.j, { block: 'prop' });
  set(POI.desk.i, POI.desk.j, { block: 'prop' });
  set(POI.panel.i, POI.panel.j, { block: 'prop' });
  for (const hp of POI.homeProps) set(hp.i, hp.j, { block: 'prop' });

  // Reserved open areas (no random heaps).
  const reserved = (i: number, j: number): boolean =>
    POI.caves.some(c => inRect(i,j,c.i0-1,c.j0-1,c.i1+4,c.j1+4)) ||
    inRect(i, j, 5, 1, 25, 14) || // Mól's home and the sand in front of it
    inRect(i, j, 5, 27, 9, 35) || // in front of the Old Server Room
    inRect(i, j, 27, 25, 37, 35) || // open sand in the middle
    inRect(i, j, 45, 48, 53, 55) || // container area
    inRect(i, j, 12, 50, 25, 58) || // Forgotten Corner
    inRect(i, j, 66, 12, 70, 21) || // Edge viewpoint
    inRect(i, j, 5, 48, 9, 57) || // in front of the cracked wall
    inRect(i, j, 6, 60, 19, 70); // around the Old Office

  for (let i = 5; i < N - 1; i++) {
    for (let j = 5; j < N - 1; j++) {
      if (reserved(i, j)) continue;
      const dunes = inRect(i, j, 6, 6, 28, 28);
      const p = dunes ? 0.1 : i > 62 || j > 62 ? 0.035 : 0.045;
      if (r() < p) set(i, j, { block: 'heap', tex: HEAP_TEX[Math.floor(r() * HEAP_TEX.length)] });
    }
  }

  // Cover for sneaking in the Scanner Field.
  for (const p of POI.fieldCovers) set(p.i, p.j, { block: 'tall', tex: TALL_TEX[(p.i * 3 + p.j) % TALL_TEX.length] });

  // A ring of junk around the Forgotten Corner, open to the north-east.
  for (let a = 0; a < Math.PI * 2; a += 0.22) {
    const ci = 18 + Math.cos(a) * 6.5, cj = 54.5 + Math.sin(a) * 4.2;
    const ang = (a + Math.PI * 2) % (Math.PI * 2);
    if (ang > Math.PI * 1.25 && ang < Math.PI * 1.75) continue; // opening
    const ti = Math.floor(ci), tj = Math.floor(cj);
    if (tj >= N - 1 || ti < 5) continue;
    set(ti, tj, { block: r() < 0.3 ? 'tall' : 'heap', tex: '' });
  }
  // Fix tall/heap tex mismatch from the random calls above.
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const t = tiles[i][j];
    if (t.block === 'tall' && !isTallTex(t.tex)) t.tex = TALL_TEX[(i * 7 + j * 5) % TALL_TEX.length];
    if (t.block === 'heap' && !isHeapTex(t.tex)) t.tex = HEAP_TEX[(i * 7 + j * 5) % HEAP_TEX.length];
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
  carve({ i: 11.5, j: 10.5 }, hub);
  carve(hub, { i: 68, j: 15.5 });
  carve({ i: 28, j: 27 }, { i: 62, j: 40 });
  carve({ i: 49, j: 52.5 }, { i: 40, j: 64 });
  carve({ i: 18, j: 50.5 }, { i: 15.5, j: 65.5 });
  carve({ i: 18, j: 50.5 }, { i: 6, j: 52.5 });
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
  while (bits.length < 92 && tries < 9000) {
    tries++;
    const i = 5 + Math.floor(r() * (N - 7)), j = 5 + Math.floor(r() * (N - 7));
    if (tiles[i][j].block || reserved(i, j)) continue;
    if (bits.some((b) => Math.abs(b.i - i - 0.5) + Math.abs(b.j - j - 0.5) < 3)) continue;
    bits.push({ id: `b${bits.length}`, i: i + 0.5, j: j + 0.5 });
  }
  bits.push({ id: 'bc1', i: 6.5, j: 7.6 }, { id: 'bc2', i: 17.4, j: 7.4 });
  bits.push({ id: 'bh1', i: 1.6, j: 51.6 }, { id: 'bh2', i: 3.4, j: 50.6 }, { id: 'bh3', i: 3.3, j: 54.4 });
  bits.push({ id: 'bo1', i: 130.5, j: 14.5 }, { id: 'bo2', i: 132.6, j: 63.4 }, { id: 'bo3', i: 127.4, j: 118.6 });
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
  decor.push({ tex: 'shelf', i: 12.3, j: 1.0, flat: false });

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
  // Paint the neighbouring maintenance deck beyond each walkable office.
  POI.rooms.forEach((rm, f) => {
    const S = ROOM_SIZE, M = ROOM_MARGIN;
    const I0 = rm.i0, J0 = rm.j0;
    for (let i = I0 - 1; i <= I0 + S + M; i++) {
      for (let j = J0 - 1; j <= J0 + S + M; j++) {
        const back = i === I0 - 1 || j === J0 - 1;
        const inside = i < I0 + S && j < J0 + S;
        if (back) tiles[i][j] = { block: 'wall', tex: 'iwall_0', floor: '' };
        // The whole floor is walkable; GameScene closes only the strip the camera can never show Pix on.
        else tiles[i][j] = { block: null, floor: 'floor_office' };
        void inside;
      }
    }
    const block = (a: number, b: number): void => {
      tiles[I0 + a][J0 + b] = { ...tiles[I0 + a][J0 + b], block: 'prop' };
    };
    /** A one-tile prop standing on tile (a, b) of the room. */
    const put = (tex: string, a: number, b: number, inspect?: string): void => {
      block(a, b);
      decor.push({ tex, i: I0 + a + 0.5, j: J0 + b + 0.5, inspect });
    };
    // Each floor has its own landmark, terminal and clear route between doors.
    put('repair_console', 5, 2, f === 0 ? 'world.officeDesk' : f === 1 ? 'world.officeBoard' : 'oldFile');
    put('monitor', 11, 2, 'world.monitor');
    put('coffee', 16, 4, 'world.coffee');
    put(['broken_printer','tipped_server','data_archive'][f], 14, 12);
    const details = ['cable_coil','broken_controller','controller_board','broken_monitor'];
    for (const [k, [a,b]] of [[3,11],[9,5],[16,15],[7,17]].entries()) {
      decor.push({tex: details[(k + f) % details.length], i:I0+a+.5, j:J0+b+.5, flat:true});
    }
    for (const [k,[a,b]] of [[4,6],[11,11],[6,14],[15,16]].entries()) {
      bits.push({id:'office-'+f+'-'+k,i:I0+a+.5,j:J0+b+.5});
    }
    // The rest of the floor, which Pix can now reach, has its own junk to look at.
    const far = ['tipped_server', 'data_archive', 'heap_monitors', 'circuit_crate', 'board_bench'];
    for (const [k, [a, b]] of [[24, 6], [27, 15], [22, 23], [8, 24], [15, 27], [25, 26]].entries()) put(far[(k + f * 2) % far.length], a, b);
    for (const [k, [a, b]] of [[21, 11], [12, 22], [19, 19]].entries()) {
      decor.push({ tex: details[(k + f + 2) % details.length], i: I0 + a + .5, j: J0 + b + .5, flat: true });
    }
    const holeI = I0 + 9 + f, holeJ = J0 + 13 - f;
    tiles[holeI][holeJ] = {block:'prop', floor:'cave_circuit_hole'};
    tiles[I0+8][J0+4].floor = 'office_cable_channel';
    tiles[I0+15][J0+8].floor = 'office_cpu_panel';
  });

  return { tiles, bits, decor };
}
