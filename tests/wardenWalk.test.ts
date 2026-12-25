import { describe, expect, it } from 'vitest';
import type { Guardian } from '../src/game/npc/guardian.js';
import { WardenWalk } from '../src/game/npc/wardenWalk.js';
import type { WalkGrid } from '../src/game/movement.js';
import { Pathfinder } from '../src/game/pathfinder.js';

/** Pusty plac ze ścianą złomu, którą trzeba obejść od strony x = 8. */
const wall = { x0: -20, x1: 6, z0: -2.4, z1: 2.4 };
const clearance = (x: number, z: number): number =>
  Math.min(
    20 - Math.max(Math.abs(x), Math.abs(z)),
    Math.hypot(Math.max(wall.x0 - x, 0, x - wall.x1), Math.max(wall.z0 - z, 0, z - wall.z1)),
  );
const grid = { clearance, floorHeight: () => 0 } as unknown as WalkGrid;

describe('uwolniony Strażnik', () => {
  it('dochodzi do Pixa także wtedy, gdy na prostej między nimi leży złom', () => {
    const position = { x: 0, y: 0, z: -6 };
    const guardian = {
      model: { node: { position, rotation: { y: 0 } } },
      walk: () => undefined,
      place: (x: number, _y: number, z: number) => Object.assign(position, { x, z }),
    } as unknown as Guardian;
    // Punkt 3,6 m od Pixa w stronę Strażnika wypada w środku złomu.
    const pix = { x: 0, z: 3.8 };
    const walk = new WardenWalk(guardian, grid, new Pathfinder(grid, 40), () => pix);
    let least = Infinity;
    for (let i = 0; i < 60 * 40; i++) {
      walk.update(1 / 60);
      least = Math.min(least, clearance(walk.place.x, walk.place.z));
    }
    expect(Math.hypot(walk.place.x - pix.x, walk.place.z - pix.z)).toBeLessThan(5.7);
    expect(least).toBeGreaterThan(0.65);
  });
});
