import { describe, expect, it } from 'vitest';
import { Dash, DASH } from '../src/game/dash.js';
import { Interactions, type Interactable } from '../src/game/interactions.js';
import { InteractionTiles } from '../src/game/tiles.js';

function setup() {
  const interactions = new Interactions();
  const log: string[] = [];
  const add = (item: Partial<Interactable> & Pick<Interactable, 'id' | 'subject'>): Interactable => {
    const full: Interactable = {
      kind: 'other',
      x: 0,
      z: 0,
      pickRadius: 1,
      reach: 2,
      label: () => 'prompt.inspect',
      perform: () => undefined,
      ...item,
    };
    interactions.add(full);
    return full;
  };
  const tiles = new InteractionTiles(interactions, {
    choose: ({ id }) => log.push(`akcja ${id}`),
    hold: ({ id }, isHeld) => log.push(`${isHeld ? 'stój' : 'idź'} ${id}`),
  });
  return { add, tiles, log };
}

const HERE = { x: 0, z: 0 };
const desk = { id: 'biurko', name: 'name.desk' } as const;
const mol = { id: 'mol', name: 'name.mol' } as const;

describe('kafelki', () => {
  it('najpierw pokazują jedną nazwę mebla, a po jej wybraniu jego akcje', () => {
    const { add, tiles, log } = setup();
    add({ id: 'komputer', subject: desk });
    add({ id: 'lampka', subject: desk, label: () => 'prompt.lampOn' });
    const closed = tiles.update(HERE);
    expect(closed.names.map(({ label, tone }) => [label, tone])).toEqual([['name.desk', 'thing']]);
    expect(closed.options).toEqual([]);
    closed.names[0]?.perform();
    const open = tiles.update(HERE);
    expect(open.names[0]?.isOpen).toBe(true);
    expect(open.options.map(({ id }) => id)).toEqual(['komputer', 'lampka']);
    open.options[1]?.perform();
    expect(log).toEqual(['akcja lampka']);
    // Drugie kliknięcie w nazwę zwija akcje.
    tiles.update(HERE).names[0]?.perform();
    expect(tiles.update(HERE).options).toEqual([]);
  });

  it('postać zatrzymuje się po wybraniu nazwy i rusza, gdy Pix odejdzie', () => {
    const { add, tiles, log } = setup();
    add({ id: 'mol', kind: 'npc', subject: mol, label: () => 'prompt.talk' });
    const [name] = tiles.update(HERE).names;
    expect(name?.tone).toBe('npc');
    expect(log).toEqual([]);
    name?.perform();
    expect(log).toEqual(['stój mol']);
    // Tuż za zasięgiem kafelek jeszcze zostaje.
    expect(tiles.update({ x: 2.5, z: 0 }).options).toHaveLength(1);
    expect(tiles.update({ x: 5, z: 0 }).names).toEqual([]);
    expect(log).toEqual(['stój mol', 'idź mol']);
  });

  it('nazwa, która już jest na ekranie, nie zmienia miejsca, gdy ktoś podejdzie bliżej', () => {
    const { add, tiles } = setup();
    const passer = add({ id: 'mol', kind: 'npc', subject: mol, x: 1.8 });
    add({ id: 'komputer', subject: desk, x: 1 });
    const ids = (): string[] => tiles.update(HERE).names.map(({ id }) => id);
    expect(ids()).toEqual(['biurko', 'mol']);
    passer.x = 0.1;
    expect(ids()).toEqual(['biurko', 'mol']);
  });
});

it('zryw trwa chwilę, a następny jest możliwy po dwóch sekundach', () => {
  const dash = new Dash();
  const forward = { x: 0, z: 1 };
  expect(dash.start(forward)).toBe(true);
  expect(dash.isActive).toBe(true);
  dash.update(DASH.time / 2);
  expect(dash.lift).toBeCloseTo(DASH.height);
  expect(dash.start(forward)).toBe(false);
  dash.update(DASH.time);
  expect(dash.isActive).toBe(false);
  expect(dash.lift).toBe(0);
  dash.update(1.5);
  expect(dash.start(forward)).toBe(false);
  dash.update(0.2);
  expect(dash.start(forward)).toBe(true);
});
