import { describe, expect, it } from 'vitest';
import { actionsFor, bagEntries, NOWHERE, priceOf, repairItem, sell, type BagContext } from '../src/game/items/bag.js';
import { newBin, parseBin } from '../src/game/items/binState.js';
import { DEVICE_KINDS, ITEM_DEFS, ITEM_IDS, type ItemId } from '../src/game/items/defs.js';
import { completeRecipes, knownUses, learnItem, learnRecipe } from '../src/game/items/knowledge.js';
import { RECIPE_IDS, RECIPES, spend, stockFor } from '../src/game/items/recipes.js';
import {
  cleanStore,
  createItem,
  itemInSlot,
  itemsIn,
  moveItem,
  newStore,
  removeItem,
  WEAR,
  type ItemStore,
} from '../src/game/items/store.js';
import { chooseDropPlace, dropContents, DROPS, isDropDue, isDropPlace } from '../src/game/bin/dropRules.js';
import { createRandom } from '../src/game/random.js';
import { decryptDisk, sealedDisk } from '../src/game/items/disk.js';
import { contentsOf, crateContents, missingParts, partsOf } from '../src/game/salvage/loot.js';
import { FIXED_FINDS, JUNK, REFILL, SEARCH_SPOTS } from '../src/game/salvage/spots.js';
import { graphErrors, GRAPHS, type GraphOwner } from '../src/game/salvage/graphs.js';
import { candidates, diagnose, judge, putOn, takeOff, workSteps } from '../src/game/salvage/work.js';
import { journalSubjects } from '../src/game/story/journal.js';
import { newStory, parseStory } from '../src/game/story/state.js';
import { en } from '../src/i18n/en.js';

const BAG = { in: 'bag' } as const;
const EVERYWHERE: BagContext = { isAtBench: true, isAtStash: true, isAtTrader: true, canDrop: true };

/** Rozbiera wszystko w kolejności wyznaczonej przez `order`. Zwraca zdjęte ścieżki. */
function strip(store: ItemStore, uid: string, order: (count: number) => number): string[] {
  const done: string[] = [];
  for (;;) {
    const steps = workSteps(store, uid);
    const ready = steps.filter(({ path, isOff }) => !isOff && judge(steps, path).isPossible);
    const next = ready[order(ready.length)];
    if (next === undefined) {
      return done;
    }
    takeOff(store, uid, next.path);
    done.push(next.path);
  }
}

describe('grafy urządzeń', () => {
  it.each(Object.keys(GRAPHS) as GraphOwner[])('%s da się rozebrać i złożyć', (kind) => {
    expect(graphErrors(GRAPHS[kind])).toEqual([]);
  });

  it('wykrywa cykl i nieznaną nazwę', () => {
    const [first, second] = GRAPHS.hdd;
    if (first === undefined || second === undefined) {
      throw new Error('Pusty graf.');
    }
    expect(graphErrors([{ ...first, held: [second.id] }, second])).toContain(`${first.id}: nie da się zdjąć`);
    expect(graphErrors([{ ...first, held: ['nic'] }])).toContain(`${first.id}: nie ma nic`);
  });

  it('każde urządzenie ma wymagane części do odzyskania', () => {
    const parts = (kind: GraphOwner): ItemId[] => GRAPHS[kind].flatMap(({ item }) => item ?? []);
    const wanted: Record<(typeof DEVICE_KINDS)[number], ItemId[]> = {
      pc: ['gpu', 'hdd', 'motherboard', 'psu', 'cables'],
      tv: ['tvCasing', 'tvStand', 'controlBoard', 'powerModule', 'harness', 'lcdPanel', 'backlight'],
      laptop: ['laptopBattery', 'laptopDisplay', 'cameraModule', 'sodimm', 'ssd'],
      phone: ['microphone', 'cameraModule', 'phoneBattery', 'speaker'],
      server: ['cpu', 'ram', 'hdd', 'controllerCard'],
      monitor: ['lcdPanel', 'controlBoard', 'backlight'],
      camera: ['lens', 'imageSensor', 'cables'],
      radio: ['antenna', 'speaker', 'receiver'],
      hdd: ['spindleMotor', 'magnets', 'platters'],
      robotWreck: ['robotLimb', 'robotSensor', 'servo'],
      droneWreck: ['droneMotor', 'stabilizer', 'cameraModule'],
      printer: ['stepper', 'guideRail', 'belt'],
      psu: ['capacitors', 'fan', 'cables'],
      keyboard: ['switches', 'keyController'],
      motherboard: ['chips', 'connectors', 'capacitors', 'cpu', 'ram', 'cooler'],
    };
    for (const kind of DEVICE_KINDS) {
      expect(parts(kind), kind).toEqual(expect.arrayContaining(wanted[kind]));
    }
  });

  it('każda czynność i każda rzecz ma nazwę', () => {
    for (const [kind, graph] of Object.entries(GRAPHS)) {
      for (const { id } of graph) {
        expect(`n.${kind}.${id}` in en || `n.${id}` in en, `${kind} ${id}`).toBe(true);
      }
    }
    for (const id of ITEM_IDS) {
      expect(`item.${id}` in en && `item.${id}.d` in en, id).toBe(true);
    }
  });
});

describe('praca przy urządzeniu', () => {
  it.each(DEVICE_KINDS)('%s: dwie różne kolejności, a potem pełny montaż', (kind) => {
    for (const order of [() => 0, (count: number) => count - 1]) {
      const store = newStore();
      const uid = createItem(store, kind, { in: 'bench' });
      const before = Object.keys(store.all).length;
      expect(diagnose(store, uid).works).toBe(true);
      const done = strip(store, uid, order);
      expect(workSteps(store, uid).every(({ isOff }) => isOff)).toBe(true);
      // Nic nie zginęło i nic się nie powieliło. Jedyną nową rzeczą na tacce są zdjęte śrubki.
      const parts = (): number => Object.values(store.all).filter(({ def }) => def !== 'screws').length;
      expect(parts()).toBe(before);
      for (const path of [...done].reverse()) {
        const steps = workSteps(store, uid);
        expect(judge(steps, path), path).toMatchObject({ isPossible: true });
        putOn(store, uid, path);
      }
      expect(diagnose(store, uid).works).toBe(true);
      expect(Object.keys(store.all)).toHaveLength(before);
    }
  });

  it('płyta główna pokazuje dokładnie to, co ją jeszcze trzyma', () => {
    const store = newStore();
    const uid = createItem(store, 'pc', { in: 'bench' });
    expect(judge(workSteps(store, uid), 'board').remove).toContain('panel');
    takeOff(store, uid, 'panelScrews');
    takeOff(store, uid, 'panel');
    const wanted = ['boardPower', 'cpuPower', 'frontCable', 'diskData', 'gpu', 'boardScrews'];
    expect(judge(workSteps(store, uid), 'board').remove).toEqual(wanted);
    expect(() => takeOff(store, uid, 'board')).toThrow();
    // RAM jest niezależny: można go wyjąć od razu albo zostawić na płycie.
    takeOff(store, uid, 'board/ramClips');
    const ram = takeOff(store, uid, 'board/ram');
    expect(store.all[ram ?? '']?.def).toBe('ram');
    for (const path of ['gpuPower', 'gpuScrew', 'gpuLatch', 'gpu', 'boardPower', 'cpuPower', 'frontCable', 'diskData']) {
      takeOff(store, uid, path);
    }
    expect(judge(workSteps(store, uid), 'board').remove).toEqual(['boardScrews']);
    takeOff(store, uid, 'boardScrews');
    const board = takeOff(store, uid, 'board') ?? '';
    // Procesor i chłodzenie wyszły razem z płytą.
    expect(itemInSlot(store, board, 'cpu')).toBeDefined();
    expect(workSteps(store, uid).some(({ path }) => path.startsWith('board/'))).toBe(false);
  });

  it('procesor wymaga zdjęcia chłodzenia i zwolnienia blokady', () => {
    const store = newStore();
    const uid = createItem(store, 'motherboard', { in: 'bench' });
    expect(judge(workSteps(store, uid), 'cpu').remove).toEqual(['cooler', 'cpuLever']);
  });

  it('montaż sprawdza dopasowanie i podparcie', () => {
    const store = newStore();
    const uid = createItem(store, 'hdd', { in: 'bench' });
    strip(store, uid, () => 0);
    const alien = createItem(store, 'ram', BAG);
    expect(() => {
      putOn(store, uid, 'motor', alien);
    }).toThrow();
    // Śruby nie ma w co wkręcić, dopóki nie ma silnika.
    expect(judge(workSteps(store, uid), 'motorScrews')).toMatchObject({ isPossible: false, mount: ['motor'] });
  });

  it('diagnostyka sowy wskazuje cztery puste miejsca, a pasują też części z innych urządzeń', () => {
    const store = newStore();
    const uid = createItem(store, 'owlBody', { in: 'bench' }, { missing: ['ram', 'disk', 'wingL', 'wingR'] });
    expect(diagnose(store, uid).missing).toEqual(['ram', 'disk', 'wingL', 'wingR']);
    takeOff(store, uid, 'hatchLatch');
    takeOff(store, uid, 'hatch');
    createItem(store, 'sodimm', BAG);
    createItem(store, 'hdd', BAG);
    createItem(store, 'owlWingL', BAG);
    createItem(store, 'owlWingR', { in: 'stash' });
    for (const path of ['ram', 'ramClip', 'disk', 'diskClip', 'hatch', 'hatchLatch', 'wingL', 'wingBoltL', 'wingR', 'wingBoltR']) {
      putOn(store, uid, path);
    }
    expect(diagnose(store, uid).works).toBe(true);
  });
});

describe('magazyn', () => {
  it('łączy w stosy tylko równoważne rzeczy', () => {
    const store = newStore();
    const first = createItem(store, 'ram', BAG);
    const second = moveItem(store, createItem(store, 'ram', { in: 'tray' }), BAG);
    expect(second).toBe(first);
    expect(store.all[first]?.n).toBe(2);
    moveItem(store, createItem(store, 'ram', { in: 'tray' }, { wear: WEAR.broken }), BAG);
    moveItem(store, createItem(store, 'pc', { in: 'tray' }), BAG);
    moveItem(store, createItem(store, 'pc', { in: 'tray' }), BAG);
    expect(itemsIn(store, 'bag')).toHaveLength(4);
  });

  it('odłącza jedną sztukę ze stosu i nic nie gubi', () => {
    const store = newStore();
    const stack = createItem(store, 'cables', BAG, { n: 3 });
    const one = moveItem(store, stack, { in: 'world', x: 0, z: 0, yaw: 0 }, 1);
    expect(one).not.toBe(stack);
    expect([store.all[stack]?.n, store.all[one]?.n]).toEqual([2, 1]);
  });

  it('usunięcie urządzenia usuwa też jego części', () => {
    const store = newStore();
    removeItem(store, createItem(store, 'pc', BAG));
    expect(Object.keys(store.all)).toHaveLength(0);
  });

  it('zapis z podwójną częścią, obcą rzeczą i osieroconą częścią wraca do porządku', () => {
    const store = newStore();
    const uid = createItem(store, 'hdd', BAG);
    const motor = itemInSlot(store, uid, 'motor') ?? '';
    const copy = structuredClone(store);
    copy.all['i90'] = structuredClone(copy.all[motor] as object) as (typeof store.all)[string];
    copy.all['i91'] = { def: 'cos' as ItemId, wear: 0, n: 1, at: BAG };
    copy.all['i92'] = { def: 'ram', wear: 0, n: 1, at: { in: 'device', owner: 'i999', slot: 'ram' } };
    copy.next = 1;
    const clean = cleanStore(copy);
    expect(clean.all['i91']).toBeUndefined();
    expect([clean.all[motor]?.at.in, clean.all['i90']?.at.in].sort()).toEqual(['device', 'stash']);
    expect(clean.all['i92']?.at.in).toBe('stash');
    expect(clean.next).toBeGreaterThan(92);
  });

  it('zapis w trakcie wyjmowania nie gubi części z tacki', () => {
    const store = newStore();
    const uid = createItem(store, 'hdd', { in: 'bench' });
    for (const path of ['lidScrews', 'lid', 'armScrew']) {
      takeOff(store, uid, path);
    }
    const magnets = takeOff(store, uid, 'magnets') ?? '';
    const loaded = cleanStore(JSON.parse(JSON.stringify(store)));
    expect(loaded.all[magnets]?.at.in).toBe('bag');
    expect(workSteps(loaded, uid).find(({ path }) => path === 'magnets')?.isOff).toBe(true);
    putOn(loaded, uid, 'magnets');
    expect(itemInSlot(loaded, uid, 'magnets')).toBe(magnets);
  });
});

describe('plecak, handel i naprawa', () => {
  it('każda niedostępna czynność ma powód', () => {
    const story = newStory();
    createItem(story.bin.store, 'pc', BAG);
    createItem(story.bin.store, 'ram', BAG, { wear: WEAR.worn });
    createItem(story.bin.store, 'emp', BAG, { missing: ['focus'] });
    for (const entry of bagEntries(story, 'bag')) {
      const away = actionsFor(story, entry, NOWHERE, 'bag');
      expect(away.find(({ id }) => id === 'sell')?.reason).toBeDefined();
      expect(away.find(({ id }) => id === 'stash')?.reason).toBe('act.needStash');
      expect(away.find(({ id }) => id === 'examine')?.reason).toBeUndefined();
    }
    const ram = bagEntries(story, 'bag').find(({ def }) => def === 'ram');
    const near = ram === undefined ? [] : actionsFor(story, ram, EVERYWHERE, 'bag');
    expect(near.find(({ id }) => id === 'sell')?.reason).toBeUndefined();
    expect(near.find(({ id }) => id === 'repair')?.reason).toBe('act.repair.capacitors');
  });

  it('sprzedaż rozlicza się raz i chroni jedyne rzeczy', () => {
    const story = newStory();
    const { store } = story.bin;
    const cables = createItem(store, 'cables', BAG, { n: 2 });
    const price = priceOf(store, cables);
    expect(sell(story, cables)).toBe(price);
    expect(sell(story, cables)).toBe(price);
    expect(sell(story, cables)).toBe(0);
    expect(story.bits).toBe(2 * price);
    expect(story.bin.traded).toBe(2 * price);
    const wing = createItem(store, 'owlWingL', BAG);
    expect(sell(story, wing)).toBe(0);
    expect(store.all[wing]).toBeDefined();
  });

  it('ostatnia pamięć do sowy nie jest na sprzedaż, dopóki sowa jej potrzebuje', () => {
    const story = newStory();
    const { store, owl } = story.bin;
    createItem(store, 'owlBody', { in: 'bench' }, { missing: ['ram', 'disk', 'wingL', 'wingR'] });
    const ram = createItem(store, 'ram', BAG);
    expect(sell(story, ram)).toBeGreaterThan(0);
    owl.stage = 'found';
    const last = createItem(store, 'ram', BAG);
    expect(sell(story, last)).toBe(0);
    const spare = moveItem(store, createItem(store, 'ram', { in: 'tray' }), BAG);
    expect(sell(story, spare)).toBeGreaterThan(0);
  });

  it('rozebranie i sprzedaż części nie przebija ceny sprawnego urządzenia o krocie', () => {
    for (const kind of DEVICE_KINDS) {
      const store = newStore();
      const uid = createItem(store, kind, BAG);
      const whole = priceOf(store, uid);
      expect(whole, kind).toBe(ITEM_DEFS[kind].price);
      expect(whole).toBeGreaterThan(0);
    }
  });

  it('naprawa zużywa jedną część i nie naprawia się samą sobą', () => {
    const story = newStory();
    const { store } = story.bin;
    const broken = createItem(store, 'cpu', BAG, { wear: WEAR.broken });
    expect(repairItem(story, broken)).toBeUndefined();
    createItem(store, 'capacitors', { in: 'stash' });
    const fixed = repairItem(story, broken) ?? '';
    expect(store.all[fixed]?.wear).toBe(WEAR.good);
    expect(itemsIn(store, 'stash')).toHaveLength(0);
    expect(knownUses(story.bin, 'capacitors')).toContain('repair');
  });
});

describe('schematy i wiedza', () => {
  it('przepis wymaga wszystkich fragmentów i całego zestawu części', () => {
    const { bin } = newStory();
    createItem(bin.store, 'schemPowerbankA', BAG);
    expect(completeRecipes(bin)).toEqual([]);
    createItem(bin.store, 'schemPowerbankB', { in: 'stash' });
    expect(completeRecipes(bin)).toEqual(['powerbank']);
    expect(learnRecipe(bin, 'powerbank')).toBe(true);
    expect(learnRecipe(bin, 'powerbank')).toBe(false);
    const recipe = RECIPES.powerbank;
    createItem(bin.store, 'laptopBattery', BAG);
    createItem(bin.store, 'controlBoard', { in: 'stash' });
    createItem(bin.store, 'cables', BAG);
    expect(spend(bin.store, recipe)).toBe(false);
    expect(itemsIn(bin.store, 'bag').some(([, { def }]) => def === 'laptopBattery')).toBe(true);
    createItem(bin.store, 'capacitors', BAG, { wear: WEAR.broken });
    expect(stockFor(bin.store, recipe)[2]).toMatchObject({ bag: 0, broken: 1, isEnough: false });
    createItem(bin.store, 'capacitors', BAG);
    expect(spend(bin.store, recipe)).toBe(true);
    expect(bin.store.all).not.toHaveProperty('laptopBattery');
    expect(itemsIn(bin.store, 'stash').some(([, { def }]) => def === 'controlBoard')).toBe(false);
  });

  it('składniki wszystkich przepisów da się odzyskać z urządzeń albo ze stert', () => {
    const parts = new Set([
      ...DEVICE_KINDS.flatMap((kind) => partsOf(kind)),
      ...SEARCH_SPOTS.flatMap(({ first }) => first.flatMap((id) => [id, ...partsOf(id)])),
    ]);
    for (const id of RECIPE_IDS) {
      for (const { any } of RECIPES[id].needs) {
        expect(any.some((def) => parts.has(def)), `${id} ${any.join()}`).toBe(true);
      }
    }
  });

  it('wpis w dzienniku rośnie stopniowo, nie zdradza przepisu i zostaje po sprzedaży', () => {
    const story = newStory();
    const { bin } = story;
    const subject = () => journalSubjects(story).filter(({ id }) => id === 'item-ram');
    expect(subject()).toHaveLength(0);
    const ram = createItem(bin.store, 'ram', BAG);
    learnItem(bin, 'ram', 1);
    expect(subject()[0]?.salvage).toEqual({ owned: 1, uses: [] });
    learnItem(bin, 'ram', 2);
    learnItem(bin, 'ram', 1);
    expect(bin.known.ram?.level).toBe(2);
    bin.owl.stage = 'diagnosed';
    expect(subject()[0]?.salvage?.uses).toEqual(['owl']);
    bin.owl.stage = 'complete';
    sell(story, ram);
    expect(subject()).toHaveLength(1);
    expect(subject()[0]?.salvage).toEqual({ owned: 0, uses: ['owl'] });
    learnItem(bin, 'pulseCore', 2);
    expect(knownUses(bin, 'pulseCore')).toEqual([]);
    learnRecipe(bin, 'emp');
    expect(knownUses(bin, 'pulseCore')).toEqual(['emp']);
  });
});

describe('migracja zapisu', () => {
  it('stary zapis dostaje pusty stan odzysku i zachowuje całą resztę', () => {
    const story = newStory(() => 0.2);
    Object.assign(story, {
      talkedMol: true, bits: 77, health: 55, batteries: 3, batteriesTaken: [1], catsHome: ['CAT_02'],
      journal: ['meow'], homeLightsOff: ['radio'], hasBook: true, knowsPanel: true, escaped: true,
      sheetsTaken: [0, 2], bitsFound: ['ramp'], pix: { x: 1, z: 2, yaw: 3 },
    });
    const old = JSON.parse(JSON.stringify(story)) as Record<string, unknown>;
    Reflect.deleteProperty(old, 'bin');
    const loaded = parseStory(JSON.stringify(old));
    expect(loaded).toMatchObject({ ...old, journal: expect.arrayContaining(['meow']) as string[] });
    // Dochodzą tylko trzy stałe urządzenia: terminal, wnęka Strażnika i biodra Patcha.
    const { store, ...rest } = loaded?.bin ?? newBin();
    expect({ ...rest, store: newBin().store }).toEqual(newBin());
    expect(itemsIn(store, 'site').map(([, { def }]) => def)).toEqual(['terminal', 'vaultBay', 'molHips']);
    expect(Object.values(store.all).every(({ at }) => at.in === 'site' || at.in === 'device')).toBe(true);
  });

  it('uszkodzone pole odzysku nie kasuje postępu', () => {
    const story = { ...newStory(), bits: 12, bin: { clock: 'x', store: { all: { i1: 5 } }, owl: null } };
    const loaded = parseStory(JSON.stringify(story));
    expect(loaded?.bits).toBe(12);
    expect(loaded?.bin.clock).toBe(0);
  });

  it('pełny stan przechodzi przez zapis bez zmian', () => {
    const bin = newBin();
    const pc = createItem(bin.store, 'pc', { in: 'bench' });
    takeOff(bin.store, pc, 'panelScrews');
    // Zdjęte śrubki z tacki trafiają do plecaka, gdy Pix wstaje od stołu.
    for (const [uid] of itemsIn(bin.store, 'tray')) {
      moveItem(bin.store, uid, BAG);
    }
    learnItem(bin, 'pc', 3);
    learnRecipe(bin, 'emp');
    bin.powerbank = { isOn: true, charge: 40 };
    bin.owl = { stage: 'awake', isActive: true, hasHint: true };
    expect(parseBin(JSON.parse(JSON.stringify(bin)))).toEqual(bin);
  });
});

describe('zrzuty', () => {
  const open = { clearance: () => 5, isIndoors: () => false, exits: [], busy: [] };

  it('nie spadają na Pixa, przy wejściach, na zadania ani pod dach', () => {
    const random = createRandom(3);
    const pix = { x: 0, z: 0 };
    for (let i = 0; i < 40; i++) {
      const place = chooseDropPlace(pix, open, random);
      const distance = Math.hypot(place?.x ?? 0, place?.z ?? 0);
      expect(distance).toBeGreaterThanOrEqual(DROPS.near);
      expect(distance).toBeLessThanOrEqual(DROPS.far);
    }
    expect(isDropPlace({ x: 5, z: 0 }, { ...open, exits: [pix] })).toBe(false);
    expect(isDropPlace({ x: 2, z: 0 }, { ...open, busy: [pix] })).toBe(false);
    expect(isDropPlace({ x: 20, z: 0 }, { ...open, isIndoors: () => true })).toBe(false);
    expect(isDropPlace({ x: 20, z: 0 }, { ...open, clearance: () => 1 })).toBe(false);
  });

  it('czekają, gdy na ziemi zalega dużo złomu, a rzeczy gracza się nie liczą', () => {
    const bin = newBin();
    bin.clock = 1000;
    expect(isDropDue(bin)).toBe(true);
    for (let i = 0; i < 20; i++) {
      createItem(bin.store, 'pc', { in: 'world', x: i, z: 0, yaw: 0 });
    }
    expect(isDropDue(bin)).toBe(true);
    for (let i = 0; i < DROPS.mostLying; i++) {
      createItem(bin.store, 'radio', { in: 'world', x: i, z: 0, yaw: 0, drop: 1 });
    }
    expect(isDropDue(bin)).toBe(false);
  });

  it('brakujące części do znanego schematu spadają na pewno', () => {
    const bin = newBin();
    bin.loot = SEARCH_SPOTS.map(({ id }) => id);
    learnRecipe(bin, 'emp');
    expect(missingParts(bin)).toEqual(expect.arrayContaining(['pulseCore', 'powerModule', 'pulseStabilizer', 'cables', 'empCasing', 'cell']));
    expect(dropContents(bin, createRandom(1)).slice(0, 2)).toEqual(missingParts(bin).slice(0, 2));
    createItem(bin.store, 'pulseCore', BAG);
    expect(missingParts(bin)).not.toContain('pulseCore');
    // Nieprzeszukane sterty też są pewnym źródłem.
    bin.loot = [];
    expect(missingParts(bin)).toEqual([]);
  });

  it('pierwsze łupy wystarczają na wszystkie konstrukcje i całą sowę', () => {
    const all = SEARCH_SPOTS.flatMap(({ first }) => first.flatMap((id) => [id, ...partsOf(id)]));
    const found = new Set<ItemId>([...all, ...FIXED_FINDS.map(({ item }) => item)]);
    for (const id of RECIPE_IDS) {
      expect(RECIPES[id].schematics.every((part) => found.has(part)), id).toBe(true);
      for (const { any } of RECIPES[id].needs) {
        expect(any.some((def) => found.has(def)), `${id} ${any.join()}`).toBe(true);
      }
    }
    for (const id of ['owlBody', 'owlWingL', 'owlWingR', 'ram', 'ssd'] as const) {
      expect(found.has(id), id).toBe(true);
    }
    expect(new Set(SEARCH_SPOTS.map(({ id }) => id)).size).toBe(SEARCH_SPOTS.length);
  });

  it('przeszukane miejsce jest puste, a po czasie znów ma zwykły złom', () => {
    const bin = newBin();
    const [spot] = SEARCH_SPOTS;
    if (spot === undefined) {
      throw new Error('Nie ma miejsc.');
    }
    const random = createRandom(2);
    expect(contentsOf(bin, spot, random)).toBe(spot.first);
    bin.loot.push(spot.id);
    bin.searched[spot.id] = bin.clock;
    expect(contentsOf(bin, spot, random)).toEqual([]);
    bin.clock += REFILL + 1;
    expect(contentsOf(bin, spot, random)).toHaveLength(1);
  });
});

describe('zaszyfrowany dysk', () => {
  it('jest bezużyteczny, dopóki komputer go nie odszyfruje, a potem działa jak zwykły', () => {
    const { bin } = newStory();
    expect(sealedDisk(bin)).toBeUndefined();
    const disk = createItem(bin.store, 'sealedDisk', BAG);
    const body = createItem(bin.store, 'owlBody', { in: 'bench' }, { missing: ['ram', 'disk', 'wingL', 'wingR'] });
    takeOff(bin.store, body, 'hatchLatch');
    takeOff(bin.store, body, 'hatch');
    const slot = workSteps(bin.store, body).find(({ path }) => path === 'disk');
    if (slot === undefined) {
      throw new Error('Sowa nie ma miejsca na dysk.');
    }
    expect(candidates(bin.store, slot)).toEqual([]);
    expect(sealedDisk(bin)).toBe(disk);
    expect(decryptDisk(bin, disk)).toBe(true);
    expect(decryptDisk(bin, disk)).toBe(false);
    expect(bin.store.all[disk]).toMatchObject({ def: 'openDisk', at: BAG });
    expect(sealedDisk(bin)).toBeUndefined();
    expect(candidates(bin.store, slot)).toEqual([disk]);
  });

  it('każdy dysk zostaje osobnym egzemplarzem, a zapis pamięta odszyfrowanie', () => {
    const story = newStory();
    const first = createItem(story.bin.store, 'sealedDisk', BAG);
    createItem(story.bin.store, 'sealedDisk', { in: 'stash' });
    decryptDisk(story.bin, first);
    const loaded = parseStory(JSON.stringify(story));
    const disks = Object.values(loaded?.bin.store.all ?? {}).filter(({ def }) => def.endsWith('Disk'));
    expect(disks.map(({ def }) => def)).toEqual(['openDisk', 'sealedDisk']);
  });
});

describe('skrzynia z elektroniką', () => {
  it('trafia się w zrzutach, ale nie w stertach, i najwyżej jedna naraz', () => {
    const random = createRandom(8);
    const drops = Array.from({ length: 200 }, () => dropContents(newBin(), random));
    const count = drops.filter((items) => items.includes('crate')).length;
    expect(count).toBeGreaterThan(40);
    expect(count).toBeLessThan(110);
    expect(drops.every((items) => items.filter((id) => id === 'crate').length <= 1)).toBe(true);
    expect(JUNK.some(([id]) => id === 'crate')).toBe(false);
  });

  it('ma w środku kilka różnych części elektronicznych, a otwarta zostaje otwarta po wczytaniu', () => {
    const random = createRandom(5);
    for (let i = 0; i < 50; i++) {
      const items = crateContents(random);
      expect(items.length).toBeGreaterThanOrEqual(2);
      expect(items.length).toBeLessThanOrEqual(4);
      expect(new Set(items).size).toBe(items.length);
    }
    const story = newStory();
    const uid = createItem(story.bin.store, 'crate', { in: 'world', x: 1, z: 2, yaw: 0, drop: 1 });
    Object.assign(story.bin.store.all[uid] ?? {}, { isOpen: true });
    expect(parseStory(JSON.stringify(story))?.bin.store.all[uid]?.isOpen).toBe(true);
  });
});
