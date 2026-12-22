import { describe, expect, it } from 'vitest';
import { parseMinimap } from '../src/ui/map/corner.js';
import { metresBetween } from '../src/ui/map/mapState.js';
import { MAP_VIEW, screenAngle, toMap, toScreen } from '../src/ui/map/projection.js';

describe('rzut mapy', () => {
  it('środek kadru leży nad środkiem Kosza', () => {
    expect(toMap(0, MAP_VIEW.focusY, 0)).toEqual({ x: 0.5, y: 0.5 });
  });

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
