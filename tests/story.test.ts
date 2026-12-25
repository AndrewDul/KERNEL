import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en.js';
import { chooseLanguage } from '../src/i18n/index.js';
import { pl } from '../src/i18n/pl.js';
import { CAT_CHORUS, CAT_LETTERS, CAT_WORD, meow } from '../src/game/story/catCode.js';
import { addToJournal, journalSubjects, syncJournal } from '../src/game/story/journal.js';
import { entriesAt } from '../src/game/story/journalSpots.js';
import {
  catsMissing,
  codeDigit,
  currentHint,
  currentObjective,
  inventory,
  mainTasks,
  questSpot,
  quests,
  sideTasks,
} from '../src/game/story/quests.js';
import { newStory, parseStory, type StoryState } from '../src/game/story/state.js';
import { createItem } from '../src/game/items/store.js';
import { Trail } from '../src/game/story/trail.js';
import { chooseReducedMotion } from '../src/ui/motion.js';

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();

describe('teksty gry', () => {
  it('polska i angielska wersja mają te same klucze i te same wstawki', () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(en)) {
      expect(placeholders(pl[key as keyof typeof en]), key).toEqual(placeholders(text));
      expect(text.trim(), key).not.toBe('');
    }
  });

  it('wybór gracza ma pierwszeństwo przed językiem przeglądarki', () => {
    expect(chooseLanguage('en', 'pl-PL')).toBe('en');
    expect(chooseLanguage(null, 'pl-PL')).toBe('pl');
    expect(chooseLanguage('xx', 'de-DE')).toBe('en');
  });
});

describe('misje', () => {
  it('cel prowadzi gracza przez cały rozdział', () => {
    const story = newStory(() => 0.5);
    const goal = (): string | undefined => currentObjective(story).goal;
    expect(goal()).toBe('mol');
    story.talkedMol = true;
    expect(goal()).toBe('note');
    expect(currentHint(story)).toBe('hint.frag1');
    story.frag1 = true;
    expect(goal()).toBe('guardian');
    expect(currentHint(story)).toBe('hint.vault');
    story.arc.vault.isExamined = true;
    expect(goal()).toBe('bench');
    expect(currentHint(story)).toBe('hint.vault2');
    story.arc.vault.isAwake = true;
    story.frag2 = true;
    expect(goal()).toBe('container');
    expect(currentHint(story)).toBe('hint.lock1');
    story.knowsLock = true;
    expect(currentHint(story)).toBe('hint.lock2');
    story.containerOpen = true;
    // Moduł trzyma rama z dwoma stanowiskami, więc najpierw potrzebny jest Patch i jego nowe nogi.
    expect(goal()).toBe('module');
    story.arc.triedAlone = true;
    expect(currentObjective(story)).toMatchObject({ goal: 'mol', key: 'obj.askMolFrame' });
    story.arc.legs.isAsked = true;
    expect(currentObjective(story)).toMatchObject({ goal: 'mol', key: 'obj.legs' });
    story.arc.legs.isDone = true;
    expect(currentObjective(story)).toMatchObject({ goal: 'mol', key: 'obj.takeMol' });
    story.arc.mol.isOut = true;
    expect(goal()).toBe('module');
    story.arc.mol.isOut = false;
    story.hasModule = true;
    expect(goal()).toBe('mol');
    story.returned = true;
    expect(goal()).toBe('panel');
    expect(mainTasks(story).every(({ isDone }) => isDone)).toBe(false);
    story.escaped = true;
    expect(goal()).toBeUndefined();
    expect(mainTasks(story).every(({ isDone }) => isDone)).toBe(true);
  });

  it('kod ma dwie cyfry, a drugą zna robot', () => {
    for (const random of [0, 0.5, 0.999]) {
      const story = newStory(() => random);
      expect(story.code).toBe(10 + codeDigit(story));
      expect(codeDigit(story)).toBeGreaterThanOrEqual(0);
      expect(codeDigit(story)).toBeLessThanOrEqual(5);
    }
  });

  it('zadania poboczne i ekwipunek pokazują to, co gracz już ma', () => {
    const story = newStory();
    expect(sideTasks(story)).toEqual([]);
    expect(inventory(story)).toEqual([]);
    story.catQuest = true;
    story.catsHome = ['CAT_01', 'CAT_04'];
    story.batteries = 3;
    story.fileFound = true;
    expect(catsMissing(story)).toBe(4);
    expect(sideTasks(story).map(({ key }) => key)).toEqual([
      'side.cats',
      'task.file',
      'task.fileFix',
    ]);
    expect(inventory(story)).toMatchObject([{ key: 'inv.battery', count: 3 }]);
  });
});

describe('zapis gry', () => {
  it('odczytuje własny zapis i pomija uszkodzony', () => {
    const story = newStory();
    story.pix = { x: 1, z: 2, yaw: 0 };
    expect(parseStory(JSON.stringify(story))).toEqual(story);
    expect(parseStory(null)).toBeUndefined();
    expect(parseStory('{')).toBeUndefined();
    expect(parseStory(JSON.stringify({ ...story, code: 99 }))).toBeUndefined();
    expect(parseStory(JSON.stringify({ ...story, catsHome: 2 }))).toBeUndefined();
    expect(parseStory(JSON.stringify({ ...story, pix: { x: 'a' } }))).toBeUndefined();
  });
});

describe('koty idące za Pixem', () => {
  it('trzymają odstęp wzdłuż przebytej drogi', () => {
    const trail = new Trail();
    const pix = { x: 0, z: 0 };
    trail.reset(pix);
    for (let i = 0; i < 100; i++) {
      pix.x += 0.1;
      trail.record(pix);
    }
    for (let i = 0; i < 10; i++) {
      pix.z += 0.1;
      trail.record(pix);
    }
    const near = trail.behind(pix, 0.5);
    expect(near.x).toBeCloseTo(10, 1);
    expect(near.z).toBeCloseTo(0.5, 1);
    const far = trail.behind(pix, 2);
    // Droga jest zapisywana co 20 cm, więc kot lekko ścina zakręt.
    expect(Math.abs(far.x - 9)).toBeLessThan(0.1);
    expect(far.z).toBeCloseTo(0, 1);
  });
});

describe('dziennik misji i plecak', () => {
  it('na początku zna tylko główną misję i nie zdradza jej celu', () => {
    const list = quests(newStory(() => 0.5));
    expect(list.map(({ id }) => id)).toEqual(['escape']);
    expect(list[0]?.description).toBe('quest.escapeStart');
    expect(list[0]?.tasks).toHaveLength(1);
  });

  it('dzieli zadania na misje i liczy postęp', () => {
    const story = newStory(() => 0.5);
    Object.assign(story, {
      talkedMol: true,
      frag1: true,
      catQuest: true,
      catsHome: ['CAT_01', 'CAT_02'],
      fileFound: true,
    });
    const [escape, cats, file] = quests(story);
    expect(escape?.tasks.some(({ key }) => key === 'task.frag1')).toBe(true);
    expect(cats?.tasks[0]?.progress).toEqual({ n: 2, total: 6 });
    expect(file?.tasks.map(({ isDone }) => isDone)).toEqual([true, false]);
    expect([escape, cats, file].some((quest) => quest?.isDone)).toBe(false);
    story.returned = true;
    story.escaped = true;
    story.catsDone = true;
    story.fileFixed = true;
    const open = quests(story).filter(({ isDone }) => !isDone);
    expect(open.map(({ id }) => id)).toEqual(['random']);
  });

  it('po powrocie wszystkich kotów RANDOM staje się zadaniem głównym', () => {
    const story = newStory(() => 0.5);
    story.catQuest = true;
    story.catsHome = ['CAT_01', 'CAT_02', 'CAT_03', 'CAT_04', 'CAT_05'];
    expect(quests(story).some(({ id }) => id === 'random')).toBe(false);
    story.catsDone = true;
    expect(quests(story).find(({ id }) => id === 'random')?.kind).toBe('main');
    // Najpierw ucieczka z Kosza, a RANDOM zostaje celem po rozdziale.
    expect(currentObjective(story).key).toBe('obj.talkMol');
    Object.assign(story, { talkedMol: true, returned: true });
    expect(currentObjective(story).key).toBe('obj.panel');
    story.escaped = true;
    expect(currentObjective(story).key).toBe('task.random');
  });

  const subjectIds = (story: StoryState): string[] => journalSubjects(story).map(({ id }) => id);

  it('dziennik trzyma kolejność wpisów i nie powtarza ich', () => {
    const story = newStory();
    expect(journalSubjects(story)).toEqual([]);
    expect(addToJournal(story, ['dump'])).toBe(true);
    expect(addToJournal(story, ['dump'])).toBe(false);
    story.talkedMol = true;
    expect(syncJournal(story)).toBe(true);
    expect(syncJournal(story)).toBe(false);
    const loaded = parseStory(JSON.stringify(story));
    expect(loaded?.journal).toEqual(story.journal);
    const bin = journalSubjects(story).find(({ id }) => id === 'bin');
    expect(bin?.section).toBe('places');
    expect(bin?.entries.map(({ text }) => text)).toEqual(['journal.dump', 'journal.bin']);
  });

  it('temat pojawia się w dzienniku dopiero po odkryciu', () => {
    const story = newStory();
    story.talkedMol = true;
    syncJournal(story);
    expect(subjectIds(story)).toEqual(['bin', 'home', 'pix', 'mol', 'medusas', 'module']);
    addToJournal(story, entriesAt({ x: 43.4, z: -52.1 }));
    expect(subjectIds(story)).toContain('guardian');
    expect(subjectIds(story)).not.toContain('container');
    expect(entriesAt({ x: 0, z: 0 })).toEqual([]);
  });

  it('każdy zwykły przedmiot z plecaka ma swój temat', () => {
    const story = newStory();
    Object.assign(story, {
      frag1: true,
      frag2: true,
      hasModule: true,
      readNotes: true,
      hasCursor: true,
      hasBook: true,
      batteries: 1,
      sheetsTaken: [0],
      hasMap: true,
      heapSearched: true,
      caseEmptied: true,
    });
    syncJournal(story);
    const items = journalSubjects(story).filter(({ section }) => section === 'items');
    for (const { id, key, icon } of inventory(story)) {
      const subject = items.find((item) => item.id === id);
      expect(subject?.title, id).toBe(key);
      expect(subject?.icon, id).toBe(icon);
    }
  });

  it('stary zapis dostaje wpisy o tym, co Pix już wie', () => {
    const load = (changes: object, hasJournal: boolean): string[] | undefined => {
      const old: Record<string, unknown> = { ...newStory() };
      if (!hasJournal) {
        delete old.journal;
      }
      return parseStory(JSON.stringify({ ...old, ...changes }))?.journal;
    };
    expect(load({}, false)).toEqual([]);
    expect(load({ talkedMol: true }, false)).toEqual(expect.arrayContaining(['mol', 'optyma']));
    // Zapis z dziennikiem pamięta pytania, więc nie dostaje odpowiedzi, których Pix nie słyszał.
    expect(load({ talkedMol: true }, true)).not.toContain('optyma');
    expect(load({ catsDone: true, fileFixed: true, frag1: true }, true)).toEqual(
      expect.arrayContaining(['random', 'catsHome', 'ghost', 'edge', 'frag1']),
    );
  });

  it('każdy kot miauczy inną literę, a razem dają RANDOM', () => {
    expect(CAT_WORD).toBe('RANDOM');
    expect(new Set(Object.values(CAT_LETTERS)).size).toBe(6);
    expect(meow('R')).toBe('01010010');
    const decoded = CAT_CHORUS.split(' ').map((bits) => String.fromCharCode(parseInt(bits, 2)));
    expect(decoded.join('')).toBe(CAT_WORD);
  });

  it('bity nie zajmują miejsca w plecaku', () => {
    const story = newStory(() => 0.5);
    story.bits = 15;
    expect(inventory(story)).toEqual([]);
  });

  it('wybór gracza ma pierwszeństwo przed systemowym ograniczeniem ruchu', () => {
    expect(chooseReducedMotion(null, true)).toBe(true);
    expect(chooseReducedMotion('full', true)).toBe(false);
    expect(chooseReducedMotion('reduced', false)).toBe(true);
  });
});

describe('misja drukarki', () => {
  const step = (story: StoryState): (string | undefined)[] => {
    const quest = quests(story).find(({ id }) => id === 'printer');
    return [quest?.tasks.find(({ isDone }) => !isDone)?.key, questSpot(story)];
  };

  it('prowadzi od kartek przez wydruki, EMP i tusz do ostatniego schematu', () => {
    const story = newStory();
    const { arc } = story;
    const next = (): string | undefined => step(story)[0];
    expect(next()).toBeUndefined();
    story.printerQuest = true;
    story.sheetsTaken = [2, 0, 1];
    expect(next()).toBe('task.paper');
    story.sheetsGiven = true;
    arc.spare = 'kept';
    expect(next()).toBe('task.takeMap');
    arc.docs = ['mountainMap'];
    expect(next()).toBe('task.takePlan');
    arc.docs = ['mountainMap', 'empPlan'];
    expect(next()).toBe('task.buildEmp');
    const emp = createItem(story.bin.store, 'emp', { in: 'bag' }, { missing: ['focus'] });
    story.bin.emp.isFlashed = true;
    expect(story.bin.store.all[emp]).toBeDefined();
    arc.shock = 'said';
    expect(next()).toBe('task.tellPrinter');
    arc.shock = 'told';
    arc.spare = 'stuck';
    expect(next()).toBe('task.ink');
    arc.ink.isTaken = true;
    expect(next()).toBe('task.giveInk');
    arc.ink.isGiven = true;
    expect(next()).toBe('task.takeFocus');
    arc.docs = ['mountainMap', 'empPlan', 'focusPlan'];
    expect(quests(story).find(({ id }) => id === 'printer')?.isDone).toBe(true);
  });

  it('mapa gór nie stawia żadnego znacznika w Koszu', () => {
    const story = newStory();
    Object.assign(story, { printerQuest: true, sheetsGiven: true });
    story.arc.docs = ['mountainMap'];
    expect(questSpot(story)).toBeUndefined();
  });

  it('przedmioty misji są oznaczone i nie zajmują miejsca w plecaku', () => {
    const story = newStory();
    story.sheetsTaken = [0, 2];
    expect(inventory(story)).toMatchObject([{ id: 'paper', count: 2, isQuest: true }]);
    Object.assign(story, { sheetsGiven: true, hasMap: true, heapSearched: true, caseEmptied: true });
    expect(inventory(story).map(({ id }) => id)).toEqual(['map', 'pendrive', 'ssd']);
    expect(inventory(story).every(({ isQuest }) => isQuest)).toBe(true);
    Object.assign(story, { batteries: 1, hasCursor: true, hasBook: true });
    const usual = inventory(story).filter(({ isQuest }) => isQuest !== true);
    expect(usual.map(({ id }) => id)).toEqual(['cursor', 'book', 'battery']);
  });
});
