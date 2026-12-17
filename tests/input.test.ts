import { describe, expect, it } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { clampToWorld, clampZoom, farthestZoom, ZOOM } from '../src/game/cameraRig.js';
import { FixedStep } from '../src/game/fixedStep.js';
import { keyboardDirection, PointerGestures, type Point } from '../src/game/input.js';
import { Interactions } from '../src/game/interactions.js';
import { screenToWorld, shortestAngle } from '../src/game/movement.js';
import { chooseQuality, ResolutionGovernor } from '../src/game/quality.js';
import { screenToPlane } from '../src/game/view.js';

describe('sterowanie', () => {
  it('ruch na ukos ma tę samą długość, a przeciwne klawisze się znoszą', () => {
    const diagonal = keyboardDirection(new Set(['KeyW', 'KeyD']));
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
    expect(keyboardDirection(new Set(['KeyW', 'ArrowDown']))).toEqual({
      x: 0,
      y: 0,
    });
    expect(keyboardDirection(new Set(['KeyW', 'ArrowUp']))).toEqual({
      x: 0,
      y: 1,
    });
  });

  it('góra ekranu oddala od kamery stojącej po stronie +X i +Z', () => {
    const up = screenToWorld(0, 1);
    expect(up.x).toBeCloseTo(-Math.SQRT1_2);
    expect(up.z).toBeCloseTo(-Math.SQRT1_2);
    const right = screenToWorld(1, 0);
    expect(right.x).toBeCloseTo(Math.SQRT1_2);
    expect(right.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('obrót wybiera krótszą drogę, a zoom ma granice', () => {
    expect(shortestAngle(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(clampZoom(0, 1.5)).toBe(ZOOM.closest);
    expect(clampZoom(1000, 1.5)).toBe(ZOOM.farthest);
  });
});

it('stały krok daje tyle samo kroków przy 30 i 144 kl./s', () => {
  const count = (fps: number): number => {
    const simulation = new FixedStep(1 / 60);
    let steps = 0;
    for (let i = 0; i < fps * 2; i++) {
      simulation.advance(1 / fps, () => steps++);
    }
    return steps;
  };
  expect(Math.abs(count(30) - 120)).toBeLessThanOrEqual(1);
  expect(Math.abs(count(144) - 120)).toBeLessThanOrEqual(1);
});

describe('granice kamery', () => {
  it.each([0.46, 1, 16 / 9, 21 / 9, 32 / 9])(
    'rogi kadru zostają w świecie, proporcje %f',
    (aspect) => {
      for (const height of [ZOOM.closest, 12, farthestZoom(aspect)]) {
        for (const x of [-62, 0, 62]) {
          for (const z of [-62, 0, 62]) {
            for (const y of [0.4, 2.9]) {
              const focus = clampToWorld(new Vector3(x, y, z), height, aspect);
              const view = {
                x: focus.x,
                y: focus.y,
                z: focus.z,
                halfHeight: height / 2,
                halfWidth: (height * aspect) / 2,
              };
              for (const [sx, sy] of [
                [-1, -1],
                [1, -1],
                [-1, 1],
                [1, 1],
              ] as const) {
                const corner = screenToPlane(view, sx, sy, -3);
                expect(Math.max(Math.abs(corner.x), Math.abs(corner.z))).toBeLessThan(124.5);
              }
            }
          }
        }
      }
    },
  );

  it('w środku mapy kamera patrzy dokładnie na Pixa', () => {
    const focus = clampToWorld(new Vector3(24, 0.5, -1), ZOOM.start, 16 / 9);
    expect([focus.x, focus.z]).toEqual([24, -1]);
  });
});

describe('mysz i dotyk', () => {
  const record = (): { log: string[]; gestures: PointerGestures } => {
    const log: string[] = [];
    const gestures = new PointerGestures({
      onTarget: ({ x, y }: Point) => log.push(`cel ${String(x)},${String(y)}`),
      onCancel: () => log.push('anuluj'),
      onZoom: (factor) => log.push(`zoom ${factor.toFixed(2)}`),
    });
    return { log, gestures };
  };

  it('kliknięcie myszą wyznacza cel od razu, a przytrzymanie prowadzi', () => {
    const { log, gestures } = record();
    gestures.down(1, false, { x: 5, y: 6 });
    expect(log).toEqual(['cel 5,6']);
    expect(gestures.held).toBeUndefined();
    gestures.update(0.3);
    gestures.move(1, { x: 9, y: 6 });
    expect(gestures.held).toEqual({ x: 9, y: 6 });
    gestures.up(1, false);
    expect(gestures.held).toBeUndefined();
  });

  it('krótkie dotknięcie wyznacza cel po puszczeniu palca', () => {
    const { log, gestures } = record();
    gestures.down(1, true, { x: 5, y: 6 });
    expect(log).toEqual([]);
    gestures.up(1, false);
    expect(log).toEqual(['cel 5,6']);
  });

  it('zoom dwoma palcami nie rusza Pixa, także po puszczeniu jednego palca', () => {
    const { log, gestures } = record();
    gestures.down(1, true, { x: 0, y: 0 });
    gestures.down(2, true, { x: 100, y: 0 });
    gestures.move(2, { x: 200, y: 0 });
    gestures.up(2, false);
    gestures.move(1, { x: 50, y: 50 });
    gestures.update(1);
    expect(gestures.held).toBeUndefined();
    gestures.up(1, false);
    expect(log).toEqual(['zoom 0.50']);
  });
});

it('komputer dostaje pełną mapę, telefon lekką, a wybór gracza ma pierwszeństwo', () => {
  expect(chooseQuality(null, false).map).toBe('The_Bin.glb');
  expect(chooseQuality(null, true).map).toBe('The_Bin_Lite.glb');
  expect(chooseQuality('high', true).name).toBe('high');
  expect(chooseQuality('zła wartość', false).name).toBe('high');
});

it('rozdzielczość spada przy niskiej płynności i wraca, gdy jest zapas', () => {
  const governor = new ResolutionGovernor(60);
  const run = (fps: number, seconds: number): void => {
    for (let i = 0; i < fps * seconds; i++) {
      governor.update(1 / fps);
    }
  };
  run(30, 3.2);
  expect(governor.scale).toBeLessThan(1);
  run(60, 60);
  expect(governor.scale).toBe(1);
});

it('kliknięcie w pobliżu wybiera najbliższy obiekt interaktywny', () => {
  const interactions = new Interactions();
  const item = (id: string, x: number): Parameters<Interactions['add']>[0] => ({
    id,
    kind: 'chest',
    x,
    z: 0,
    pickRadius: 1,
    approach: { x: x - 0.8, z: 0, yaw: 0 },
    perform: () => undefined,
  });
  interactions.add(item('a', 0));
  interactions.add(item('b', 1.5));
  expect(interactions.pick({ x: 1, z: 0 })?.id).toBe('b');
  expect(interactions.pick({ x: 9, z: 0 })).toBeUndefined();
  expect(() => {
    interactions.add(item('a', 4));
  }).toThrow();
});
