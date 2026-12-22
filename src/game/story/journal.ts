import type { TextKey } from '../../i18n/index.js';
import type { StoryState } from './state.js';

/** Wpis Pixa w dzienniku: tytuł i jego własne słowa. */
export interface JournalEntry {
  title: TextKey;
  text: TextKey;
}

export type JournalSection = 'places' | 'characters' | 'items';

/** Miejsce, postać albo przedmiot, o którym Pix coś już zapisał. */
export interface JournalSubject {
  id: string;
  section: JournalSection;
  title: TextKey;
  /** Obrazek z katalogu assets/icons. */
  icon?: string;
  /** Od najstarszego. Nigdy nie są puste. */
  entries: readonly JournalEntry[];
}

/** Tematy w kolejności, w jakiej stoją na liście. */
const SUBJECTS = {
  bin: { section: 'places', title: 'journal.binPlace' },
  home: { section: 'places', title: 'map.home' },
  edge: { section: 'places', title: 'map.edge' },
  corner: { section: 'places', title: 'map.corner' },
  caveEast: { section: 'places', title: 'journal.caveEastTitle' },
  caveSouth: { section: 'places', title: 'journal.caveSouthTitle' },

  pix: { section: 'characters', title: 'journal.pixTitle' },
  mol: { section: 'characters', title: 'journal.molTitle' },
  optyma: { section: 'characters', title: 'journal.optymaTitle' },
  medusas: { section: 'characters', title: 'journal.medusasTitle' },
  cats: { section: 'characters', title: 'quest.cats' },
  guardian: { section: 'characters', title: 'name.guardian' },
  k7: { section: 'characters', title: 'journal.k7Title' },
  printer: { section: 'characters', title: 'name.printer' },
  calculator: { section: 'characters', title: 'name.calculator' },

  container: { section: 'items', title: 'map.container' },
  module: { section: 'items', title: 'inv.module', icon: 'module.png' },
  frag1: { section: 'items', title: 'inv.frag1', icon: 'frag1.png' },
  frag2: { section: 'items', title: 'inv.frag2', icon: 'frag2.png' },
  block: { section: 'items', title: 'inv.block', icon: 'block.png' },
  notes: { section: 'items', title: 'inv.notes', icon: 'notes.png' },
  computer: { section: 'items', title: 'journal.computerTitle' },
  cursor: { section: 'items', title: 'inv.cursor', icon: 'cursor.png' },
  battery: { section: 'items', title: 'inv.battery', icon: 'battery.png' },
  bits: { section: 'items', title: 'journal.bitsTitle' },
  book: { section: 'items', title: 'inv.book', icon: 'book128.png' },
  cabinet: { section: 'items', title: 'name.panel' },
  vending: { section: 'items', title: 'name.vending' },
  screens: { section: 'items', title: 'journal.screensTitle' },
  paper: { section: 'items', title: 'inv.paper', icon: 'paper.png' },
  map: { section: 'items', title: 'inv.map', icon: 'map.png' },
  pendrive: { section: 'items', title: 'inv.pendrive', icon: 'pendrive.png' },
  suitcase: { section: 'items', title: 'name.case' },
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
  // Pierwsza rozmowa z Mólem.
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
  // Pytania do Móla.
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
    when: (story) => story.blocksPlaced.length > 0 || story.frag2,
  },
  guardian: {
    subject: 'guardian',
    title: 'name.guardian',
    text: 'journal.guardian',
    when: (story) => story.blocksPlaced.length > 0 || story.frag2,
  },
  block: {
    subject: 'block',
    title: 'inv.block',
    text: 'journal.block',
    when: (story) => story.carriedBlock !== null || story.blocksPlaced.length > 0,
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
  // Komputer Móla.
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

/** Odpowiedzi Móla, których zapis sprzed dziennika nie pamięta. */
const ANSWERS: ReadonlySet<JournalId> = new Set<JournalId>(['dump', 'waves', 'optyma', 'who']);

/** Odkryte tematy z wpisami. Zapis może zawierać nieznane numery, więc są pomijane. */
export function journalSubjects(story: StoryState): JournalSubject[] {
  const known = story.journal.filter((id) => Object.hasOwn(ENTRIES, id));
  return Object.entries(SUBJECTS).flatMap(([id, subject]) => {
    const entries = known
      .filter((entry) => CONFIGS[entry].subject === id)
      .map((entry) => ({ title: CONFIGS[entry].title, text: CONFIGS[entry].text }));
    return entries.length === 0 ? [] : [{ id, ...subject, entries }];
  });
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
 * Dziennik dla zapisu, który go jeszcze nie miał. Taki zapis nie pamięta, o co Pix pytał Móla,
 * więc po pierwszej rozmowie dostaje odpowiedzi na wszystkie pytania o świat.
 */
export function pastJournal(story: StoryState): JournalId[] {
  return IDS.filter(
    (id) => CONFIGS[id].when?.(story) ?? (story.talkedMol && ANSWERS.has(id)),
  );
}
