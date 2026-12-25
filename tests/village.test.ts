import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWalker, PIX_GAIT, stepWalker } from '../src/game/movement.js';
import { Navigator } from '../src/game/navigator.js';
import { Pathfinder, WALK_CLEARANCE } from '../src/game/pathfinder.js';
import { WATER_LEVEL } from '../src/game/village/climate.js';
import { Gate } from '../src/game/village/gates.js';
import { VillageGrid, WALK_ORIGIN, WALK_SIZE } from '../src/game/village/villageGrid.js';
import { parseModel } from '../src/game/village/villageGlb.js';
import type { VillageWorld } from '../src/game/village/world.js';
import { WorldFile } from '../src/game/village/worldFile.js';

const ROOT = 'public/assets/village/';
const START = { x: -73, z: 53.6 };

function open(file: string): ArrayBuffer {
  const bytes = readFileSync(ROOT + file);
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  return new Uint8Array(raw).buffer;
}

const world = JSON.parse(readFileSync(`${ROOT}swiat.json`, 'utf8')) as VillageWorld;
const playable = Array.from(
  { length: 9 },
  (_, i) => `${String(i % 3)}_${String(Math.floor(i / 3))}`,
);

function createGrid(): VillageGrid {
  return new VillageGrid(VillageGrid.files.map((name) => new WorldFile(open(name))));
}

describe('ruch po wsi', () => {
  let grid: VillageGrid;
  let pathfinder: Pathfinder;
  let gates: Gate[];

  beforeAll(() => {
    grid = createGrid();
    // Do domu za zamkniętą furtką też musi prowadzić droga, gdy gracz ją otworzy.
    gates = world.furtki.map((plan) => new Gate(plan, true));
    for (const gate of gates) {
      grid.addStructure(gate.structure);
    }
    pathfinder = new Pathfinder(grid, WALK_SIZE, WALK_CLEARANCE, WALK_ORIGIN);
  });

  /** Pix naprawdę idzie po trasie. Zwraca odległość, w jakiej się zatrzymał. */
  const walk = (to: { x: number; z: number }): number => {
    const navigator = new Navigator(pathfinder);
    const walker = createWalker(grid, START.x, START.z, 0);
    if (Math.hypot(walker.x - to.x, walker.z - to.z) < 0.1) {
      return 0;
    }
    const route = navigator.goTo(walker, to);
    if (route?.exact !== true) {
      return Infinity;
    }
    for (let step = 0; step < 60 * 240 && navigator.isActive; step++) {
      const way = navigator.steer(walker, 1 / 60);
      stepWalker(walker, way, grid, [], 1 / 60, PIX_GAIT);
    }
    return Math.hypot(walker.x - to.x, walker.z - to.z);
  };

  const rooms = world.budynki.flatMap(({ id, points }) =>
    points
      .filter(({ kind }) => kind === 'room')
      .map(({ at }, index) => ({ name: `${id} pokój ${String(index + 1)}`, x: at[0], z: at[2] })),
  );

  it('każdy budynek ma drzwi i co najmniej jeden pokój', () => {
    expect(world.budynki).toHaveLength(18);
    for (const { id, doors, points } of world.budynki) {
      expect(doors.length, id).toBeGreaterThan(0);
      expect(
        points.filter(({ kind }) => kind === 'room').length,
        id,
      ).toBeGreaterThan(0);
    }
  });

  it.each(rooms)('Pix dochodzi z łąki: $name', (room) => {
    expect(walk(room)).toBeLessThan(0.3);
  });

  // Woda w studni to źródło efektów, a nie miejsce dla Pixa.
  const spots = world.miejsca.filter(({ id }) => id !== 'miejsce-dane' && id !== 'miejsce-wyspa');
  it.each(spots)('Pix dochodzi do punktu $id', (place) => {
    expect(walk(place)).toBeLessThan(0.3);
  });

  it.each([
    { name: 'środek mostu', x: 23, z: -8 },
    { name: 'koniec pomostu', x: 84, z: -8 },
    { name: 'studnia', x: -16, z: 5.2 },
    { name: 'daleki południowy brzeg', x: 40, z: 76 },
  ])('Pix dochodzi w miejsce: $name', (place) => {
    expect(walk(place)).toBeLessThan(0.3);
  });

  it('na moście mieszczą się trzy postacie obok siebie', () => {
    expect(grid.clearance(23, -8)).toBeGreaterThan(1.9);
    expect(grid.floorHeight(23, -8)).toBeGreaterThan(WATER_LEVEL + 1);
  });

  it('po wodzie nie da się chodzić', () => {
    for (const [x, z] of [
      [90, 20],
      [88, -60],
      [23, 8],
      [22, -20],
      [24, 60],
    ] as const) {
      expect(grid.clearance(x, z), `${String(x)}, ${String(z)}`).toBe(0);
    }
  });

  it('zamknięta furtka zatrzymuje Pixa, a otwarta przepuszcza', () => {
    for (const gate of gates) {
      const { x, z } = gate.plan;
      expect(grid.clearance(x, z), gate.plan.id).toBeGreaterThan(0.84);
      gate.toggle();
      expect(grid.clearance(x, z), gate.plan.id).toBe(0);
      gate.toggle();
    }
  });
});

describe('dane świata wsi', () => {
  it('wszystkie obiekty mają różne stałe identyfikatory', () => {
    const ids = [...world.budynki, ...world.furtki, ...world.miejsca, ...world.dzwieki, world.lodka].map(
      ({ id }) => id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('teren sąsiednich sektorów styka się bez szczelin', () => {
    const heights = new Map<string, number>();
    let compared = 0;
    for (let row = -1; row <= 3; row++) {
      for (let column = -1; column <= 3; column++) {
        const id = `${String(column)}_${String(row)}`;
        const file = new WorldFile<{ x: number; z: number }>(open(`sektory/teren_${id}.dat`));
        const data = file.get('height', 'Int16');
        const side = Math.sqrt(data.length);
        // Plik ma z każdej strony jeden dodatkowy rząd, z którego liczą się normalne.
        const cells = side - 3;
        for (let i = 1; i <= cells + 1; i++) {
          for (const [a, b] of [
            [i, 1],
            [i, cells + 1],
            [1, i],
            [cells + 1, i],
          ] as const) {
            const key = `${String(column * cells + a)},${String(row * cells + b)}`;
            const value = data[b * side + a] ?? 0;
            const before = heights.get(key);
            if (before !== undefined) {
              compared += 1;
              expect(value).toBe(before);
            }
            heights.set(key, value);
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
  });

  it('żaden krzew ani kamień nie stoi we wnętrzu', () => {
    for (const id of playable) {
      const file = new WorldFile<{ models: string[] }>(open(`sektory/obiekty_${id}.dat`));
      for (const model of file.meta.models) {
        const spots = file.get(model, 'Float32');
        for (let i = 0; i < spots.length; i += 5) {
          const x = spots[i] ?? 0;
          const z = spots[i + 2] ?? 0;
          const inside = world.budynki.find(({ interior: [x0, z0, x1, z1] }) => {
            return x > x0 && x < x1 && z > z0 && z < z1;
          });
          expect(inside?.id, `${model} ${String(x)}, ${String(z)}`).toBeUndefined();
        }
      }
    }
  });

  it('pliki sektorów wymieniają tylko opisane i opublikowane modele', () => {
    const files = readdirSync(`${ROOT}sektory`).filter((name) => name.startsWith('obiekty_'));
    expect(files).toHaveLength(36);
    for (const name of files) {
      const { meta } = new WorldFile<{ models: string[] }>(open(`sektory/${name}`));
      for (const model of meta.models) {
        expect(world.modele, model).toHaveProperty(model);
        expect(existsSync(`${ROOT}modele/${model}_LOD0.glb.gz`), model).toBe(true);
      }
    }
  });
});

describe('modele wsi', () => {
  const names = [
    ...new Set(
      readdirSync(`${ROOT}modele`).map((file) => file.replace(/_LOD\d\.glb\.gz$/, '')),
    ),
  ];

  /** Wnętrza, rekwizyty i zwierzęta ogląda się tylko z bliska, więc mają mniej wariantów. */
  const levelsOf = (name: string): number[] => (name === 'cialo' ? [0] : /^(wnetrze_|rekwizyty|zwierzeta)/.test(name) ? [0, 1] : [0, 1, 2]);

  it.each(names)('%s ma poprawne poziomy szczegółów', (name) => {
    const triangles = levelsOf(name).map((level) => {
      const { parts } = parseModel(open(`modele/${name}_LOD${String(level)}.glb.gz`));
      expect(parts.length).toBeGreaterThan(0);
      for (const part of parts) {
        const vertices = part.positions.length / 3;
        expect(part.positions.every(Number.isFinite)).toBe(true);
        expect(part.indices.length % 3).toBe(0);
        expect(Array.from(part.indices).reduce((most, index) => Math.max(most, index), 0)).toBeLessThan(
          vertices,
        );
      }
      return parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
    });
    triangles.slice(1).forEach((count, index) => {
      expect(count).toBeLessThanOrEqual(triangles[index] ?? 0);
    });
  });
});
