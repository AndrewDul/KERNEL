import type { TextKey, TextValues } from '../../i18n/index.js';
import { BLOCK_COUNT, CAT_COUNT, SHEET_COUNT, type StoryState } from './state.js';

/** Miejsca i postacie, do których prowadzi strzałka celu. */
export type GoalId = 'mol' | 'note' | 'guardian' | 'plate' | 'block' | 'container' | 'module' | 'panel';

/** Licznik zadania, na przykład 1 z 3 bloków danych. */
export interface Progress {
  n: number;
  total: number;
}

export interface Task {
  key: TextKey;
  values?: TextValues;
  isDone: boolean;
  progress?: Progress;
}

export type QuestId = 'escape' | 'random' | 'cats' | 'file' | 'printer';

/** Misja z dziennika misji: nazwa, opis i cele, o których Pix już wie. */
export interface Quest {
  id: QuestId;
  kind: 'main' | 'side';
  title: TextKey;
  description: TextKey;
  tasks: Task[];
  isDone: boolean;
}

export interface Objective {
  key: TextKey;
  values?: TextValues;
  goal?: GoalId;
}

/** Druga cyfra kodu, którą pamięta robot. */
export function codeDigit(story: StoryState): number {
  return story.code - 10;
}

/** Najbliższy krok głównej misji. */
export function currentObjective(story: StoryState): Objective {
  if (!story.talkedMol) {
    return { key: 'obj.talkMol', goal: 'mol' };
  }
  if (story.returned && !story.escaped) {
    return { key: 'obj.panel', goal: 'panel' };
  }
  if (story.returned) {
    return { key: story.catsDone ? 'task.random' : 'obj.done' };
  }
  if (story.hasModule) {
    return { key: 'obj.returnMol', goal: 'mol' };
  }
  if (story.containerOpen) {
    return { key: 'obj.takeModule', goal: 'module' };
  }
  if (story.frag1 && story.frag2) {
    return { key: 'obj.openContainer', goal: 'container' };
  }
  return {
    key: 'obj.findCode',
    values: { n: Number(story.frag1) + Number(story.frag2) },
    goal: codeGoal(story),
  };
}

function codeGoal(story: StoryState): GoalId {
  if (!story.frag1) {
    return 'note';
  }
  if (story.carriedBlock !== null) {
    return 'plate';
  }
  return story.blocksPlaced.length < BLOCK_COUNT ? 'block' : 'guardian';
}

/** Lista zadań głównych. Kolejne pojawiają się, gdy Pix już o nich wie. */
export function mainTasks(story: StoryState): Task[] {
  const tasks: Task[] = [{ key: 'task.talkMol', isDone: story.talkedMol }];
  if (story.talkedMol) {
    tasks.push(
      { key: 'task.frag1', isDone: story.frag1 },
      { key: 'task.frag2', isDone: story.frag2 },
    );
    if (!story.frag2) {
      tasks.push({
        key: 'task.blocks',
        progress: { n: story.blocksPlaced.length, total: BLOCK_COUNT },
        isDone: story.blocksPlaced.length >= BLOCK_COUNT,
      });
    }
  }
  if ((story.frag1 && story.frag2) || story.containerOpen) {
    tasks.push({ key: 'task.open', isDone: story.containerOpen });
  }
  if (story.containerOpen) {
    tasks.push({ key: 'task.module', isDone: story.hasModule });
  }
  if (story.hasModule) {
    tasks.push({ key: 'task.return', isDone: story.returned });
  }
  if (story.returned) {
    tasks.push({ key: 'task.panel', isDone: story.escaped });
  }
  return tasks;
}

export function sideTasks(story: StoryState): Task[] {
  const tasks: Task[] = [];
  if (story.catQuest) {
    tasks.push({
      key: 'side.cats',
      progress: { n: story.catsHome.length, total: CAT_COUNT },
      isDone: story.catsDone,
    });
    if (story.catsFollow.length > 0) {
      tasks.push({
        key: 'side.catsFollow',
        values: { n: story.catsFollow.length },
        isDone: false,
      });
    }
  }
  if (story.fileFound) {
    tasks.push(
      { key: 'task.file', isDone: true },
      { key: 'task.fileFix', isDone: story.fileFixed },
    );
  }
  return tasks;
}

/** Miejsca misji drukarki, które pokazują obie mapy niezależnie od celu głównego. */
export type QuestSpotId = 'heap' | 'suitcase';

/** Mapa z drukarki prowadzi do sterty. Walizkę Pix zaznacza sam, gdy już ją widział. */
export function questSpot(story: StoryState): QuestSpotId | undefined {
  if (story.hasMap && !story.heapSearched) {
    return 'heap';
  }
  return story.heapSearched && story.caseSeen && !story.caseEmptied ? 'suitcase' : undefined;
}

function printerTasks(story: StoryState): Task[] {
  if (!story.printerQuest) {
    return [];
  }
  const tasks: Task[] = [
    {
      key: 'task.paper',
      progress: {
        n: story.sheetsGiven ? SHEET_COUNT : story.sheetsTaken.length,
        total: SHEET_COUNT,
      },
      isDone: story.sheetsGiven,
    },
  ];
  if (story.sheetsGiven) {
    tasks.push({ key: 'task.printout', isDone: story.hasMap });
  }
  if (story.hasMap) {
    tasks.push({ key: 'task.heap', isDone: story.heapSearched });
  }
  if (story.heapSearched) {
    tasks.push({ key: 'task.pendrive', isDone: story.caseOpen });
  }
  if (story.caseOpen) {
    tasks.push({ key: 'task.case', isDone: story.caseEmptied });
  }
  return tasks;
}

const CAT_TASKS: ReadonlySet<TextKey> = new Set<TextKey>(['side.cats', 'side.catsFollow']);

/** Misje w kolejności z dziennika. Poboczne pojawiają się dopiero, gdy Pix je dostanie. */
export function quests(story: StoryState): Quest[] {
  const side = sideTasks(story);
  const cats = side.filter(({ key }) => CAT_TASKS.has(key));
  const file = side.filter(({ key }) => !CAT_TASKS.has(key));
  const list: Quest[] = [
    {
      id: 'escape',
      kind: 'main',
      title: 'quest.escape',
      // Cel ucieczki zdradza dopiero pierwsza rozmowa z Mólem.
      description: story.talkedMol ? 'quest.escapeDesc' : 'quest.escapeStart',
      tasks: mainTasks(story),
      isDone: story.escaped,
    },
  ];
  // Odpowiedź przyjdzie dopiero w dalszej części historii, więc misja zostaje otwarta.
  if (story.catsDone) {
    list.push({
      id: 'random',
      kind: 'main',
      title: 'quest.random',
      description: 'quest.randomDesc',
      tasks: [{ key: 'task.random', isDone: false }],
      isDone: false,
    });
  }
  if (cats.length > 0) {
    list.push({
      id: 'cats',
      kind: 'side',
      title: 'quest.cats',
      description: 'quest.catsDesc',
      tasks: cats,
      isDone: story.catsDone,
    });
  }
  if (file.length > 0) {
    list.push({
      id: 'file',
      kind: 'side',
      title: 'quest.file',
      description: 'quest.fileDesc',
      tasks: file,
      isDone: story.fileFixed,
    });
  }
  const printer = printerTasks(story);
  if (printer.length > 0) {
    list.push({
      id: 'printer',
      kind: 'side',
      title: 'quest.printer',
      description: 'quest.printerDesc',
      tasks: printer,
      isDone: story.caseEmptied,
    });
  }
  return list;
}

/** Podpowiedź Móla dopasowana do miejsca, w którym utknął gracz. */
export function currentHint(story: StoryState): TextKey {
  if (story.returned) {
    return 'hint.done';
  }
  if (story.hasModule) {
    return 'hint.return';
  }
  if (story.containerOpen) {
    return 'obj.takeModule';
  }
  if (!story.frag1) {
    return 'hint.frag1';
  }
  if (!story.frag2) {
    return story.blocksPlaced.length < BLOCK_COUNT ? 'hint.frag2a' : 'hint.frag2b';
  }
  return story.knowsLock ? 'hint.lock2' : 'hint.lock1';
}

export function catsMissing(story: StoryState): number {
  return CAT_COUNT - story.catsHome.length;
}

export interface Item {
  id: string;
  key: TextKey;
  description: TextKey;
  values?: TextValues;
  count: number;
  /** Obrazek z katalogu assets/icons. */
  icon?: string;
  /** Przedmiot misji. Nie da się go użyć, zgubić ani sprzedać i nie zajmuje miejsca. */
  isQuest?: boolean;
}

/** PIN z wyświetlacza pendrive'a. Ten sam jest w modelu z tools/questModels/items.py. */
export const PENDRIVE_PIN = '7319';

/** Tyle różnych przedmiotów mieści plecak Pixa. */
export const INVENTORY_SLOTS = 12;
const ICONS: Readonly<Record<string, string>> = {
  battery: 'battery.png',
  frag1: 'frag1.png',
  frag2: 'frag2.png',
  block: 'block.png',
  cursor: 'cursor.png',
  notes: 'notes.png',
  book: 'book128.png',
  module: 'module.png',
  paper: 'paper.png',
  map: 'map.png',
  pendrive: 'pendrive.png',
  ssd: 'ssd.png',
};
const QUEST_ITEMS: ReadonlySet<string> = new Set([
  ...['module', 'frag1', 'frag2', 'block', 'notes'],
  ...['paper', 'map', 'pendrive', 'ssd'],
]);

/** Czy Pix ma wolne miejsce i wolne ręce na nową rzecz. */
export function hasRoom(story: StoryState): boolean {
  return story.carriedBlock === null && inventory(story).filter(({ isQuest }) => isQuest !== true).length < INVENTORY_SLOTS;
}

/** Przedmioty w plecaku. Bity to waluta, więc nie zajmują miejsca. */
export function inventory(story: StoryState): Item[] {
  const items: Item[] = [];
  const add = (isOwned: boolean, name: string, count = 1, values?: TextValues): void => {
    if (isOwned) {
      const icon = ICONS[name];
      items.push({
        ...(icon === undefined ? {} : { icon }),
        ...(QUEST_ITEMS.has(name) ? { isQuest: true } : {}),
        id: name,
        key: `inv.${name}` as TextKey,
        description: `inv.${name}Desc` as TextKey,
        count,
        ...(values === undefined ? {} : { values }),
      });
    }
  };
  add(story.hasModule && !story.returned, 'module');
  add(story.frag1, 'frag1');
  add(story.frag2, 'frag2', 1, { d: codeDigit(story) });
  add(story.carriedBlock !== null, 'block');
  add(story.readNotes, 'notes');
  add(!story.sheetsGiven && story.sheetsTaken.length > 0, 'paper', story.sheetsTaken.length);
  add(story.hasMap, 'map');
  add(story.heapSearched, 'pendrive', 1, { pin: PENDRIVE_PIN });
  add(story.caseEmptied, 'ssd');
  add(story.hasCursor, 'cursor');
  add(story.hasBook, 'book');
  add(story.batteries > 0, 'battery', story.batteries);
  return items;
}
