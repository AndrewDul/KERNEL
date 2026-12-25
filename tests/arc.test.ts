import { describe, expect, it } from 'vitest';
import { CALCULATOR_REWARD, playPuzzle, PUZZLE } from '../src/game/devices/calculatorPuzzle.js';
import { DeviceDesk, newLedger } from '../src/game/devices/ledger.js';
import { hitsLeft, RADIO } from '../src/game/bin/radio.js';
import { newBin } from '../src/game/items/binState.js';
import { completeRecipes, learnRecipe } from '../src/game/items/knowledge.js';
import { createItem, itemInSlot, itemsIn, moveItem, WEAR, type ItemStore } from '../src/game/items/store.js';
import type { ItemId } from '../src/game/items/defs.js';
import { MedusaBrain, PURSUIT } from '../src/game/npc/medusaBrain.js';
import { createRandom } from '../src/game/random.js';
import { missingParts } from '../src/game/salvage/loot.js';
import { FIXED_FINDS, SEARCH_SPOTS } from '../src/game/salvage/spots.js';
import { candidates, diagnose, putOn, takeOff, workSteps } from '../src/game/salvage/work.js';
import {
  CELL_COUNT,
  cellsIn,
  ensureSites,
  isEmpWhole,
  isPackReady,
  newArc,
  parseArc,
  printerStep,
  siteItem,
  vaultStep,
} from '../src/game/story/arc.js';
import { hasAllLegParts, hipState, isHalfway, legStock } from '../src/game/story/legsScene.js';
import { quests } from '../src/game/story/quests.js';
import { SCAN_ROWS, SOCKETS } from '../src/game/story/scan.js';
import { newStory, parseStory, type StoryState } from '../src/game/story/state.js';
import { pl } from '../src/i18n/pl.js';
import { isInside } from '../src/game/layout.js';
import { HALL, ROOM } from '../src/game/office/wing.js';

const BAG = { in: 'bag' } as const;
const reload = (story: StoryState): StoryState => {
  const loaded = parseStory(JSON.stringify(story));
  if (loaded === undefined) {
    throw new Error('Zapis się nie wczytał.');
  }
  return loaded;
};
/** Zapis sprzed tych wątków: bez pola `arc`, ze starymi polami. */
const oldSave = (changes: object): string => {
  const old = JSON.parse(JSON.stringify(newStory(() => 0.4))) as Record<string, unknown>;
  Reflect.deleteProperty(old, 'arc');
  return JSON.stringify({ ...old, blocksTaken: [], blocksPlaced: [], carriedBlock: null, ...changes });
};
const count = (store: ItemStore, def: ItemId): number =>
  Object.values(store.all).reduce((sum, item) => sum + (item.def === def ? item.n : 0), 0);
const site = (story: StoryState, id: 'terminal' | 'vaultBay' | 'molHips'): string => {
  ensureSites(story.bin.store, story.arc);
  return siteItem(story.bin.store, id) ?? '';
};

describe('drukarka', () => {
  const base = { printerQuest: true, sheetsGiven: true, sheets: 3 };

  it('każdy etap wynika ze stanu, więc przerwanie niczego nie gubi', () => {
    const arc = newArc();
    expect(printerStep(arc, { printerQuest: false, sheetsGiven: false, sheets: 0 })).toBe('ask');
    expect(printerStep(arc, { ...base, sheetsGiven: false, sheets: 2 })).toBe('collect');
    expect(printerStep(arc, { ...base, sheetsGiven: false })).toBe('give');
    arc.spare = 'kept';
    expect(printerStep(arc, base)).toBe('print');
    arc.docs = ['empPlan'];
    expect(printerStep(arc, base)).toBe('print');
    arc.docs = ['mountainMap', 'empPlan'];
    expect(printerStep(arc, base)).toBe('idle');
    arc.shock = 'felt';
    expect(printerStep(arc, base)).toBe('tell');
    arc.spare = 'stuck';
    expect(printerStep(arc, base)).toBe('ink');
    arc.ink.isGiven = true;
    expect(printerStep(arc, base)).toBe('finish');
    arc.spare = 'used';
    arc.docs.push('focusPlan');
    expect(printerStep(arc, base)).toBe('room');
    arc.room.isTold = true;
    expect(printerStep(arc, base)).toBe('done');
  });

  it('planów EMP i modułu nie da się poznać bez kartki', () => {
    const bin = newBin();
    createItem(bin.store, 'schemPowerbankA', BAG);
    expect(completeRecipes(bin)).toEqual([]);
  });
});

describe('gabinet i skan', () => {
  it('terminal wymaga wymiany pięciu części i czterech śrubek', () => {
    const story = newStory();
    const { store } = story.bin;
    const uid = site(story, 'terminal');
    const { broken, loose } = diagnose(store, uid);
    expect(broken.filter((path) => !path.includes('/')).sort()).toEqual(['board', 'ram', 'sink', 'wireA', 'wireB']);
    expect(loose).toContain('boardScrews');
    for (const path of ['doorLatch', 'door', 'wireA', 'wireB', 'ramClips', 'ram', 'sinkClips', 'sink', 'board']) {
      takeOff(store, uid, path);
    }
    for (const def of ['ram', 'cooler', 'motherboard', 'cables', 'harness'] as const) {
      createItem(store, def, BAG);
    }
    putOn(store, uid, 'board');
    expect(() => {
      putOn(store, uid, 'boardScrews');
    }).toThrow();
    createItem(store, 'screws', BAG, { n: 4 });
    for (const path of ['boardScrews', 'sink', 'sinkClips', 'ram', 'ramClips', 'wireA', 'wireB', 'door', 'doorLatch']) {
      putOn(store, uid, path);
    }
    expect(diagnose(store, uid).works).toBe(true);
  });

  it('raport ma stałą kolejność, sześć pustych gniazd i dokładne ostatnie zdanie', () => {
    expect(SCAN_ROWS.map(({ name, state }) => `${pl[name]} — ${pl[state]}`)).toEqual([
      'Procesor — sprawny',
      'Pamięć operacyjna — sprawna',
      'Układ zasilania — sprawny',
      'Układ ruchu — sprawny',
      'Interfejs zewnętrzny — nierozpoznany',
      'Pamięć długotrwała — brak',
    ]);
    expect(SOCKETS).toEqual(['01', '02', '03', '04', '05', '06']);
    expect(pl['scan.last']).toBe('Nie wykryto uszkodzeń mechanicznych złączy pamięci.');
  });

  it('misja pamięci pojawia się raz, dopiero po rozmowie z Patchem, i zostaje po rozdziale', () => {
    const story = newStory();
    const memory = (): number => quests(story).filter(({ id }) => id === 'memory').length;
    story.arc.scan = 'done';
    expect(memory()).toBe(0);
    story.arc.scan = 'talked';
    expect(memory()).toBe(1);
    Object.assign(story, { returned: true, escaped: true });
    const quest = quests(reload(story)).find(({ id }) => id === 'memory');
    expect(quest).toMatchObject({ kind: 'main', isDone: false });
    expect(quest?.tasks[0]?.progress).toEqual({ n: 0, total: 6 });
  });

  it('korytarz i gabinet mają ciągłą podłogę', () => {
    // Korytarz kończy się dokładnie tam, gdzie zaczyna się gabinet, i mieści się w jego ścianie.
    expect(HALL.maxZ).toBe(ROOM.minZ);
    expect(HALL.minX).toBeGreaterThanOrEqual(ROOM.minX);
    expect(HALL.maxX).toBeLessThan(ROOM.maxX);
    expect(HALL.maxZ - HALL.minZ).toBeGreaterThan(25);
    expect(isInside(ROOM, 51, 51, 0)).toBe(true);
  });
});

describe('VAULT-07', () => {
  /** Wyjmuje akumulator z wnęki, tak jak robi to Pix. */
  const openBay = (story: StoryState): { bay: string; pack: string } => {
    const { store } = story.bin;
    const bay = site(story, 'vaultBay');
    for (const path of ['bayScrews', 'bayDoor', 'bayLatch']) {
      takeOff(store, bay, path);
    }
    return { bay, pack: moveItem(store, takeOff(store, bay, 'pack') ?? '', { in: 'bench' }) };
  };

  it('prowadzi od oględzin przez ogniwa i ładowanie do rozmowy', () => {
    const story = newStory();
    const { arc } = story;
    const { store } = story.bin;
    site(story, 'vaultBay');
    expect(vaultStep(arc, store)).toBe('examine');
    arc.vault.isExamined = true;
    expect(vaultStep(arc, store)).toBe('rebuild');
    const { bay, pack } = openBay(story);
    expect(cellsIn(store, pack)).toBe(0);
    const inner = workSteps(store, pack);
    const parts = inner.filter(({ step }) => step.id.startsWith('cell') || ['bms', 'wireA', 'wireB'].includes(step.id));
    expect(parts.filter(({ step }) => step.id.startsWith('cell'))).toHaveLength(CELL_COUNT);
    for (const path of ['packLatch', 'packLid', 'bmsPlug', 'bms', 'wireA', 'wireB', ...Array.from({ length: 8 }, (_, i) => `cell${String(i + 1)}`)]) {
      takeOff(store, pack, path);
    }
    createItem(store, 'cell', BAG, { n: 8 });
    createItem(store, 'bms', BAG);
    createItem(store, 'cables', BAG, { n: 2 });
    for (const path of [...Array.from({ length: 8 }, (_, i) => `cell${String(i + 1)}`), 'wireA', 'wireB', 'bms', 'bmsPlug', 'packLid', 'packLatch']) {
      putOn(store, pack, path);
    }
    expect(isPackReady(store, pack)).toBe(true);
    expect(vaultStep(arc, store)).toBe('charge');
    arc.vault.charge = 100;
    expect(vaultStep(arc, store)).toBe('mount');
    moveItem(store, pack, BAG);
    for (const path of ['pack', 'bayLatch', 'bayDoor', 'bayScrews']) {
      putOn(store, bay, path);
    }
    expect(vaultStep(arc, store)).toBe('talk');
    expect(reload(story).arc.vault.charge).toBe(100);
  });

  it('mocniejszy pakiet ma pierwszeństwo przed zwykłym, a w Koszu nie leży nigdzie', () => {
    const story = newStory();
    const { store } = story.bin;
    const { bay, pack } = openBay(story);
    moveItem(store, pack, BAG);
    const strong = createItem(store, 'strongPack', BAG);
    const slot = workSteps(store, bay).find(({ path }) => path === 'pack');
    expect(slot === undefined ? [] : candidates(store, slot)[0]).toBe(strong);
    const finds = [...SEARCH_SPOTS.flatMap(({ first }) => first), ...FIXED_FINDS.map(({ item }) => item)];
    expect(finds).not.toContain('strongPack');
    expect(finds).not.toContain('empFocus');
    expect(finds.some((id) => id.startsWith('schemEmp'))).toBe(false);
  });

  it('zrzut dosyła pakiet, gdy w całym Koszu brakuje ogniw', () => {
    const story = newStory();
    const { bin, arc } = story;
    ensureSites(bin.store, arc);
    bin.loot = SEARCH_SPOTS.map(({ id }) => id);
    arc.vault.isExamined = true;
    expect(missingParts(bin, arc)).toContain('industrialPack');
    createItem(bin.store, 'cell', BAG, { n: 8 });
    expect(missingParts(bin, arc)).not.toContain('industrialPack');
  });
});

describe('nogi Patcha', () => {
  const stocked = (): { story: StoryState; hips: string } => {
    const story = newStory();
    const hips = site(story, 'molHips');
    for (const def of ['molLegL', 'molLegR'] as const) {
      createItem(story.bin.store, def, BAG);
    }
    for (const def of ['servo', 'legAdapter', 'cables'] as const) {
      createItem(story.bin.store, def, BAG, { n: 2 });
    }
    return { story, hips };
  };
  const swap = (store: ItemStore, hips: string, side: 'L' | 'R'): void => {
    for (const step of ['drive', 'bolts', 'wire', 'leg']) {
      takeOff(store, hips, step + side);
    }
    for (const step of ['adapter', 'servo', 'leg', 'bolts', 'wire', 'drive']) {
      putOn(store, hips, step + side);
    }
  };

  it('zakłada nową nogę zamiast starej i nie puszcza Patcha w połowie', () => {
    const { story, hips } = stocked();
    const { store } = story.bin;
    expect(hasAllLegParts(legStock(store, hips))).toBe(true);
    expect([hipState(store, hips, 'L'), hipState(store, hips, 'R')]).toEqual(['old', 'old']);
    expect(isHalfway(store, hips)).toBe(false);
    takeOff(store, hips, 'driveL');
    expect(isHalfway(store, hips)).toBe(true);
    putOn(store, hips, 'driveL');
    swap(store, hips, 'L');
    expect(store.all[itemInSlot(store, hips, 'legL') ?? '']?.def).toBe('molLegL');
    expect(isHalfway(store, hips)).toBe(true);
    // Zapis w połowie wymiany wraca dokładnie do tego samego miejsca.
    const half = reload(story);
    expect(isHalfway(half.bin.store, hips)).toBe(true);
    swap(half.bin.store, hips, 'R');
    expect(isHalfway(half.bin.store, hips)).toBe(false);
    expect(hipState(half.bin.store, hips, 'R')).toBe('new');
    expect([count(half.bin.store, 'molLegOldL'), count(half.bin.store, 'molLegOldR')]).toEqual([1, 1]);
  });

  it('części nóg leżą w stertach, po jednej na każdą stronę', () => {
    const finds = SEARCH_SPOTS.flatMap(({ first }) => first);
    expect(finds.filter((id) => id === 'legAdapter')).toHaveLength(2);
    expect(finds).toEqual(expect.arrayContaining(['molLegL', 'molLegR']));
  });
});

describe('stare zapisy', () => {
  it('bloki danych zamieniają się w ogniwa tylko raz', () => {
    const first = parseStory(oldSave({ talkedMol: true, blocksPlaced: [0, 1] }));
    expect(first).toBeDefined();
    const cells = (story: StoryState): number =>
      itemsIn(story.bin.store, 'stash').reduce((sum, [, { def, n }]) => sum + (def === 'cell' ? n : 0), 0);
    if (first === undefined) {
      return;
    }
    expect(cells(first)).toBe(4);
    const second = reload(first);
    expect(cells(second)).toBe(4);
    expect(reload(second)).toEqual(second);
  });

  it('obudzony Strażnik, oddany papier i skończony rozdział zostają', () => {
    const story = parseStory(
      oldSave({ talkedMol: true, frag1: true, frag2: true, containerOpen: true, hasModule: true, returned: true, escaped: true, printerQuest: true, sheetsTaken: [0, 1, 2], sheetsGiven: true, hasMap: true }),
    );
    expect(story?.arc.vault).toMatchObject({ isAwake: true, charge: 100 });
    expect(story?.arc).toMatchObject({ spare: 'kept', docs: [] });
    // Drukarka daje brakujące wydruki bez ponownej zapłaty.
    expect(printerStep(story?.arc ?? newArc(), { printerQuest: true, sheetsGiven: true, sheets: 0 })).toBe('print');
    expect(story).toMatchObject({ escaped: true, returned: true, hasMap: true });
  });

  it('posiadany EMP zostaje jeden, działa i nie wymaga nowego programu', () => {
    const old = newStory();
    createItem(old.bin.store, 'emp', BAG);
    learnRecipe(old.bin, 'emp');
    const raw = JSON.parse(JSON.stringify(old)) as { arc?: unknown; bin: { emp: Record<string, unknown> } };
    Reflect.deleteProperty(raw, 'arc');
    Reflect.deleteProperty(raw.bin.emp, 'isFlashed');
    const story = parseStory(JSON.stringify(raw));
    const store = story?.bin.store ?? newBin().store;
    const emps = Object.entries(store.all).filter(([, { def }]) => def === 'emp');
    expect(emps).toHaveLength(1);
    expect(isEmpWhole(store, emps[0]?.[0] ?? '')).toBe(true);
    expect(story?.bin.emp.isFlashed).toBe(true);
    expect(story?.arc.docs).toContain('empPlan');
  });

  it('uszkodzone pole wątków dostaje wartości nowej gry', () => {
    expect(parseArc(null)).toEqual(newArc());
    expect(parseArc({ docs: ['zla', 'empPlan'], vault: { charge: 900 }, memories: [9, 2, 2], mol: { order: 'x' } })).toMatchObject({
      docs: ['empPlan'],
      vault: { charge: 100 },
      memories: [2],
      mol: { order: 'follow' },
    });
  });
});

describe('radio i Medusy', () => {
  const senses = (x: number, z: number, isSeen = false) => ({
    x,
    z,
    seen: isSeen ? { x: 3, z: 0, vx: 1, vz: 0, distance: 3 } : undefined,
    hasArrived: false,
  });

  it('radio odrywa od pościgu, a po ciszy jednostka szuka Pixa po ostatnim tropie', () => {
    const brain = new MedusaBrain(createRandom(4));
    for (let i = 0; i < 20; i++) {
      brain.update(0.1, senses(0, 0, true));
    }
    expect(brain.mode).toBe('chase');
    expect(brain.lure('r', { x: 20, z: 0 }, 0.3, PURSUIT.chaseSpeed)).toBe(true);
    for (let i = 0; i < 5; i++) {
      brain.update(0.1, senses(0, 0, true));
    }
    expect(brain.mode).toBe('lured');
    expect(brain.update(0.1, senses(0, 0, true))).toMatchObject({ speed: PURSUIT.chaseSpeed });
    // Obok radia zawisa i strzela.
    expect(brain.update(0.1, senses(17, 0))?.speed).toBe(0);
    brain.unlure('inne');
    expect(brain.mode).toBe('lured');
    brain.unlure('r');
    expect(brain.mode).toBe('search');
  });

  it('jednostka z patrolu po ciszy wraca na trasę', () => {
    const brain = new MedusaBrain(createRandom(4));
    brain.lure('r', { x: 5, z: 0 }, 0, 2);
    brain.update(0.1, senses(0, 0));
    expect(brain.mode).toBe('lured');
    brain.unlure('r');
    expect(brain.mode).toBe('return');
  });

  it('wzmocniona obudowa wytrzymuje dwa razy więcej trafień', () => {
    const { store } = newBin();
    const uid = createItem(store, 'radio', BAG);
    expect(hitsLeft(store, uid)).toBe(RADIO.hits);
    const item = store.all[uid];
    if (item !== undefined) {
      item.mods = ['shell'];
      item.hits = 3;
    }
    expect(hitsLeft(store, uid)).toBe(RADIO.toughHits - 3);
  });
});

describe('zagadka kalkulatora', () => {
  const play = async (desk: DeviceDesk, answers: string[]): Promise<number> => {
    let batteries = 0;
    const queue = ['yes', ...answers];
    await playPuzzle({
      ui: { say: () => Promise.resolve(), ask: () => Promise.resolve(queue.shift() ?? 'leave') },
      think: () => Promise.resolve(),
      isSolved: () => desk.isRedeemed(CALCULATOR_REWARD.id),
      reward: () => {
        const isFirst = desk.redeem(CALCULATOR_REWARD.id);
        batteries += isFirst ? CALCULATOR_REWARD.batteries : 0;
        return isFirst;
      },
    });
    return batteries;
  };

  it('daje dokładnie pięć baterii i tylko raz', async () => {
    const ledger = newLedger();
    const right = PUZZLE.map((question) => question.right);
    expect(await play(new DeviceDesk(ledger, () => undefined), ['12', ...right])).toBe(5);
    const loaded = JSON.parse(JSON.stringify(ledger)) as typeof ledger;
    expect(await play(new DeviceDesk(loaded, () => undefined), right)).toBe(0);
  });

  it('przerwana rozmowa niczego nie daje ani nie zabiera', async () => {
    const desk = new DeviceDesk(newLedger(), () => undefined);
    expect(await play(desk, ['10', 'leave'])).toBe(0);
    expect(desk.isRedeemed(CALCULATOR_REWARD.id)).toBe(false);
  });
});

it('stałe urządzenia powstają raz, także po wielu wczytaniach', () => {
  let story = newStory();
  for (let i = 0; i < 3; i++) {
    story = reload(story);
  }
  expect(itemsIn(story.bin.store, 'site')).toHaveLength(3);
  expect(count(story.bin.store, 'vaultPack')).toBe(1);
  expect(Object.values(story.bin.store.all).every(({ wear }) => wear <= WEAR.broken)).toBe(true);
});
