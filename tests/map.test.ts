import { describe, expect, it } from 'vitest';
import { parseMinimap } from '../src/ui/map/corner.js';
import { parseWaypoints } from '../src/ui/map/waypoint.js';
import { metresBetween } from '../src/ui/map/mapState.js';
import { fromMap, MAP_SHEETS, screenAngle, toMap, toScreen } from '../src/ui/map/projection.js';

describe('rzut mapy', () => {
  it.each(Object.values(MAP_SHEETS))(
    'środek kadru leży nad środkiem mapy $title',
    (sheet) => {
      expect(toMap(sheet, sheet.middle, sheet.focusY, sheet.middle)).toEqual({ x: 0.5, y: 0.5 });
    },
  );

  it.each(Object.values(MAP_SHEETS))(
    'cała makieta $title mieści się w kadrze',
    (sheet) => {
      const { near, far, bottom } = sheet;
      for (const [x, z] of [
        [near, near],
        [near, far],
        [far, near],
        [far, far],
      ] as const) {
        const at = toMap(sheet, x, x === near && z === near ? bottom : 0, z);
        expect(Math.min(at.x, at.y)).toBeGreaterThan(0);
        expect(Math.max(at.x, at.y)).toBeLessThan(1);
      }
    },
  );

  it('kierunki świata są takie same jak w kamerze gry', () => {
    const near = toScreen(10, 0, 10);
    expect(near.x).toBeCloseTo(0);
    expect(near.y).toBeGreaterThan(0);
    const right = toScreen(10, 0, -10);
    expect(right.x).toBeCloseTo(Math.hypot(10, 10));
    expect(right.y).toBeCloseTo(0);
    expect(toScreen(0, 5, 0).y).toBeLessThan(0);
  });

  it('strzałka celu wskazuje kierunek na ekranie', () => {
    expect(screenAngle({ x: 1, z: -1 })).toBeCloseTo(0);
    expect(screenAngle({ x: 1, z: 1 })).toBeCloseTo(Math.PI / 2);
  });

  it('odległość liczy się po podłodze, bez wysokości', () => {
    expect(metresBetween({ x: 0, y: 0, z: 0 }, { x: 3, y: 9, z: 4 })).toBe(5);
  });
});

describe('znacznik gracza', () => {
  it.each(Object.values(MAP_SHEETS))('kliknięcie mapy $title trafia w to samo miejsce świata', (sheet) => {
    const floor = (x: number, z: number): number => 1 + 0.5 * Math.sin(x / 9) + 0.4 * Math.cos(z / 7);
    const spot = { x: sheet.middle + 21, z: sheet.middle - 34 };
    const back = fromMap(sheet, toMap(sheet, spot.x, floor(spot.x, spot.z), spot.z), floor);
    expect(back?.x).toBeCloseTo(spot.x, 1);
    expect(back?.z).toBeCloseTo(spot.z, 1);
  });

  it('poza makietą nie da się go postawić', () => {
    for (const sheet of Object.values(MAP_SHEETS)) {
      expect(fromMap(sheet, { x: 0.02, y: 0.02 }, () => 0)).toBeUndefined();
    }
  });

  it('każdy świat ma własny, a uszkodzony zapis nic nie psuje', () => {
    const point = { x: 1, y: 2, z: 3 };
    expect(parseWaypoints(JSON.stringify({ 'the-bin': point, 'pierwszy-oddech': { x: 'a' } }))).toEqual({ 'the-bin': point });
    expect(parseWaypoints('{')).toEqual({});
    expect(parseWaypoints(null)).toEqual({});
  });
});

describe('ustawienia mini mapki', () => {
  it('na początku jest widoczna w prawym dolnym rogu', () => {
    expect(parseMinimap(null)).toEqual({ corner: 'bottom-right', isOpen: true });
  });

  it('pamięta wybrany róg i ukrycie', () => {
    const saved = { corner: 'top-left', isOpen: false };
    expect(parseMinimap(JSON.stringify(saved))).toEqual(saved);
  });

  it.each(['', '{', 'null', '7', '{"corner":"middle","isOpen":1}'])(
    'uszkodzony zapis %j daje ustawienia początkowe',
    (text) => {
      expect(parseMinimap(text)).toEqual({ corner: 'bottom-right', isOpen: true });
    },
  );
});
