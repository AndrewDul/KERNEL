import { itemInSlot, itemsIn, createItem, SITES, WEAR, type ItemStore, type SiteId, type Wear } from '../items/store.js';
import type { ItemId } from '../items/defs.js';
import { diagnose } from '../salvage/work.js';

/** Trzy wydruki drukarki. Każdy ma własną kartkę, więc żaden nie wymaga czwartej. */
export const DOCS = ['mountainMap', 'empPlan', 'focusPlan'] as const;
export type DocId = (typeof DOCS)[number];
/** Dwa pierwsze powstają zaraz po oddaniu papieru. */
export const FIRST_DOCS: readonly DocId[] = ['mountainMap', 'empPlan'];

/** Arkusz zachowany przez drukarkę: leży w podajniku, utknął w połowie wydruku albo jest gotowym schematem. */
export const SPARE = ['none', 'kept', 'stuck', 'used'] as const;
export type Spare = (typeof SPARE)[number];

/** Pierwsze porażenie: nie było go, Pix je poczuł, skomentował albo opowiedział o nim drukarce. */
export const SHOCK = ['none', 'felt', 'said', 'told'] as const;
export type Shock = (typeof SHOCK)[number];

export const SCAN = ['none', 'done', 'talked'] as const;
export type ScanStage = (typeof SCAN)[number];

/** Rozkazy dla Patcha poza domem. */
export const ORDERS = ['follow', 'wait', 'hide', 'goto', 'help', 'home'] as const;
export type Order = (typeof ORDERS)[number];

export const MEMORY_COUNT = 6;
export const CELL_COUNT = 8;
/** Zwykła bateria dodaje tyle punktów procentowych ładunku. */
export const CHARGE_STEP = 20;

/** Wątki dodane w Koszu po odzysku sprzętu. Każde pole pamięta jeden fakt i tylko rośnie. */
export interface ArcState {
  /** Wydruki zabrane przez Pixa. Zabrany wydruk to poznana wiedza, więc nie da się go zgubić. */
  docs: DocId[];
  spare: Spare;
  shock: Shock;
  ink: { isTaken: boolean; isGiven: boolean };
  /** Gabinet: odkryty, opisany przez drukarkę, obejrzany terminal i włączone zasilanie. */
  room: { isFound: boolean; isTold: boolean; isExamined: boolean; isOn: boolean };
  scan: ScanStage;
  /** Numery odnalezionych podzespołów pamięci Pixa. W Koszu nie ma ani jednego. */
  memories: number[];
  vault: {
    isExamined: boolean;
    /** Ładunek pakietu w procentach. Zostaje w nim także po wyjęciu. */
    charge: number;
    isAwake: boolean;
    /** Pix usłyszał, że napęd wymaga mocniejszego akumulatora. */
    knowsDrive: boolean;
    isFree: boolean;
  };
  /** Pix sam spróbował wyjąć moduł z ramy i zobaczył, że blokada odskakuje. */
  triedAlone: boolean;
  /** Patch zgodził się na nowe nogi, a potem je dostał. */
  legs: { isAsked: boolean; isDone: boolean };
  mol: { isOut: boolean; order: Order; x: number; z: number };
  /** Pierwszy zrzut z radiem, na które poleciały Medusy. */
  sawRadio: boolean;
  /** Dawny materiał za bloki danych został już wydany. */
  hasRefund: boolean;
}

export function newArc(): ArcState {
  return {
    docs: [],
    spare: 'none',
    shock: 'none',
    ink: { isTaken: false, isGiven: false },
    room: { isFound: false, isTold: false, isExamined: false, isOn: false },
    scan: 'none',
    memories: [],
    vault: { isExamined: false, charge: 0, isAwake: false, knowsDrive: false, isFree: false },
    triedAlone: false,
    legs: { isAsked: false, isDone: false },
    mol: { isOut: false, order: 'follow', x: 0, z: 0 },
    sawRadio: false,
    hasRefund: false,
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const one = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.find((item) => item === value) ?? fallback;
const finite = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Składa pole z zapisu. Brakujące i uszkodzone części dostają wartości nowej gry. */
export function parseArc(value: unknown): ArcState {
  const saved = record(value);
  const flags = <K extends string>(source: unknown, keys: readonly K[]): Record<K, boolean> =>
    Object.fromEntries(keys.map((key) => [key, record(source)[key] === true])) as Record<K, boolean>;
  const vault = record(saved['vault']);
  const mol = record(saved['mol']);
  const list = (source: unknown): unknown[] => (Array.isArray(source) ? source : []);
  return {
    docs: DOCS.filter((id) => list(saved['docs']).includes(id)),
    spare: one(SPARE, saved['spare'], 'none'),
    shock: one(SHOCK, saved['shock'], 'none'),
    ink: flags(saved['ink'], ['isTaken', 'isGiven']),
    room: flags(saved['room'], ['isFound', 'isTold', 'isExamined', 'isOn']),
    scan: one(SCAN, saved['scan'], 'none'),
    memories: [...new Set(list(saved['memories']))].filter(
      (id): id is number => Number.isInteger(id) && (id as number) >= 1 && (id as number) <= MEMORY_COUNT,
    ),
    vault: {
      ...flags(vault, ['isExamined', 'isAwake', 'knowsDrive', 'isFree']),
      charge: Math.max(0, Math.min(100, finite(vault['charge']))),
    },
    triedAlone: saved['triedAlone'] === true,
    legs: flags(saved['legs'], ['isAsked', 'isDone']),
    mol: { isOut: mol['isOut'] === true, order: one(ORDERS, mol['order'], 'follow'), x: finite(mol['x']), z: finite(mol['z']) },
    sawRadio: saved['sawRadio'] === true,
    hasRefund: saved['hasRefund'] === true,
  };
}

/** Pola dawnego zapisu, z których wynika postęp w nowych wątkach. */
export interface OldProgress {
  sheetsGiven: boolean;
  blocks: number;
  frag2: boolean;
  containerOpen: boolean;
  hasModule: boolean;
  returned: boolean;
  /** Pix poraził się już kiedyś własnym EMP. */
  wasShocked: boolean;
  /** Schemat EMP złożony z trzech dawnych fragmentów. */
  knowsEmp: boolean;
}

/**
 * Pierwszy odczyt zapisu, który nie zna jeszcze tych wątków. Niczego nie odbiera: oddany papier
 * liczy się dalej, działający Strażnik nie prosi o akumulator, a bloki danych zamieniają się w ogniwa.
 */
export function pastArc(old: OldProgress, store: ItemStore): ArcState {
  const arc = newArc();
  const hasEmp = Object.values(store.all).some(({ def }) => def === 'emp');
  arc.spare = old.sheetsGiven ? 'kept' : 'none';
  arc.shock = old.wasShocked ? 'said' : 'none';
  if (hasEmp || old.knowsEmp) {
    arc.docs.push('empPlan');
  }
  if (old.frag2) {
    arc.vault = { isExamined: true, charge: 100, isAwake: true, knowsDrive: true, isFree: false };
  } else if (old.blocks > 0) {
    // Jeden blok to dwa sprawne ogniwa do akumulatora Strażnika.
    createItem(store, 'cell', { in: 'stash' }, { n: 2 * Math.min(3, old.blocks) });
  }
  arc.hasRefund = true;
  arc.triedAlone = old.hasModule || old.returned;
  return arc;
}

/** Części zepsutych urządzeń, które od początku stoją w świecie. */
const BROKEN: Readonly<Record<SiteId, { missing: readonly string[]; wear: Wear; worn?: readonly string[] }>> = {
  // Śrubki płyty ktoś dawno zabrał.
  terminal: { missing: ['boardScrews'], wear: WEAR.broken },
  vaultBay: { missing: [], wear: WEAR.good },
  molHips: { missing: ['servoL', 'servoR', 'adapterL', 'adapterR'], wear: WEAR.good, worn: ['wireL', 'wireR'] },
};

export const siteItem = (store: ItemStore, id: SiteId): string | undefined =>
  Object.entries(store.all).find(([, { at }]) => at.in === 'site' && at.id === id)?.[0];

/** Stawia stałe urządzenia tam, gdzie zapis ich jeszcze nie ma. */
export function ensureSites(store: ItemStore, arc: ArcState): void {
  for (const id of SITES) {
    if (siteItem(store, id) !== undefined) {
      continue;
    }
    const { missing, wear, worn = [] } = BROKEN[id];
    const uid = createItem(store, id, { in: 'site', id }, {
      missing,
      partWear: (slot) => (worn.includes(slot) ? WEAR.broken : wear),
    });
    const pack = id === 'vaultBay' ? itemInSlot(store, uid, 'pack') : undefined;
    if (pack !== undefined && !arc.vault.isAwake) {
      wearOut(store, pack);
    }
  }
}

/** Stary akumulator: ogniwa, przewody i moduł są spalone, a obudowa i złącze nadal dobre. */
function wearOut(store: ItemStore, pack: string): void {
  for (const item of Object.values(store.all)) {
    if (item.at.in === 'device' && item.at.owner === pack && item.def !== 'guardPlug') {
      item.wear = WEAR.broken;
      item.isKnown = true;
    }
  }
}

/** Pakiet Strażnika, gdziekolwiek teraz jest. */
export function findItem(store: ItemStore, def: ItemId): string | undefined {
  return Object.entries(store.all).find(([, item]) => item.def === def)?.[0];
}

/** Sprawne ogniwa zamontowane w akumulatorze Strażnika. */
export function cellsIn(store: ItemStore, pack: string): number {
  return Object.values(store.all).filter(
    ({ def, at, wear }) => def === 'cell' && at.in === 'device' && at.owner === pack && wear !== WEAR.broken,
  ).length;
}

/** Akumulator ma wszystkie sprawne części i zamkniętą obudowę. */
export function isPackReady(store: ItemStore, uid: string | undefined): boolean {
  return uid !== undefined && diagnose(store, uid).works;
}

/** EMP nadaje się do użycia: jest cały, nawet bez modułu skupiającego, i ma wgrany program. */
export function isEmpWhole(store: ItemStore, uid: string): boolean {
  const { missing, broken, loose } = diagnose(store, uid);
  const isExtra = (path: string): boolean => path === 'focus' || path === 'focusScrews' || path.startsWith('focus/');
  return [...missing, ...broken, ...loose].every(isExtra);
}

export type VaultStep = 'examine' | 'rebuild' | 'charge' | 'mount' | 'talk' | 'done';

/** Co teraz zrobić z akumulatorem Strażnika. */
export function vaultStep(arc: ArcState, store: ItemStore): VaultStep {
  if (arc.vault.isAwake) {
    return 'done';
  }
  if (!arc.vault.isExamined) {
    return 'examine';
  }
  const pack = findItem(store, 'vaultPack');
  if (!isPackReady(store, pack)) {
    return 'rebuild';
  }
  if (arc.vault.charge < 100) {
    return 'charge';
  }
  const at = pack === undefined ? undefined : store.all[pack]?.at;
  const bay = siteItem(store, 'vaultBay');
  const isShut = bay !== undefined && diagnose(store, bay).works;
  return at?.in === 'device' && isShut ? 'talk' : 'mount';
}

export type PrinterStep = 'ask' | 'collect' | 'give' | 'print' | 'idle' | 'tell' | 'ink' | 'finish' | 'room' | 'done';

/** Etap rozmowy z drukarką. Wynika ze stanu, więc po przerwaniu wraca dokładnie to, czego brakuje. */
export function printerStep(
  arc: ArcState,
  { printerQuest, sheetsGiven, sheets }: { printerQuest: boolean; sheetsGiven: boolean; sheets: number },
): PrinterStep {
  if (!printerQuest) {
    return 'ask';
  }
  if (!sheetsGiven) {
    return sheets < 3 ? 'collect' : 'give';
  }
  if (FIRST_DOCS.some((id) => !arc.docs.includes(id))) {
    return 'print';
  }
  if (arc.spare === 'kept') {
    return arc.shock === 'none' ? 'idle' : 'tell';
  }
  if (arc.spare === 'stuck') {
    return arc.ink.isGiven ? 'finish' : 'ink';
  }
  return arc.docs.includes('focusPlan') ? (arc.room.isTold ? 'done' : 'room') : 'finish';
}

export interface Wanted {
  any: readonly ItemId[];
  n: number;
  /** Co spadnie, gdy tego brakuje. Zwykle pierwsza z rzeczy. */
  send: ItemId;
}

const need = (any: readonly [ItemId, ...ItemId[]], n = 1, send: ItemId = any[0]): Wanted => ({ any, n, send });

/** Rzeczy, które Pix nadal potrzebuje do wątków. Zrzut dokłada brakujące, więc nic nie zależy od szczęścia. */
export function wantedByArc(arc: ArcState, store: ItemStore): readonly Wanted[] {
  const wanted: Wanted[] = [];
  const missing = (site: SiteId, needs: Readonly<Record<string, readonly [ItemId, ...ItemId[]]>>): void => {
    const uid = siteItem(store, site);
    for (const [slot, items] of Object.entries(needs)) {
      const inner = uid === undefined ? undefined : itemInSlot(store, uid, slot);
      if (inner === undefined || store.all[inner]?.wear === WEAR.broken) {
        wanted.push(need(items));
      }
    }
  };
  if (arc.room.isTold && !arc.room.isOn) {
    missing('terminal', { board: ['motherboard'], ram: ['ram'], sink: ['cooler'] });
    wanted.push(need(['cables', 'harness'], 2));
  }
  if (arc.vault.isExamined && !arc.vault.isAwake) {
    const pack = findItem(store, 'vaultPack');
    const cells = CELL_COUNT - (pack === undefined ? 0 : cellsIn(store, pack));
    if (cells > 0) {
      wanted.push(need(['cell'], cells, 'industrialPack'));
    }
    if (!isPackReady(store, pack)) {
      wanted.push(need(['bms']), need(['cables', 'harness'], 2));
    }
  }
  if (arc.legs.isAsked && !arc.legs.isDone) {
    wanted.push(need(['servo'], 2), need(['legAdapter'], 2), need(['molLegL']), need(['molLegR']), need(['cables', 'harness'], 2));
  }
  return wanted;
}

/** Pix ma ogniwa, które da się włożyć do pakietu. */
export const spareCells = (store: ItemStore): number =>
  (['bag', 'stash', 'tray'] as const)
    .flatMap((place) => itemsIn(store, place))
    .reduce((sum, [, { def, n, wear }]) => sum + (def === 'cell' && wear !== WEAR.broken ? n : 0), 0);
