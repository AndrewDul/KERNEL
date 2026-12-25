import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMP, empMode, targetProblem } from '../src/game/emp/empRules.js';
import { HEALTH, spendBattery } from '../src/game/health.js';
import { newBin } from '../src/game/items/binState.js';
import { actionsFor, bagEntries, NOWHERE } from '../src/game/items/bag.js';
import { createItem, itemInSlot, moveItem, removeItem } from '../src/game/items/store.js';
import { OWL, OwlFlight, OwlWatch, type OwlWorld, type PixState } from '../src/game/owl/owlFlight.js';
import { owlTurns, PERCHED } from '../src/game/owl/owlPose.js';
import { completeDiagnosis, isOwlComplete, owlHint, owlParts, OWL_PARTS, refreshOwlStage } from '../src/game/owl/owlRules.js';
import { putOn, takeOff } from '../src/game/salvage/work.js';
import { currentObjective, quests } from '../src/game/story/quests.js';
import { newStory, parseStory } from '../src/game/story/state.js';

const BAG = { in: 'bag' } as const;
const MISSING = { missing: ['ram', 'disk', 'wingL', 'wingR'] };

describe('zadanie z sową', () => {
  const start = (): { bin: ReturnType<typeof newBin>; body: string } => {
    const bin = newBin();
    const body = createItem(bin.store, 'owlBody', { in: 'bench' }, MISSING);
    bin.owl.stage = 'found';
    return { bin, body };
  };

  it('uszkodzona sowa nie ma czterech części, a diagnostyka daje program tylko raz', () => {
    const { bin } = start();
    expect(owlParts(bin)).toEqual({ ram: false, disk: false, wingL: false, wingR: false });
    expect(completeDiagnosis(bin)).toBe(true);
    expect(completeDiagnosis(bin)).toBe(false);
    expect(Object.values(bin.store.all).filter(({ def }) => def === 'owlFirmware')).toHaveLength(1);
  });

  it('pasują też części z rozebranego sprzętu: pamięć z laptopa i zwykły dysk', () => {
    const { bin, body } = start();
    completeDiagnosis(bin);
    const parts = { ram: 'sodimm', disk: 'hdd', wingL: 'owlWingL', wingR: 'owlWingR' } as const;
    takeOff(bin.store, body, 'hatchLatch');
    takeOff(bin.store, body, 'hatch');
    for (const part of OWL_PARTS) {
      putOn(bin.store, body, part, createItem(bin.store, parts[part], BAG));
      for (const step of { ram: ['ramClip'], disk: ['diskClip'], wingL: ['wingBoltL'], wingR: ['wingBoltR'] }[part]) {
        putOn(bin.store, body, step);
      }
    }
    expect(isOwlComplete(bin)).toBe(false);
    putOn(bin.store, body, 'hatch');
    putOn(bin.store, body, 'hatchLatch');
    expect(isOwlComplete(bin)).toBe(true);
    expect(refreshOwlStage(bin)).toBe('completed');
    bin.owl.stage = 'flashed';
    takeOff(bin.store, body, 'wingBoltL');
    takeOff(bin.store, body, 'wingL');
    expect(refreshOwlStage(bin)).toBe('broken');
    expect(bin.owl.stage).toBe('diagnosed');
  });

  it('wskazówka prowadzi do części, której Pix jeszcze nie ma', () => {
    const { bin, body } = start();
    expect(owlHint(bin)).toBeUndefined();
    completeDiagnosis(bin);
    expect(owlHint(bin)?.part).toBe('wingR');
    // Znalezione wcześniej prawe skrzydło nie jest już celem.
    const wing = createItem(bin.store, 'owlWingR', BAG);
    expect(owlHint(bin)?.part).toBe('wingL');
    putOn(bin.store, body, 'wingR', wing);
    createItem(bin.store, 'owlWingL', { in: 'stash' });
    expect(owlHint(bin)?.part).toBe('disk');
  });

  it('dziennik misji pokazuje postęp i nie zmienia głównego celu', () => {
    const story = newStory();
    const goal = currentObjective(story);
    story.bin.owl.stage = 'found';
    createItem(story.bin.store, 'owlBody', { in: 'hands' }, MISSING);
    const owl = (): string[] =>
      quests(story).find(({ id }) => id === 'owl')?.tasks.filter(({ isDone }) => isDone).map(({ key }) => key) ?? [];
    expect(owl()).toEqual([]);
    completeDiagnosis(story.bin);
    expect(owl()).toEqual(['task.owlCarry', 'task.owlDiagnose']);
    story.bin.owl.stage = 'awake';
    expect(quests(story).find(({ id }) => id === 'owl')?.isDone).toBe(true);
    expect(currentObjective(story)).toEqual(goal);
  });

  it('zapis pamięta etap i aktywność sowy', () => {
    const story = newStory();
    Object.assign(story.bin.owl, { stage: 'awake', isActive: true, hasHint: true });
    expect(parseStory(JSON.stringify(story))?.bin.owl).toEqual({ stage: 'awake', isActive: true, hasHint: true });
  });
});

describe('lot sowy', () => {
  const flat = (over: Partial<OwlWorld> = {}): OwlWorld => ({
    floorAt: () => 0,
    surfaceAt: () => 0,
    isIndoors: () => false,
    behindPix: () => ({ x: 0, z: 0 }),
    landing: ({ x, z }) => ({ x, z }),
    ...over,
  });
  const pixAt = (x: number, z: number, speed = 0): PixState => ({ x, y: 0, z, yaw: 0, speed });
  const fly = (owl: OwlFlight, pix: PixState, seconds: number, threat?: { x: number; z: number }): void => {
    for (let time = 0; time < seconds; time += 1 / 60) {
      owl.update(1 / 60, pix, threat);
    }
  };

  it('dogania Pixa, siada przy nim po chwili i wzbija się, gdy odejdzie', () => {
    const owl = new OwlFlight(flat());
    owl.call(pixAt(20, 20));
    fly(owl, pixAt(20, 20, 2), 5);
    expect(Math.hypot(owl.x - 20, owl.z - 20)).toBeLessThan(3);
    expect(owl.y).toBeGreaterThan(1.5);
    fly(owl, pixAt(20, 20), 12);
    expect(owl.mode).toBe('perch');
    expect(owl.y).toBe(0);
    expect(owl.pose.fold).toBeGreaterThan(0.95);
    fly(owl, pixAt(26, 20, 2), 2);
    expect(owl.mode).toBe('follow');
    expect(owl.pose.fold).toBeLessThan(0.1);
  });

  it('przelatuje nad stertą, a nie przez nią', () => {
    const wall = (x: number): number => (x > 4 && x < 6 ? 4 : 0);
    const owl = new OwlFlight(flat({ surfaceAt: wall }));
    owl.call(pixAt(0, 0));
    fly(owl, pixAt(0, 0, 2), 4);
    let lowest = Infinity;
    for (let time = 0; time < 6; time += 1 / 60) {
      owl.update(1 / 60, pixAt(11, 0, 2));
      if (owl.x > 4.2 && owl.x < 5.8) {
        lowest = Math.min(lowest, owl.y);
      }
    }
    expect(lowest).toBeGreaterThan(4);
    expect(Math.abs(owl.x - 11)).toBeLessThan(3);
  });

  it('pod dachem leci śladem Pixa nisko nad podłogą', () => {
    const owl = new OwlFlight(flat({ isIndoors: () => true, behindPix: () => ({ x: 3, z: 3 }), surfaceAt: () => 9 }));
    owl.call(pixAt(4, 4));
    fly(owl, pixAt(4, 4, 1), 5);
    expect(Math.hypot(owl.x - 3, owl.z - 3)).toBeLessThan(0.6);
    expect(owl.y).toBeLessThan(2.3);
  });

  it('odesłana wraca do domu, a przy zagrożeniu nie siada', () => {
    const owl = new OwlFlight(flat());
    owl.perch = { x: -40, y: 1.9, z: -58, yaw: 0 };
    owl.call(pixAt(0, 0));
    fly(owl, pixAt(0, 0), 15, { x: 5, z: 0 });
    expect(owl.mode).toBe('follow');
    owl.dismiss();
    fly(owl, pixAt(0, 0), 4);
    expect(owl.mode).toBe('home');
    expect(owl.x).toBe(-40);
  });

  it('widzi Medusy tylko w zasięgu, a po odwołaniu znaczniki bledną i znikają', () => {
    const watch = new OwlWatch();
    const units = [
      { x: 5, y: 4, z: 0 },
      { x: OWL.sight + 10, y: 4, z: 0 },
    ];
    watch.update(0.1, { x: 0, z: 0 }, units);
    expect(watch.spotted).toHaveLength(1);
    expect(watch.threatTo({ x: 0, z: 0 })).toMatchObject({ x: 5 });
    // Bez sowy zostaje ostatnie potwierdzone miejsce, a nie bieżące.
    watch.update(2, undefined, [{ x: 50, y: 4, z: 0 }]);
    expect(watch.spotted[0]).toMatchObject({ x: 5 });
    expect(watch.spotted[0]?.fade).toBeLessThan(0.7);
    watch.update(OWL.memory, undefined, units);
    expect(watch.spotted).toEqual([]);
  });

  it('złożone i rozłożone skrzydła są lustrzane', () => {
    const turns = new Map(owlTurns(PERCHED).map(({ bone, turn }) => [bone, turn]));
    for (const bone of ['Wing', 'Fore', 'P0', 'S6']) {
      const left = turns.get(`${bone}_L`);
      const right = turns.get(`${bone}_R`);
      expect(right?.x).toBeCloseTo(left?.x ?? NaN);
      expect(right?.y).toBeCloseTo(-(left?.y ?? NaN));
      expect(right?.z).toBeCloseTo(-(left?.z ?? NaN));
      expect(right?.w).toBeCloseTo(left?.w ?? NaN);
    }
  });
});

describe('EMP', () => {
  it('moduł skupiający zmienia tryb, a jego zdjęcie przywraca impuls', () => {
    const { store } = newBin();
    const emp = createItem(store, 'emp', BAG, { missing: ['focus'] });
    expect(empMode(store, emp)).toBe('pulse');
    putOn(store, emp, 'focus', createItem(store, 'empFocus', BAG));
    expect(empMode(store, emp)).toBe('beam');
    expect(itemInSlot(store, emp, 'focus')).toBeDefined();
  });

  it('nieważny cel ma konkretny powód', () => {
    const near = { distance: 5, isBlocked: false, isStunned: false };
    expect(targetProblem(near, 0)).toBeUndefined();
    expect(targetProblem(near, 2)).toBe('emp.charging');
    expect(targetProblem({ ...near, isStunned: true }, 0)).toBe('emp.stunned');
    expect(targetProblem({ ...near, distance: EMP.beam.range + 1 }, 0)).toBe('emp.far');
    expect(targetProblem({ ...near, isBlocked: true }, 0)).toBe('emp.blocked');
  });

  it('Medusa może ocknąć się przed Pixem, ale jeden impuls go nie zabija', () => {
    const { self, stun } = EMP.pulse;
    expect(stun[0]).toBeLessThan(self);
    const exposed = self - stun[0];
    // Nawet sześć Medus trafia w tym czasie najwyżej raz, bo po trafieniu Pix ma chwilę spokoju.
    const hits = 1 + Math.floor(exposed / HEALTH.safeTime);
    expect(hits * HEALTH.laser).toBeLessThan(HEALTH.max / 4);
  });
});

describe('powerbank', () => {
  const ui = { setLife: vi.fn(), toast: vi.fn(), refresh: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bateria najpierw leczy, a przy pełnym życiu ładuje założony powerbank', () => {
    const story = newStory();
    Object.assign(story, { batteries: 3, health: 80 });
    story.bin.powerbank = { isOn: true, charge: 0 };
    expect(spendBattery(story, ui)).toBe(true);
    expect([story.health, story.bin.powerbank.charge]).toEqual([HEALTH.max, 0]);
    expect(spendBattery(story, ui)).toBe(true);
    expect(story.bin.powerbank.charge).toBe(HEALTH.charge);
    story.bin.powerbank.isOn = false;
    expect(spendBattery(story, ui)).toBe(false);
    expect(story.batteries).toBe(1);
  });

  it('założony jest w plecaku z czynnością zdjęcia, a zapas nie zależy od zakładania', () => {
    const story = newStory();
    story.bin.powerbank = { isOn: true, charge: 35 };
    const uid = createItem(story.bin.store, 'powerbank', { in: 'pix' });
    const entry = bagEntries(story, 'bag').find((other) => other.uid === uid);
    expect(entry?.isWorn).toBe(true);
    const ids = entry === undefined ? [] : actionsFor(story, entry, { ...NOWHERE, isAtBench: true }, 'bag').map(({ id }) => id);
    expect(ids).toEqual(['unmount', 'examine']);
    moveItem(story.bin.store, uid, BAG);
    story.bin.powerbank.isOn = false;
    expect(parseStory(JSON.stringify(story))?.bin.powerbank).toEqual({ isOn: false, charge: 35 });
    removeItem(story.bin.store, uid);
  });
});
