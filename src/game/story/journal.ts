import type { TextKey } from '../../i18n/index.js';
import { ITEM_DEFS, ITEM_IDS, type Category, type ItemId } from '../items/defs.js';
import { knownUses, type UseId } from '../items/knowledge.js';
import type { DocId } from './arc.js';
import type { QuestId } from './quests.js';
import type { StoryState } from './state.js';

/** Wpis Pixa w dzienniku: tytuł i jego własne słowa. */
export interface JournalEntry {
  title: TextKey;
  text: TextKey;
}

export type JournalSection = 'memory' | 'places' | 'characters' | 'documents' | 'items' | 'devices' | 'components';

/** Miejsce, postać albo przedmiot, o którym Pix coś już zapisał. */
export interface JournalSubject {
  id: string;
  section: JournalSection;
  title: TextKey;
  /** Obrazek z katalogu assets/icons. */
  icon?: string;
  /** Od najstarszego. Nigdy nie są puste. */
  entries: readonly JournalEntry[];
  /** Rzecz z odzysku: ile Pix jej ma i jakie zna zastosowania. To dwie różne wiadomości. */
  salvage?: { owned: number; uses: readonly UseId[] };
  /** Misja, której bieżący cel stoi nad wpisami. */
  quest?: QuestId;
  /** Wydruk do obejrzenia w powiększeniu. */
  doc?: DocId;
  /** Sześć pozycji pamięci i raport ze skanu. */
  hasMemory?: true;
}

/** Tematy w kolejności, w jakiej stoją na liście. */
const SUBJECTS = {
  memory: { section: 'memory', title: 'journal.memoryTitle', icon: 'journal/memory.webp', quest: 'memory', hasMemory: true },

  bin: { section: 'places', title: 'journal.binPlace', icon: 'journal/bin.webp' },
  home: { section: 'places', title: 'map.home', icon: 'journal/home.webp' },
  edge: { section: 'places', title: 'map.edge', icon: 'journal/edge.webp' },
  corner: { section: 'places', title: 'map.corner', icon: 'journal/corner.webp' },
  caveEast: { section: 'places', title: 'journal.caveEastTitle', icon: 'journal/caveEast.webp' },
  caveSouth: { section: 'places', title: 'journal.caveSouthTitle', icon: 'journal/caveSouth.webp' },
  office: { section: 'places', title: 'journal.officeTitle', icon: 'journal/office.webp', quest: 'office' },

  pix: { section: 'characters', title: 'journal.pixTitle', icon: 'journal/pix.webp' },
  mol: { section: 'characters', title: 'journal.molTitle', icon: 'journal/mol.webp' },
  optyma: { section: 'characters', title: 'journal.optymaTitle', icon: 'journal/optyma.webp' },
  medusas: { section: 'characters', title: 'journal.medusasTitle', icon: 'journal/medusas.webp' },
  cats: { section: 'characters', title: 'quest.cats', icon: 'journal/cats.webp', quest: 'cats' },
  guardian: { section: 'characters', title: 'name.guardian', icon: 'journal/guardian.webp', quest: 'escape' },
  owl: { section: 'characters', title: 'quest.owl', icon: 'items/owlBody.webp', quest: 'owl' },
  k7: { section: 'characters', title: 'journal.k7Title', icon: 'journal/k7.webp', quest: 'file' },
  printer: { section: 'characters', title: 'name.printer', icon: 'journal/printer.webp', quest: 'printer' },
  calculator: { section: 'characters', title: 'name.calculator', icon: 'journal/calculator.webp' },

  mountainMap: { section: 'documents', title: 'inv.mountainMap', icon: 'map.png', doc: 'mountainMap' },
  empPlan: { section: 'documents', title: 'inv.empPlan', icon: 'items/emp.webp', doc: 'empPlan' },
  focusPlan: { section: 'documents', title: 'inv.focusPlan', icon: 'items/empFocus.webp', doc: 'focusPlan' },

  container: { section: 'items', title: 'map.container', icon: 'journal/container.webp' },
  module: { section: 'items', title: 'inv.module', icon: 'module.png' },
  frag1: { section: 'items', title: 'inv.frag1', icon: 'frag1.png' },
  frag2: { section: 'items', title: 'inv.frag2', icon: 'frag2.png' },
  notes: { section: 'items', title: 'inv.notes', icon: 'notes.png' },
  computer: { section: 'items', title: 'journal.computerTitle', icon: 'journal/computer.webp' },
  cursor: { section: 'items', title: 'inv.cursor', icon: 'cursor.png' },
  battery: { section: 'items', title: 'inv.battery', icon: 'battery.png' },
  bits: { section: 'items', title: 'journal.bitsTitle', icon: 'journal/bits.webp' },
  book: { section: 'items', title: 'inv.book', icon: 'book128.png' },
  cabinet: { section: 'items', title: 'name.panel', icon: 'journal/cabinet.webp' },
  vending: { section: 'items', title: 'name.vending', icon: 'journal/vending.webp' },
  screens: { section: 'items', title: 'journal.screensTitle', icon: 'journal/screens.webp' },
  paper: { section: 'items', title: 'inv.paper', icon: 'paper.png' },
  map: { section: 'items', title: 'inv.map', icon: 'map.png' },
  pendrive: { section: 'items', title: 'inv.pendrive', icon: 'pendrive.png' },
  suitcase: { section: 'items', title: 'name.case', icon: 'journal/suitcase.webp' },
  emp: { section: 'items', title: 'item.emp', icon: 'items/emp.webp' },
  ssd: { section: 'items', title: 'inv.ssd', icon: 'ssd.png' },
} as const satisfies Record<string, Omit<JournalSubject, 'id' | 'entries'>>;

interface EntryConfig extends JournalEntry {
  subject: keyof typeof SUBJECTS;
  /**
   * Stan gry, w którym Pix już to wie. Taki wpis dopisuje się sam, także w starym zapisie.
   * Wpis bez warunku dodaje fabuła w chwili zdarzenia, którego stan gry nie pamięta.
   */
  when?: (story: StoryState) => boolean;
}

/** Bez warunku i z warunkiem. Wpisy z tej samej chwili trafiają do dziennika w tej kolejności. */
const ENTRIES = {
  // Pierwsza rozmowa z Patchem.
  bin: {
    subject: 'bin',
    title: 'journal.binTitle',
    text: 'journal.bin',
    when: (story) => story.talkedMol,
  },
  home: {
    subject: 'home',
    title: 'map.home',
    text: 'journal.home',
    when: (story) => story.talkedMol,
  },
  mol: {
    subject: 'mol',
    title: 'journal.molTitle',
    text: 'journal.mol',
    when: (story) => story.talkedMol,
  },
  molHelp: {
    subject: 'mol',
    title: 'journal.molHelpTitle',
    text: 'journal.molHelp',
    when: (story) => story.talkedMol,
  },
  name: {
    subject: 'pix',
    title: 'journal.nameTitle',
    text: 'journal.name',
    when: (story) => story.talkedMol,
  },
  restore: {
    subject: 'module',
    title: 'journal.restoreTitle',
    text: 'journal.restore',
    when: (story) => story.talkedMol,
  },
  medusas: {
    subject: 'medusas',
    title: 'journal.medusasTitle',
    text: 'journal.medusas',
    when: (story) => story.talkedMol,
  },
  // Pytania do Patcha.
  dump: { subject: 'bin', title: 'journal.dumpTitle', text: 'journal.dump' },
  waves: { subject: 'bin', title: 'journal.wavesTitle', text: 'journal.waves' },
  optyma: { subject: 'optyma', title: 'journal.optymaTitle', text: 'journal.optyma' },
  who: { subject: 'pix', title: 'journal.whoTitle', text: 'journal.who' },
  rumour: { subject: 'optyma', title: 'journal.rumourTitle', text: 'journal.rumour' },
  // Droga do kontenera.
  edge: {
    subject: 'edge',
    title: 'map.edge',
    text: 'journal.edge',
    when: (story) => story.frag1,
  },
  frag1: {
    subject: 'frag1',
    title: 'inv.frag1',
    text: 'journal.frag1',
    when: (story) => story.frag1,
  },
  corner: {
    subject: 'corner',
    title: 'map.corner',
    text: 'journal.corner',
    when: (story) => story.arc.vault.isExamined || story.frag2,
  },
  guardian: {
    subject: 'guardian',
    title: 'name.guardian',
    text: 'journal.guardian',
    when: (story) => story.arc.vault.isExamined || story.frag2,
  },
  vaultPack: {
    subject: 'guardian',
    title: 'journal.vaultTitle',
    text: 'journal.vault',
    when: ({ arc, frag2 }) => arc.vault.isExamined && !frag2,
  },
  vaultDrive: {
    subject: 'guardian',
    title: 'journal.driveTitle',
    text: 'journal.drive',
    when: ({ arc }) => arc.vault.knowsDrive,
  },
  guardianCode: {
    subject: 'guardian',
    title: 'journal.guardianCodeTitle',
    text: 'journal.guardianCode',
    when: (story) => story.frag2,
  },
  frag2: {
    subject: 'frag2',
    title: 'inv.frag2',
    text: 'journal.frag2',
    when: (story) => story.frag2,
  },
  container: {
    subject: 'container',
    title: 'map.container',
    text: 'journal.container',
    when: (story) => story.containerOpen,
  },
  notes: {
    subject: 'notes',
    title: 'inv.notes',
    text: 'journal.notes',
    when: (story) => story.readNotes,
  },
  lock: {
    subject: 'container',
    title: 'journal.lockTitle',
    text: 'journal.lock',
    when: (story) => story.knowsLock || story.containerOpen,
  },
  module: {
    subject: 'module',
    title: 'journal.moduleTitle',
    text: 'journal.module',
    when: (story) => story.hasModule,
  },
  passage: {
    subject: 'mol',
    title: 'journal.passageTitle',
    text: 'journal.passage',
    when: (story) => story.returned,
  },
  cabinet: {
    subject: 'cabinet',
    title: 'name.panel',
    text: 'journal.cabinet',
    when: (story) => story.knowsPanel,
  },
  // Koty.
  meow: { subject: 'cats', title: 'journal.meowTitle', text: 'journal.meow' },
  cats: {
    subject: 'cats',
    title: 'journal.catsTitle',
    text: 'journal.cats',
    when: (story) => story.catQuest,
  },
  catsHome: {
    subject: 'cats',
    title: 'journal.catsHomeTitle',
    text: 'journal.catsHome',
    when: (story) => story.catsDone,
  },
  random: {
    subject: 'cats',
    title: 'quest.random',
    text: 'journal.random',
    when: (story) => story.catsDone,
  },
  // Komputer Patcha.
  computer: {
    subject: 'computer',
    title: 'journal.computerTitle',
    text: 'journal.computer',
    when: (story) => story.fileFound,
  },
  log: {
    subject: 'k7',
    title: 'journal.logTitle',
    text: 'journal.log',
    when: (story) => story.fileFound,
  },
  ghost: {
    subject: 'optyma',
    title: 'journal.ghostTitle',
    text: 'journal.ghost',
    when: (story) => story.fileFixed,
  },
  // Spotkania z MEDUSAMI.
  laser: { subject: 'medusas', title: 'journal.laserTitle', text: 'journal.laser' },
  rebirth: { subject: 'mol', title: 'journal.rebirthTitle', text: 'journal.rebirth' },
  // Reszta mapy i drobne znaleziska.
  caveEast: {
    subject: 'caveEast',
    title: 'journal.caveEastTitle',
    text: 'journal.caveEast',
    when: (story) => story.batteriesTaken.some((index) => index < 2),
  },
  caveSouth: {
    subject: 'caveSouth',
    title: 'journal.caveSouthTitle',
    text: 'journal.caveSouth',
    when: (story) => story.batteriesTaken.some((index) => index >= 2),
  },
  printer: { subject: 'printer', title: 'name.printer', text: 'journal.printer' },
  calculator: { subject: 'calculator', title: 'name.calculator', text: 'journal.calculator' },
  cursor: {
    subject: 'cursor',
    title: 'inv.cursor',
    text: 'journal.cursor',
    when: (story) => story.hasCursor,
  },
  battery: {
    subject: 'battery',
    title: 'inv.battery',
    text: 'journal.battery',
    when: (story) =>
      story.batteries > 0 || story.tookBattery || story.batteriesTaken.length > 0,
  },
  bits: {
    subject: 'bits',
    title: 'journal.bitsTitle',
    text: 'journal.bits',
    when: (story) => story.bits > 0,
  },
  book: {
    subject: 'book',
    title: 'inv.book',
    text: 'journal.book',
    when: (story) => story.hasBook,
  },
  vending: {
    subject: 'vending',
    title: 'name.vending',
    text: 'journal.vending',
    when: (story) => story.devices.redeemed.length > 0,
  },
  screen99: { subject: 'screens', title: 'journal.screen99Title', text: 'journal.screen99' },
  screen404: { subject: 'screens', title: 'journal.screen404Title', text: 'journal.screen404' },
  screenUpdate: {
    subject: 'screens',
    title: 'journal.screenUpdateTitle',
    text: 'journal.screenUpdate',
  },
  screenBroken: {
    subject: 'screens',
    title: 'name.brokenScreen',
    text: 'journal.screenBroken',
  },
  // Misja drukarki.
  printerPaper: {
    subject: 'printer',
    title: 'quest.printer',
    text: 'journal.printerPaper',
    when: (story) => story.printerQuest,
  },
  paper: {
    subject: 'paper',
    title: 'inv.paper',
    text: 'journal.paper',
    when: (story) => story.sheetsTaken.length > 0,
  },
  mountainMap: {
    subject: 'mountainMap',
    title: 'inv.mountainMap',
    text: 'journal.mountainMap',
    when: ({ arc }) => arc.docs.includes('mountainMap'),
  },
  empPlan: {
    subject: 'empPlan',
    title: 'inv.empPlan',
    text: 'journal.empPlan',
    when: ({ arc }) => arc.docs.includes('empPlan'),
  },
  pulseTell: {
    subject: 'emp',
    title: 'journal.empShockTitle',
    text: 'journal.pulseTell',
    when: ({ arc }) => arc.shock === 'said' || arc.shock === 'told',
  },
  printerInk: {
    subject: 'printer',
    title: 'printer.noInk',
    text: 'journal.printerInk',
    when: ({ arc }) => arc.spare === 'stuck' || arc.spare === 'used',
  },
  focusPlan: {
    subject: 'focusPlan',
    title: 'inv.focusPlan',
    text: 'journal.focusPlan',
    when: ({ arc }) => arc.docs.includes('focusPlan'),
  },
  officeFound: {
    subject: 'office',
    title: 'journal.officeTitle',
    text: 'journal.officeFound',
    when: ({ arc }) => arc.room.isFound,
  },
  officeTold: {
    subject: 'office',
    title: 'quest.officeQ',
    text: 'journal.officeTold',
    when: ({ arc }) => arc.room.isTold,
  },
  officeOn: {
    subject: 'office',
    title: 'name.terminal',
    text: 'journal.officeOn',
    when: ({ arc }) => arc.room.isOn,
  },
  scanDone: {
    subject: 'pix',
    title: 'scan.title',
    text: 'journal.scanDone',
    when: ({ arc }) => arc.scan !== 'none',
  },
  memory: {
    subject: 'memory',
    title: 'quest.memory',
    text: 'quest.memoryDesc',
    when: ({ arc }) => arc.scan === 'talked',
  },
  frame: {
    subject: 'container',
    title: 'journal.frameTitle',
    text: 'journal.frame',
    when: ({ arc, hasModule }) => arc.triedAlone && !hasModule,
  },
  legs: {
    subject: 'mol',
    title: 'journal.legsTitle',
    text: 'journal.legs',
    when: ({ arc }) => arc.legs.isDone,
  },
  map: {
    subject: 'map',
    title: 'inv.map',
    text: 'journal.map',
    when: (story) => story.hasMap,
  },
  heap: {
    subject: 'corner',
    title: 'map.goal.heap',
    text: 'journal.heap',
    when: (story) => story.heapSearched,
  },
  pendrive: {
    subject: 'pendrive',
    title: 'inv.pendrive',
    text: 'journal.pendrive',
    when: (story) => story.heapSearched,
  },
  suitcase: {
    subject: 'suitcase',
    title: 'name.case',
    text: 'journal.suitcase',
    when: (story) => story.caseSeen,
  },
  suitcaseOpen: {
    subject: 'suitcase',
    title: 'journal.suitcaseOpenTitle',
    text: 'journal.suitcaseOpen',
    when: (story) => story.caseOpen,
  },
  owlFound: {
    subject: 'owl',
    title: 'journal.owlFoundTitle',
    text: 'journal.owlFound',
    when: ({ bin }) => bin.owl.stage !== 'none',
  },
  owlParts: {
    subject: 'owl',
    title: 'journal.owlPartsTitle',
    text: 'journal.owlParts',
    when: ({ bin }) => bin.owl.hasHint,
  },
  owlAwake: {
    subject: 'owl',
    title: 'journal.owlAwakeTitle',
    text: 'journal.owlAwake',
    when: ({ bin }) => bin.owl.stage === 'awake',
  },
  empShock: {
    subject: 'emp',
    title: 'journal.empShockTitle',
    text: 'journal.empShock',
    when: ({ bin }) => bin.emp.hasLearned,
  },
  body: {
    subject: 'pix',
    title: 'journal.bodyTitle',
    text: 'journal.body',
    when: ({ bin }) => bin.knowsBody,
  },
  ssd: {
    subject: 'ssd',
    title: 'inv.ssd',
    text: 'journal.ssd',
    when: (story) => story.caseEmptied,
  },
} as const satisfies Record<string, EntryConfig>;

export type JournalId = keyof typeof ENTRIES;

const CONFIGS: Readonly<Record<JournalId, EntryConfig>> = ENTRIES;
const IDS = Object.keys(ENTRIES) as JournalId[];

/** Odpowiedzi Patcha, których zapis sprzed dziennika nie pamięta. */
const ANSWERS: ReadonlySet<JournalId> = new Set<JournalId>(['dump', 'waves', 'optyma', 'who']);

/** Odkryte tematy z wpisami. Zapis może zawierać nieznane numery, więc są pomijane. */
export function journalSubjects(story: StoryState): JournalSubject[] {
  const known = story.journal.filter((id) => Object.hasOwn(ENTRIES, id));
  const old = Object.entries(SUBJECTS).flatMap(([id, subject]) => {
    const entries = known
      .filter((entry) => CONFIGS[entry].subject === id)
      .map((entry) => ({ title: CONFIGS[entry].title, text: CONFIGS[entry].text }));
    return entries.length === 0 ? [] : [{ id, ...subject, entries }];
  });
  return [...old, ...salvageSubjects(story)];
}

const ABOUT: Readonly<Partial<Record<Category, TextKey>>> = {
  electronics: 'know.electronics',
  mechanics: 'know.mechanics',
  robots: 'know.robots',
  devices: 'know.devices',
  energy: 'know.energy',
  media: 'know.media',
};

/** Hasło z katalogu rzeczy. Wpis rośnie razem z wiedzą Pixa i nie zależy od zawartości plecaka. */
function salvageSubject({ bin }: StoryState, id: ItemId): JournalSubject | undefined {
  const entry = bin.known[id];
  if (entry === undefined) {
    return undefined;
  }
  const { category, isWhole } = ITEM_DEFS[id];
  const title: TextKey = `item.${id}`;
  const texts: TextKey[] = [`item.${id}.d`];
  if (entry.level === 1) {
    texts.push('know.seen');
  } else {
    texts.push(ABOUT[category] ?? 'know.other');
  }
  if (entry.level === 3) {
    texts.push('know.deep');
  }
  return {
    id: `item-${id}`,
    section: isWhole === true ? 'devices' : 'components',
    title,
    icon: `items/${id}.webp`,
    entries: texts.map((text) => ({ title, text })),
    salvage: {
      owned: Object.values(bin.store.all)
        .filter(({ def, at }) => def === id && at.in !== 'device' && at.in !== 'world')
        .reduce((sum, { n }) => sum + n, 0),
      uses: entry.level === 1 ? [] : knownUses(bin, id),
    },
  };
}

function salvageSubjects(story: StoryState): JournalSubject[] {
  return ITEM_IDS.flatMap((id) => salvageSubject(story, id) ?? []);
}

/** Dopisuje nowe wpisy. Zwraca false, gdy Pix wszystko to już zapisał. */
export function addToJournal(story: StoryState, ids: readonly JournalId[]): boolean {
  const added = ids.filter((id) => !story.journal.includes(id));
  story.journal.push(...added);
  return added.length > 0;
}

/** Dopisuje wszystko, co wynika ze stanu gry. Zwraca true, gdy doszło coś nowego. */
export function syncJournal(story: StoryState): boolean {
  return addToJournal(
    story,
    IDS.filter((id) => CONFIGS[id].when?.(story)),
  );
}

/**
 * Dziennik dla zapisu, który go jeszcze nie miał. Taki zapis nie pamięta, o co Pix pytał Patcha,
 * więc po pierwszej rozmowie dostaje odpowiedzi na wszystkie pytania o świat.
 */
export function pastJournal(story: StoryState): JournalId[] {
  return IDS.filter(
    (id) => CONFIGS[id].when?.(story) ?? (story.talkedMol && ANSWERS.has(id)),
  );
}
