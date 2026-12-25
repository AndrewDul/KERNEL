import { describe, expect, it } from 'vitest';
import { newStory } from '../src/game/story/state.js';
import { createItem, itemsIn, type ItemStore } from '../src/game/items/store.js';
import { hullPoint, isAfloat, isInHull, nearestSunken, sail, SUNKEN, type Motion } from '../src/game/village/life/boatRules.js';
import { newBoat, parseBoat, speedOf } from '../src/game/village/life/boatState.js';
import { newBody, parseBody, variantOf } from '../src/game/village/life/bodyState.js';
import { BAIT_IDS, catchFor, newFight, pull, ROD_IDS } from '../src/game/village/life/fishingRules.js';
import { advance, bite, cancel, MENU, newBook, nextBatch, nextClear, nextMove, parseBook, place, remove } from '../src/game/village/life/orders.js';
import { addToCart, buy, buyBack, buyPrice, cartTotal, checkout, collect, dropFromCart, DELIVERY, matchShop, newShop, offers, orderItem, orderPrice, PERIOD, sellTo } from '../src/game/village/life/shopState.js';
import { newLife, parseLife } from '../src/game/village/life/state.js';
import { openGame, settle } from '../src/game/village/games/stake.js';

const story = (bits: number): ReturnType<typeof newStory> => ({ ...newStory(() => 0.5), bits });
const inBag = (store: ItemStore, def: string): number =>
  itemsIn(store, 'bag').filter(([, item]) => item.def === def).reduce((sum, [, { n }]) => sum + n, 0);

describe('Sklep Hex', () => {
  it('kupno zmienia portfel, plecak i półkę w jednym kroku', () => {
    const state = story(100);
    const shop = newShop();
    const now = PERIOD * 5;
    const before = inBag(state.bin.store, 'rodBasic');
    const bought = buy(state, shop, 'rodBasic', now);
    expect('uid' in bought && state.bin.store.all[bought.uid]?.def).toBe('rodBasic');
    expect(state.bits).toBe(100 - buyPrice('rodBasic'));
    expect(inBag(state.bin.store, 'rodBasic')).toBe(before + 1);
    expect(buy(state, shop, 'rodBasic', now)).toEqual({ refusal: 'stock' });
    expect(state.bits).toBe(100 - buyPrice('rodBasic'));
  });

  it('bez pieniędzy nic się nie zmienia', () => {
    const state = story(1);
    const before = JSON.stringify(state.bin.store);
    expect(buy(state, newShop(), 'rodBasic', PERIOD)).toEqual({ refusal: 'bits' });
    expect(state.bits).toBe(1);
    expect(JSON.stringify(state.bin.store)).toBe(before);
  });

  it('półki są stałe w okresie, zmieniają się między okresami i zawsze mają wędkę', () => {
    const shop = { ...newShop(), seed: 7 };
    const ids = (now: number): string => offers(shop, now).map(({ id }) => id).join();
    expect(ids(PERIOD * 3)).toBe(ids(PERIOD * 4 - 1));
    expect(new Set([3, 4, 5, 6].map((k) => ids(PERIOD * k))).size).toBeGreaterThan(1);
    for (let k = 0; k < 40; k++) {
      expect(offers(shop, PERIOD * k).some(({ def, stock }) => def === 'rodBasic' && stock > 0)).toBe(true);
    }
  });

  it('odkup oddaje ten sam egzemplarz za tę samą cenę i tylko raz', () => {
    const state = story(50);
    const shop = newShop();
    const uid = createItem(state.bin.store, 'gpu', { in: 'bag' }, { wear: 1 });
    const price = sellTo(state, shop, uid);
    expect(price).toBeGreaterThan(0);
    expect(sellTo(state, shop, uid)).toBe(0);
    const sold = shop.buyback[0]?.uid ?? '';
    expect(state.bin.store.all[sold]?.wear).toBe(1);
    expect(buyBack(state, shop, sold)).toBeUndefined();
    expect(state.bits).toBe(50);
    expect(buyBack(state, shop, sold)).toBe('gone');
    expect(inBag(state.bin.store, 'gpu')).toBe(1);
  });

  it('na samym obrocie nie da się zarobić', () => {
    const state = story(1000);
    const shop = newShop();
    for (const { id } of offers(shop, PERIOD * 9)) {
      const bits = state.bits;
      const bought = buy(state, shop, id, PERIOD * 9);
      if ('uid' in bought) {
        sellTo(state, shop, bought.uid);
      }
      expect(state.bits).toBeLessThanOrEqual(bits);
    }
  });

  it('dostawa czeka na termin i wydaje się raz', () => {
    const state = story(500);
    const shop = newShop();
    expect(orderItem(state, shop, 'boatWinch', 1000)).toBeUndefined();
    expect(state.bits).toBe(500 - orderPrice('boatWinch'));
    const id = shop.orders[0]?.id ?? 0;
    expect(collect(state, shop, id, 1000 + DELIVERY - 1)).toBe('wait');
    expect(collect(state, shop, id, 1000 + DELIVERY)).toBeUndefined();
    expect(collect(state, shop, id, 1000 + DELIVERY)).toBe('gone');
    expect(inBag(state.bin.store, 'boatWinch')).toBe(1);
  });

  it('rzecz w sklepie bez wpisu wraca do schowka, a wpis bez rzeczy znika', () => {
    const { bin } = story(0);
    const uid = createItem(bin.store, 'gpu', { in: 'shop' });
    const shop = { ...newShop(), buyback: [{ uid: 'brak', price: 3 }] };
    matchShop(bin.store, shop);
    expect(shop.buyback).toEqual([]);
    expect(bin.store.all[uid]?.at.in).toBe('stash');
  });
});

describe('Koszyk', () => {
  it('płaci raz za całość, a każda rzecz trafia do plecaka', () => {
    const story = { ...newStory(), bits: 200 };
    const shop = newShop();
    const now = 5 * PERIOD;
    const shelf = offers(shop, now);
    const [rod, worm] = [shelf.find(({ id }) => id === 'rodBasic'), shelf.find(({ id }) => id === 'baitWorm')];
    if (rod === undefined || worm === undefined) {
      throw new Error('Brakuje stałego towaru.');
    }
    const cart = new Map<string, number>();
    expect(addToCart(cart, rod)).toBe(true);
    // Na półce jest jedna wędka, więc druga nie wejdzie do koszyka.
    expect(addToCart(cart, rod)).toBe(false);
    addToCart(cart, worm);
    addToCart(cart, worm);
    addToCart(cart, worm);
    dropFromCart(cart, worm.id);
    const total = cartTotal(cart, shelf);
    expect(total).toBe(rod.price + 2 * worm.price);
    expect(story.bits).toBe(200);
    expect(checkout(story, shop, cart, now)).toEqual({ bought: ['rodBasic', 'baitWorm', 'baitWorm'] });
    expect(story.bits).toBe(200 - total);
    expect(cart.size).toBe(0);
    expect(itemsIn(story.bin.store, 'bag').reduce((sum, [, { n }]) => sum + n, 0)).toBe(3);
  });

  it('bez pieniędzy na całość nie kupuje niczego', () => {
    const story = { ...newStory(), bits: 1 };
    const shop = newShop();
    const cart = new Map([['rodBasic', 1]]);
    expect(checkout(story, shop, cart, PERIOD)).toEqual({ bought: [], refusal: 'bits' });
    expect(story.bits).toBe(1);
    expect(cart.get('rodBasic')).toBe(1);
  });
});

describe('Gospoda', () => {
  it('przenosi niedojedzone danie za gościem, który zmienił miejsce', () => {
    const book = newBook();
    const purse = { bits: 50 };
    const order = place(book, purse, 'pix', 'lada', 'food');
    if (typeof order === 'string') {
      throw new Error(order);
    }
    expect(nextMove(book, 'pix', 'okno/0')).toEqual([]);
    advance(order, 'served');
    expect(nextMove(book, 'pix', undefined)).toEqual([]);
    expect(nextMove(book, 'pix', 'lada')).toEqual([]);
    expect(nextMove(book, 'pix', 'okno/0')).toEqual([order]);
    order.left = 0;
    expect(nextMove(book, 'pix', 'okno/0')).toEqual([]);
  });

  it('jedna zapłata, jedna porcja i jedno sprzątnięcie', () => {
    const book = newBook();
    const purse = { bits: 20 };
    const order = place(book, purse, 'pix', 'okno/0', 'beer');
    if (typeof order === 'string') {
      throw new Error(order);
    }
    expect(purse.bits).toBe(20 - MENU.beer.price);
    expect(nextBatch(book)).toEqual([order]);
    advance(order, 'served');
    expect(cancel(book, purse, order.id)).toBe(false);
    for (let k = 0; k < MENU.beer.bites; k++) {
      expect(bite(order)).toBe(true);
    }
    expect(bite(order)).toBe(false);
    order.age = 60;
    expect(nextClear(book, () => true)).toEqual([order]);
    remove(book, order.id);
    expect(book.all).toEqual([]);
  });

  it('zapis w połowie pracy wraca do kolejki bez drugiej zapłaty', () => {
    const book = newBook();
    const purse = { bits: 20 };
    const order = place(book, purse, 'pix', 'lada', 'coffee');
    if (typeof order !== 'string') {
      advance(order, 'making');
    }
    const loaded = parseBook(JSON.parse(JSON.stringify(book)));
    expect(loaded.all.map(({ stage }) => stage)).toEqual(['waiting']);
    expect(purse.bits).toBe(20 - MENU.coffee.price);
  });

  it('czwarte zamówienie nie mieści się na stole', () => {
    const book = newBook();
    const purse = { bits: 100 };
    for (let k = 0; k < 3; k++) {
      place(book, purse, 'pix', 'okno/0', 'beer');
    }
    const { bits } = purse;
    expect(place(book, purse, 'pix', 'okno/0', 'beer')).toBe('full');
    expect(purse.bits).toBe(bits);
  });
});

describe('Stawka w szachach', () => {
  it.each([['won', 30], ['draw', 20], ['lost', 10]] as const)('wynik %s rozlicza się dokładnie raz', (outcome, bits) => {
    const life = newLife();
    const purse = { bits: 20 };
    expect(openGame(life, purse, 10, 'mol')).toBe(true);
    expect(openGame(life, purse, 10, 'mol')).toBe(false);
    settle(life, purse, outcome);
    settle(life, purse, outcome);
    expect(purse.bits).toBe(bits);
  });

  it('nie da się postawić więcej, niż Pix ma', () => {
    const purse = { bits: 5 };
    expect(openGame(newLife(), purse, 10, 'mol')).toBe(false);
    expect(purse.bits).toBe(5);
  });
});

describe('Łódka', () => {
  /** Basen 40 na 40 m ze stromymi brzegami. */
  const pool = (x: number, z: number): number => (Math.abs(x) < 20 && Math.abs(z) < 20 ? -4 : 1);
  const at = (values: Partial<Motion> = {}): Motion => ({ x: 0, z: 0, yaw: 0, speed: 0, drift: 0, spin: 0, ...values });

  it('płynie tak samo daleko przy 30 i 144 klatkach', () => {
    const far = [30, 144].map((rate) => {
      const motion = at({ z: -14 });
      const state = newBoat();
      for (let k = 0; k < rate * 6; k++) {
        sail(motion, state, 1, 0, 1 / rate, pool);
      }
      return motion.z;
    });
    expect(Math.abs((far[0] ?? 0) - (far[1] ?? 0))).toBeLessThan(0.15);
  });

  it('nigdy nie wpływa na brzeg, także przy długich klatkach i losowym sterowaniu', () => {
    const motion = at();
    const state = { ...newBoat(), upgrades: ['motor' as const] };
    for (let k = 0; k < 3000; k++) {
      state.charge = 100;
      sail(motion, state, Math.sin(k * 0.013) > -0.4 ? 1 : -1, Math.sin(k * 0.031), k % 7 === 0 ? 0.25 : 1 / 30, pool);
      expect(isAfloat(motion, pool)).toBe(true);
    }
  });

  it('skręca w stronę steru i zwalnia bez prądu', () => {
    const right = at();
    const state = newBoat();
    for (let k = 0; k < 60; k++) {
      sail(right, state, 1, 1, 1 / 30, pool);
    }
    // Ster w prawo obraca dziób zgodnie z ruchem wskazówek zegara widzianym z góry.
    expect(right.yaw).toBeLessThan(0);
    const empty = { ...newBoat(), charge: 0 };
    const slow = at({ z: -14 });
    for (let k = 0; k < 300; k++) {
      sail(slow, empty, 1, 0, 1 / 30, pool);
    }
    expect(slow.speed).toBeGreaterThan(0.5);
    expect(slow.speed).toBeLessThan(speedOf(empty) * 0.7);
  });

  it('wiosła z wyboru nie biorą prądu, a z Patchem łódka płynie szybciej', () => {
    const run = (crew: ('mol' | 'owl')[], drive: 'motor' | 'oars'): { speed: number; charge: number } => {
      const state = { ...newBoat(), crew, drive };
      const motion = at({ z: -14 });
      for (let k = 0; k < 150; k++) {
        sail(motion, state, 1, 0, 1 / 30, pool);
      }
      return { speed: motion.speed, charge: state.charge };
    };
    const alone = run([], 'oars');
    const together = run(['mol'], 'oars');
    const motor = run([], 'motor');
    expect(alone.charge).toBe(100);
    expect(motor.charge).toBeLessThan(100);
    expect(together.speed).toBeGreaterThan(alone.speed);
    expect(motor.speed).toBeGreaterThan(together.speed);
    expect(parseBoat({ drive: 'oars' }).drive).toBe('oars');
    expect(parseBoat({ drive: 'żagiel' }).drive).toBe('motor');
  });

  it('pal pomostu zatrzymuje kadłub, a łódka przy cumach jest wolna', () => {
    const deep = (): number => -4;
    expect(isAfloat({ x: 77.2, z: -5, yaw: Math.PI / 2 }, deep)).toBe(true);
    expect(isAfloat({ x: 82.5, z: -4.3, yaw: 0 }, deep)).toBe(false);
    const tip = hullPoint({ x: 3, z: 4, yaw: 0.7 }, 0, 2);
    expect(isInHull({ x: 3, z: 4, yaw: 0.7 }, tip.x, tip.z)).toBe(true);
    expect(isInHull({ x: 3, z: 4, yaw: 0.7 }, 3 + 2 * Math.cos(0.7), 4 - 2 * Math.sin(0.7))).toBe(false);
  });

  it('wydobyta rzecz znika z sonaru, a uszkodzony zapis wraca do pomostu', () => {
    const state = newBoat();
    const [first] = SUNKEN;
    expect(nearestSunken(state, first.x, first.z)?.id).toBe(0);
    state.raised.push(0);
    expect(nearestSunken(state, first.x, first.z)?.id).not.toBe(0);
    expect(parseBoat({ x: 'a', mooring: 'x', isAboard: true, upgrades: ['motor', 'motor', 'rakieta'], charge: 900 })).toMatchObject({
      x: 0, mooring: 'pier', isAboard: false, upgrades: ['motor'], charge: 100,
    });
  });
});

describe('Wędkowanie', () => {
  const fight = (rod: (typeof ROD_IDS)[number], power: number, isReeling: (tension: number) => boolean): string | undefined => {
    const state = newFight();
    for (let k = 0; k < 60 * 90; k++) {
      const end = pull(state, isReeling(state.tension), power, rod, 1 / 60);
      if (end !== undefined) {
        return end;
      }
    }
    return undefined;
  };

  it('każdą zdobycz da się wyjąć każdą wędką przy pilnowaniu napięcia', () => {
    for (const rod of ROD_IDS) {
      for (const power of [0.15, 0.3, 0.55, 0.8]) {
        expect(fight(rod, power, (tension) => tension < 0.6)).toBe('landed');
      }
    }
  });

  it('ciągłe zwijanie zrywa żyłkę na szczupaku, a mocna wędka to wytrzymuje', () => {
    expect(fight('rodBasic', 0.8, () => true)).toBe('snapped');
    expect(fight('rodStrong', 0.8, () => true)).toBe('landed');
  });

  it('puszczona żyłka traci zdobycz', () => {
    expect(fight('rodBasic', 0.2, () => false)).toBe('lost');
  });

  it('miejsce, przynęta i pora zmieniają zdobycz', () => {
    const share = (item: string, ...where: [Parameters<typeof catchFor>[0], Parameters<typeof catchFor>[1], number]): number => {
      let count = 0;
      for (let k = 0; k < 1000; k++) {
        count += catchFor(...where, (k + 0.5) / 1000).item === item ? 1 : 0;
      }
      return count;
    };
    expect(share('fishPike', 'boat', 'baitSpoon', 0)).toBeGreaterThan(share('fishPike', 'shore', 'baitWorm', 0) * 3);
    expect(share('fishEel', 'pier', 'baitGlow', 1)).toBeGreaterThan(share('fishEel', 'pier', 'baitGlow', 0) * 2);
    for (const bait of BAIT_IDS) {
      expect(share('fishRoach', 'pier', bait, 0)).toBeGreaterThan(0);
    }
  });
});

describe('Zapis życia we wsi', () => {
  it('stary zapis bez tych pól dostaje wartości początkowe', () => {
    expect(parseLife(undefined)).toMatchObject({ body: newBody(), knowsPack: false, isTvOn: true });
    expect(parseLife({ orders: 5, chess: 'x', shop: [], boat: null, body: { head: 'nogi' }, print: { item: 'x' } })).toMatchObject({
      body: newBody(), chess: undefined, print: undefined,
    });
  });

  it('pełny stan przechodzi przez zapis bez zmian', () => {
    const life = newLife();
    life.body = { ...newBody(), legs: 'legsTrail', paint: 'mint' };
    life.boat = { ...newBoat(), x: 84, z: 3, yaw: 1, mooring: 'none', isAboard: true, crew: ['mol'], upgrades: ['motor', 'winch'], raised: [1], charge: 40 };
    life.print = { item: 'bodyArmGrip', readyAt: 123 };
    life.shop.orders.push({ id: 1, def: 'boatHull', price: 9, readyAt: 77 });
    life.shop.next = 2;
    openGame(life, { bits: 50 }, 20, 'echo');
    expect(parseLife(JSON.parse(JSON.stringify(life)))).toEqual(life);
  });

  it('część ciała z innego miejsca nie wchodzi na złe miejsce', () => {
    expect(parseBody({ head: 'legsTrail', legs: 'legsTrail' })).toMatchObject({ head: 'head', legs: 'legsTrail' });
    expect(variantOf(newBody(), 'arms').id).toBe('arms');
  });
});
