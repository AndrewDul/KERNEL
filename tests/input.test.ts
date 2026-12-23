import { describe, expect, it } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import {
  clampToWorld,
  clampZoom,
  farthestZoom,
  leadFor,
  LOOK_AHEAD,
  ZOOM,
} from '../src/game/cameraRig.js';
import { GAME_SCALE } from '../src/game/gameScale.js';
import { FixedStep } from '../src/game/fixedStep.js';
import { keyboardDirection, PointerGestures, type Point } from '../src/game/input.js';
import { Interactions } from '../src/game/interactions.js';
import { RUN_SPEED, screenToWorld, shortestAngle, WALK_SPEED } from '../src/game/movement.js';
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

describe('kamera wyprzedzająca ruch', () => {
  it('stojący Pix jest w środku kadru', () => {
    expect(leadFor({ x: 0, z: 0 })).toEqual({ x: 0, z: 0 });
    expect(leadFor({ x: 0.05, z: -0.05 })).toEqual({ x: 0, z: 0 });
  });

  it('marsz przesuwa kadr o 10%, a bieg o 15% w stronę ruchu na ekranie', () => {
    // Ruch wzdłuż (+1, 0, −1) to czyste przesunięcie w prawo ekranu.
    const right = leadFor({ x: WALK_SPEED * Math.SQRT1_2, z: -WALK_SPEED * Math.SQRT1_2 });
    expect(right.x).toBeCloseTo(LOOK_AHEAD.walk);
    expect(right.z).toBeCloseTo(0);
    // Ruch wzdłuż (−1, 0, −1) oddala od kamery, czyli prowadzi w górę ekranu.
    const up = leadFor({ x: -RUN_SPEED * Math.SQRT1_2, z: -RUN_SPEED * Math.SQRT1_2 });
    expect(up.x).toBeCloseTo(0);
    expect(up.z).toBeCloseTo(LOOK_AHEAD.run);
  });

  it('zmiana kierunku zmienia tylko kierunek przesunięcia, nie jego długość', () => {
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.3) {
      const lead = leadFor({
        x: Math.cos(angle) * WALK_SPEED,
        z: Math.sin(angle) * WALK_SPEED,
      });
      expect(Math.hypot(lead.x, lead.z)).toBeCloseTo(LOOK_AHEAD.walk);
    }
  });

  it('na starcie Pix zajmuje około 12–16% wysokości ekranu', () => {
    // Pionowa sylwetka w rzucie izometrycznym jest skrócona o cos(35,26°).
    const height = 0.91 * GAME_SCALE.pix * Math.sqrt(2 / 3);
    const share = height / ZOOM.start;
    expect(share).toBeGreaterThan(0.11);
    expect(share).toBeLessThan(0.16);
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
  const computer = { isTouch: false, renderer: 'NVIDIA GeForce RTX 3050 Ti' };
  const phone = { isTouch: true, renderer: 'Mali-G57' };
  expect(chooseQuality(null, computer).map).toBe('The_Bin.glb');
  expect(chooseQuality(null, phone).map).toBe('The_Bin_Lite.glb');
  expect(chooseQuality(null, phone).profile).toBe('balanced');
  expect(chooseQuality(null, { ...phone, renderer: 'Apple GPU' }).profile).toBe('mobile');
  // Zintegrowana karta rysuje mniej pikseli, ale dostaje pełne pliki.
  const laptop = chooseQuality(null, { ...computer, renderer: 'Intel(R) Iris(R) Xe' });
  expect(laptop.profile).toBe('mobile');
  expect(laptop.map).toBe('The_Bin.glb');
  expect(chooseQuality('ultra', phone).profile).toBe('ultra');
  // Wybór zapisany przed wprowadzeniem profili nadal działa.
  expect(chooseQuality('high', phone).profile).toBe('desktop');
  expect(chooseQuality('zła wartość', computer).profile).toBe('desktop');
});

it('rozdzielczość spada przy niskiej płynności i wraca, gdy jest zapas', () => {
  const governor = new ResolutionGovernor(60);
  const run = (fps: number, seconds: number): void => {
    for (let i = 0; i < fps * seconds; i++) {
      governor.update(1 / fps);
    }
  };
  run(30, 7);
  expect(governor.scale).toBeLessThan(1);
  run(60, 90);
  expect(governor.scale).toBe(1);
});

it('najdroższe efekty wyłączają się dopiero, gdy brakuje płynności', () => {
  const governor = new ResolutionGovernor(60);
  expect(governor.detail).toBe('full');
  // Karta, której każdy stopień trochę pomaga, ale nigdy nie wystarcza.
  const slow = (seconds: number): void => {
    for (let time = 0; time < seconds; ) {
      const frame = 1 / (42 + governor.step);
      governor.update(frame);
      time += frame;
    }
  };
  // Wczytywanie okolicy po starcie się nie liczy.
  slow(2.9);
  expect(governor.detail).toBe('full');
  slow(3.6);
  // Najpierw znika okluzja, a obraz zostaje w pełnej rozdzielczości.
  expect(governor.detail).toBe('clean');
  expect(governor.scale).toBe(1);
  slow(20);
  expect(governor.detail).toBe('light');
  expect(new ResolutionGovernor(60, governor.step).detail).toBe('light');
});

it('na telefonie, gdy mniejszy obraz niczego nie przyspiesza, wraca pełny', () => {
  const governor = new ResolutionGovernor(60);
  const steps: number[] = [];
  for (let i = 0; i < 30 * 40; i++) {
    if (governor.update(1 / 30)) {
      steps.push(governor.step);
    }
  }
  expect(Math.max(...steps)).toBeGreaterThan(2);
  expect(governor.step).toBe(0);
});

it('wyłączona dynamiczna rozdzielczość zostawia pełny obraz', () => {
  const governor = new ResolutionGovernor(60, 4);
  governor.isOn = false;
  for (let i = 0; i < 20 * 15; i++) {
    expect(governor.update(1 / 20)).toBe(false);
  }
  expect(governor.scale).toBe(1);
  expect(governor.detail).toBe('full');
});

it('kliknięcie w pobliżu wybiera najbliższy obiekt interaktywny', () => {
  const interactions = new Interactions();
  const item = (id: string, x: number): Parameters<Interactions['add']>[0] => ({
    id,
    kind: 'chest',
    subject: { id, name: 'name.desk' },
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

it('kliknięcie trafia w to, co widać w kadrze, a kafelki pokazują to, co jest blisko', () => {
  const interactions = new Interactions();
  const performed: string[] = [];
  let isUsable = true;
  interactions.add({
    id: 'lampka',
    kind: 'other',
    subject: { id: 'biurko', name: 'name.desk' },
    x: 0,
    y: 1,
    z: 0,
    pickRadius: 0.3,
    reach: 1,
    label: () => (isUsable ? 'prompt.lampOn' : undefined),
    perform: () => performed.push('lampka'),
  });
  // Promień widzenia przez lampkę na wysokości 1 m trafia w podłogę metr za nią.
  expect(interactions.pick({ x: -1, y: 0, z: -1 })?.id).toBe('lampka');
  expect(interactions.pick({ x: 0, y: 0, z: 0 })).toBeUndefined();
  expect(interactions.nearby({ x: 0.8, z: 0 }).map(({ id }) => id)).toEqual(['lampka']);
  expect(interactions.nearby({ x: 2, z: 0 })).toEqual([]);
  isUsable = false;
  expect(interactions.nearby({ x: 0.8, z: 0 })).toEqual([]);
  expect(interactions.pick({ x: -1, y: 0, z: -1 })).toBeUndefined();
});
