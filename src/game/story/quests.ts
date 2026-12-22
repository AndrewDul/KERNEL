import type { TextKey, TextValues } from '../../i18n/index.js';
import { BLOCK_COUNT, CAT_COUNT, type StoryState } from './state.js';

/** Miejsca i postacie, do których prowadzi strzałka celu. */
export type GoalId = 'mol' | 'note' | 'guardian' | 'plate' | 'block' | 'container' | 'module';

export interface Task {
  key: TextKey;
  values?: TextValues;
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
  if (story.returned) {
    return { key: 'obj.done' };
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
        values: { n: story.blocksPlaced.length },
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
  return tasks;
}

export function sideTasks(story: StoryState): Task[] {
  const tasks: Task[] = [];
  if (story.catQuest) {
    tasks.push({
      key: 'side.cats',
      values: { n: story.catsHome.length },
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
  /** Obrazek z katalogu assets/icons. Większość przedmiotów ma tylko opis. */
  icon?: string;
}

/** Tyle różnych przedmiotów mieści plecak Pixa. */
export const INVENTORY_SLOTS = 12;
const ICONS: Readonly<Record<string, string>> = { book: 'book128.png' };

/** Czy Pix ma wolne miejsce i wolne ręce na nową rzecz. */
export function hasRoom(story: StoryState): boolean {
  return story.carriedBlock === null && inventory(story).length < INVENTORY_SLOTS;
}

export function inventory(story: StoryState): Item[] {
  const items: Item[] = [];
  const add = (isOwned: boolean, name: string, count = 1, values?: TextValues): void => {
    if (isOwned) {
      const icon = ICONS[name];
      items.push({
        ...(icon === undefined ? {} : { icon }),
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
  add(story.hasCursor, 'cursor');
  add(story.hasBook, 'book');
  add(story.batteries > 0, 'battery', story.batteries);
  add(story.bits > 0, 'bits', story.bits);
  return items;
}
