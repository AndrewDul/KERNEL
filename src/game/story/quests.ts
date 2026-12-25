import type { TextKey, TextValues } from '../../i18n/index.js';
import type { ItemId } from '../items/defs.js';
import { OWL_STAGES } from '../items/binState.js';
import { OWL_PARTS, owlParts } from '../owl/owlRules.js';
import { cellsIn, CELL_COUNT, DOCS, findItem, isEmpWhole, MEMORY_COUNT, printerStep, siteItem, vaultStep } from './arc.js';
import { WEAR } from '../items/store.js';
import { diagnose } from '../salvage/work.js';
import { CAT_COUNT, SHEET_COUNT, type StoryState } from './state.js';

/** Miejsca i postacie, do których prowadzi strzałka celu. */
export type GoalId = 'mol' | 'note' | 'guardian' | 'bench' | 'container' | 'module' | 'panel';

/** Licznik zadania, na przykład 3 z 8 ogniw. */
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

export type QuestId = 'escape' | 'random' | 'memory' | 'legs' | 'office' | 'cats' | 'file' | 'printer' | 'owl';

/** Misje poboczne z miejscem na mapie, które można śledzić strzałką. */
export type SpotQuest = 'printer' | 'office' | 'owl';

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
    return frameObjective(story);
  }
  if (story.frag1 && story.frag2) {
    return { key: 'obj.openContainer', goal: 'container' };
  }
  if (story.frag1) {
    return vaultObjective(story);
  }
  return { key: 'obj.findCode', values: { n: Number(story.frag2) }, goal: 'note' };
}

/** Sprawne ogniwa w pakiecie Strażnika, od 0 do 8. */
export function packCells({ bin }: StoryState): number {
  const pack = findItem(bin.store, 'vaultPack');
  return pack === undefined ? 0 : cellsIn(bin.store, pack);
}

function vaultObjective(story: StoryState): Objective {
  switch (vaultStep(story.arc, story.bin.store)) {
    case 'examine':
      return { key: 'obj.vaultSee', goal: 'guardian' };
    case 'rebuild':
      return { key: 'obj.vaultPack', values: { n: packCells(story) }, goal: 'bench' };
    case 'charge':
      return { key: 'obj.vaultCharge', values: { n: story.arc.vault.charge }, goal: 'bench' };
    default:
      return { key: 'obj.vaultMount', goal: 'guardian' };
  }
}

/** Moduł w ramie: najpierw próba w pojedynkę, potem Patch i jego nogi, a na końcu wspólna wyprawa. */
function frameObjective({ arc }: StoryState): Objective {
  if (!arc.triedAlone) {
    return { key: 'obj.tryModule', goal: 'module' };
  }
  if (!arc.legs.isAsked) {
    return { key: 'obj.askMolFrame', goal: 'mol' };
  }
  if (!arc.legs.isDone) {
    return { key: 'obj.legs', goal: 'mol' };
  }
  return arc.mol.isOut ? { key: 'obj.together', goal: 'module' } : { key: 'obj.takeMol', goal: 'mol' };
}

/** Lista zadań głównych. Kolejne pojawiają się, gdy Pix już o nich wie. */
export function mainTasks(story: StoryState): Task[] {
  const { arc, bin } = story;
  const tasks: Task[] = [{ key: 'task.talkMol', isDone: story.talkedMol }];
  if (story.talkedMol) {
    tasks.push({ key: 'task.frag1', isDone: story.frag1 }, { key: 'task.frag2', isDone: story.frag2 });
  }
  if (arc.vault.isExamined && !story.frag2) {
    const step = vaultStep(arc, bin.store);
    const isBuilt = step !== 'rebuild' && step !== 'examine';
    tasks.push({ key: 'task.vaultPack', progress: { n: packCells(story), total: CELL_COUNT }, isDone: isBuilt });
    if (isBuilt) {
      tasks.push({ key: 'task.vaultCharge', isDone: arc.vault.charge >= 100 });
    }
    if (isBuilt && arc.vault.charge >= 100) {
      tasks.push({ key: 'task.vaultMount', isDone: false });
    }
  }
  if ((story.frag1 && story.frag2) || story.containerOpen) {
    tasks.push({ key: 'task.open', isDone: story.containerOpen });
  }
  if (story.containerOpen) {
    tasks.push({ key: 'task.frame', isDone: arc.triedAlone || story.hasModule });
  }
  if (arc.triedAlone && !story.hasModule) {
    tasks.push({ key: 'task.legFit', isDone: arc.legs.isDone });
  }
  if (arc.legs.isDone || story.hasModule) {
    tasks.push({ key: 'task.together', isDone: story.hasModule });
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

/** Miejsca misji pobocznych, które pokazują obie mapy niezależnie od celu głównego. */
export type QuestSpotId = 'heap' | 'suitcase' | 'printer' | 'cave';

/**
 * Miejsce misji drukarki. Mapa gór nie ma w Koszu żadnego znacznika. Sterta świeci tylko na dawnej
 * mapie, a walizkę Pix zaznacza sam, gdy już ją widział.
 */
export function questSpot(story: StoryState): QuestSpotId | undefined {
  const { arc } = story;
  if (arc.spare === 'stuck' && !arc.ink.isGiven) {
    return arc.ink.isTaken ? 'printer' : 'cave';
  }
  if (story.printerQuest && printerStep(arc, sheetsOf(story)) === 'tell') {
    return 'printer';
  }
  if (story.hasMap && !story.heapSearched) {
    return 'heap';
  }
  return story.heapSearched && story.caseSeen && !story.caseEmptied ? 'suitcase' : undefined;
}

export const sheetsOf = ({ printerQuest, sheetsGiven, sheetsTaken }: StoryState): Parameters<typeof printerStep>[1] => ({
  printerQuest,
  sheetsGiven,
  sheets: sheetsTaken.length,
});

/** Schemat modułu i brak tuszu pojawiają się na liście dopiero wtedy, gdy Pix o nich wie. */
function printerTasks(story: StoryState): Task[] {
  if (!story.printerQuest) {
    return [];
  }
  const { arc, bin } = story;
  const has = (doc: (typeof DOCS)[number]): boolean => arc.docs.includes(doc);
  const tasks: Task[] = [
    {
      key: 'task.paper',
      progress: { n: story.sheetsGiven ? SHEET_COUNT : story.sheetsTaken.length, total: SHEET_COUNT },
      isDone: story.sheetsGiven,
    },
  ];
  if (story.sheetsGiven) {
    tasks.push({ key: 'task.takeMap', isDone: has('mountainMap') });
  }
  if (has('mountainMap')) {
    tasks.push({ key: 'task.takePlan', isDone: has('empPlan') });
  }
  if (has('empPlan')) {
    const emp = findItem(bin.store, 'emp');
    const isBuilt = emp !== undefined && isEmpWhole(bin.store, emp) && bin.emp.isFlashed;
    tasks.push({ key: 'task.buildEmp', isDone: isBuilt || arc.shock !== 'none' });
  }
  if (arc.shock !== 'none') {
    tasks.push({ key: 'task.tellPrinter', isDone: arc.shock === 'told' });
  }
  if (arc.spare === 'stuck' || arc.spare === 'used') {
    tasks.push({ key: 'task.ink', isDone: arc.ink.isTaken }, { key: 'task.giveInk', isDone: arc.ink.isGiven });
  }
  if (arc.ink.isGiven) {
    tasks.push({ key: 'task.takeFocus', isDone: has('focusPlan') });
  }
  return tasks;
}

/** Gabinet: od informacji drukarki do rozmowy z Patchem. */
function officeTasks({ arc, bin }: StoryState): Task[] {
  if (!arc.room.isTold) {
    return [];
  }
  const terminal = siteItem(bin.store, 'terminal');
  const isFixed = terminal !== undefined && diagnose(bin.store, terminal).works;
  const tasks: Task[] = [{ key: 'task.officeSee', isDone: arc.room.isExamined }];
  if (arc.room.isExamined) {
    tasks.push({ key: 'task.officeFix', isDone: isFixed || arc.room.isOn });
  }
  if (isFixed || arc.room.isOn) {
    tasks.push({ key: 'task.officeOn', isDone: arc.room.isOn });
  }
  if (arc.room.isOn) {
    tasks.push({ key: 'task.officeScan', isDone: arc.scan !== 'none' });
  }
  if (arc.scan !== 'none') {
    tasks.push({ key: 'task.officeMol', isDone: arc.scan === 'talked' });
  }
  return tasks;
}

/** Części nóg Patcha: ile Pix już ma albo zamontował. */
function legTasks({ arc, bin }: StoryState): Task[] {
  if (!arc.legs.isAsked) {
    return [];
  }
  const { store } = bin;
  const hips = siteItem(store, 'molHips');
  const count = (accepts: readonly ItemId[]): number =>
    Object.values(store.all).reduce((sum, { def, at, wear, n }) => {
      const isHere = at.in === 'bag' || at.in === 'stash' || at.in === 'tray' || (at.in === 'device' && at.owner === hips);
      return sum + (accepts.includes(def) && isHere && wear !== WEAR.broken ? n : 0);
    }, 0);
  const pair = (key: TextKey, accepts: readonly ItemId[]): Task => {
    const n = arc.legs.isDone ? 2 : Math.min(2, count(accepts));
    return { key, progress: { n, total: 2 }, isDone: n === 2 };
  };
  const single = (key: TextKey, def: ItemId): Task => ({ key, isDone: arc.legs.isDone || count([def]) > 0 });
  return [
    single('task.legL', 'molLegL'),
    single('task.legR', 'molLegR'),
    pair('task.legServo', ['servo']),
    pair('task.legAdapter', ['legAdapter']),
    pair('task.legWire', ['cables', 'harness']),
    { key: 'task.legFit', isDone: arc.legs.isDone },
  ];
}

/** Zadanie z sową. Każda brakująca część ma własny wiersz, gdy Pix już wie, czego szukać. */
function owlTasks({ bin }: StoryState): Task[] {
  const { stage } = bin.owl;
  const step = OWL_STAGES.indexOf(stage);
  if (stage === 'none') {
    return [];
  }
  const isHome = Object.values(bin.store.all).some(({ def, at }) => def === 'owlBody' && at.in === 'bench');
  const tasks: Task[] = [
    { key: 'task.owlCarry', isDone: isHome || step >= OWL_STAGES.indexOf('diagnosed') },
    { key: 'task.owlDiagnose', isDone: step >= OWL_STAGES.indexOf('diagnosed') },
  ];
  if (step >= OWL_STAGES.indexOf('diagnosed')) {
    const fitted = owlParts(bin);
    tasks.push(...OWL_PARTS.map((part): Task => ({ key: `task.owl.${part}`, isDone: fitted[part] })));
  }
  if (step >= OWL_STAGES.indexOf('complete')) {
    tasks.push({ key: 'task.owlFlash', isDone: step >= OWL_STAGES.indexOf('flashed') });
  }
  if (step >= OWL_STAGES.indexOf('flashed')) {
    tasks.push({ key: 'task.owlWake', isDone: stage === 'awake' });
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
      // Cel ucieczki zdradza dopiero pierwsza rozmowa z Patchem.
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
  // Misja pamięci zostaje otwarta do następnych rozdziałów.
  if (story.arc.scan === 'talked') {
    list.push({
      id: 'memory',
      kind: 'main',
      title: 'quest.memory',
      description: 'quest.memoryDesc',
      tasks: [
        {
          key: 'task.memory',
          progress: { n: story.arc.memories.length, total: MEMORY_COUNT },
          isDone: story.arc.memories.length >= MEMORY_COUNT,
        },
      ],
      isDone: story.arc.memories.length >= MEMORY_COUNT,
    });
  }
  const legs = legTasks(story);
  if (legs.length > 0) {
    list.push({
      id: 'legs',
      kind: 'main',
      title: 'quest.legs',
      description: 'quest.legsDesc',
      tasks: legs,
      isDone: story.arc.legs.isDone,
    });
  }
  const office = officeTasks(story);
  if (office.length > 0) {
    list.push({
      id: 'office',
      kind: 'side',
      title: 'quest.officeQ',
      description: 'quest.officeDesc',
      tasks: office,
      isDone: story.arc.scan === 'talked',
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
      description: 'quest.printer2Desc',
      tasks: printer,
      isDone: story.arc.docs.includes('focusPlan'),
    });
  }
  const owl = owlTasks(story);
  if (owl.length > 0) {
    list.push({
      id: 'owl',
      kind: 'side',
      title: 'quest.owl',
      description: 'quest.owlDesc',
      tasks: owl,
      isDone: story.bin.owl.stage === 'awake',
    });
  }
  return list;
}

/** Podpowiedź Patcha dopasowana do miejsca, w którym utknął gracz. */
export function currentHint(story: StoryState): TextKey {
  if (story.returned) {
    return 'hint.done';
  }
  if (story.hasModule) {
    return 'hint.return';
  }
  if (story.containerOpen) {
    return !story.arc.triedAlone ? 'hint.frame' : story.arc.legs.isDone ? 'hint.together' : 'hint.legs';
  }
  if (!story.frag1) {
    return 'hint.frag1';
  }
  if (!story.frag2) {
    return story.arc.vault.isExamined ? 'hint.vault2' : 'hint.vault';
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
  mountainMap: 'map.png',
  empPlan: 'paper.png',
  focusPlan: 'paper.png',
  inkCartridge: 'items/inkCartridge.webp',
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
  ...['module', 'frag1', 'frag2', 'notes', 'inkCartridge', ...DOCS],
  ...['paper', 'map', 'pendrive', 'ssd'],
]);

/** Czy Pix ma wolne miejsce i wolne ręce na nową rzecz. */
export function hasRoom(story: StoryState): boolean {
  return inventory(story).filter(({ isQuest }) => isQuest !== true).length < INVENTORY_SLOTS;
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
  add(story.readNotes, 'notes');
  add(!story.sheetsGiven && story.sheetsTaken.length > 0, 'paper', story.sheetsTaken.length);
  add(story.hasMap, 'map');
  for (const doc of DOCS) {
    add(story.arc.docs.includes(doc), doc);
  }
  add(story.arc.ink.isTaken && !story.arc.ink.isGiven, 'inkCartridge');
  add(story.heapSearched, 'pendrive', 1, { pin: PENDRIVE_PIN });
  add(story.caseEmptied, 'ssd');
  add(story.hasCursor, 'cursor');
  add(story.hasBook, 'book');
  add(story.batteries > 0, 'battery', story.batteries);
  return items;
}
