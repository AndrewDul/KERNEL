import {
  createItem,
  fits,
  itemInSlot,
  itemsIn,
  moveItem,
  removeItem,
  WEAR,
  type Item,
  type ItemStore,
} from '../items/store.js';
import type { ItemId } from '../items/defs.js';
import { EXPOSED, GRAPHS, hasGraph, isPack, screwsIn, type GraphOwner, type Step } from './graphs.js';

/** Czynność w całym zestawie: `board/ram` to pamięć na płycie, która siedzi w komputerze. */
export interface WorkStep {
  path: string;
  step: Step;
  /** Rzecz, do której należy ta czynność. */
  owner: string;
  kind: GraphOwner;
  behind: readonly string[];
  held: readonly string[];
  isOff: boolean;
}

function ownerOf(store: ItemStore, uid: string): { item: Item; kind: GraphOwner } {
  const item = store.all[uid];
  if (item === undefined || !hasGraph(item.def)) {
    throw new Error(`Rzeczy ${uid} nie da się rozebrać.`);
  }
  return { item, kind: item.def };
}

/** Wszystkie czynności przy urządzeniu razem z dostępnymi elementami zamontowanych w nim części. */
export function workSteps(store: ItemStore, uid: string): WorkStep[] {
  const { item, kind } = ownerOf(store, uid);
  const off = new Set(item.off);
  return GRAPHS[kind].flatMap((step) => {
    const own: WorkStep = {
      path: step.id,
      step,
      owner: uid,
      kind,
      behind: step.behind,
      held: step.held,
      isOff: off.has(step.id),
    };
    const inner = step.item === undefined || own.isOff ? undefined : itemInSlot(store, uid, step.id);
    const part = inner === undefined ? undefined : store.all[inner];
    if (inner === undefined || part === undefined || !hasGraph(part.def) || kind !== 'pc') {
      return [own];
    }
    const reachable = EXPOSED[part.def] ?? [];
    const nested = workSteps(store, inner)
      .filter(({ path }) => reachable.includes(path))
      .map((other) => ({
        ...other,
        path: `${step.id}/${other.path}`,
        behind: [...step.behind, ...other.behind.map((id) => `${step.id}/${id}`)],
        held: other.held.map((id) => `${step.id}/${id}`),
      }));
    return [own, ...nested];
  });
}

export interface Verdict {
  isPossible: boolean;
  /** Co trzeba najpierw zdjąć. */
  remove: readonly string[];
  /** Co trzeba najpierw zamontować. */
  mount: readonly string[];
}

/** Sprawdza jedną czynność. Tych samych zasad używa kliknięcie modelu, menu i wczytany zapis. */
export function judge(steps: readonly WorkStep[], path: string): Verdict {
  const byPath = new Map(steps.map((step) => [step.path, step]));
  const target = byPath.get(path);
  if (target === undefined) {
    return { isPossible: false, remove: [], mount: [] };
  }
  const isOn = (id: string): boolean => byPath.get(id)?.isOff === false;
  if (!target.isOff) {
    const remove = [...target.behind, ...target.held].filter(isOn);
    return { isPossible: remove.length === 0, remove, mount: [] };
  }
  const remove = target.behind.filter(isOn);
  const mount = steps.filter(({ held, isOff }) => isOff && held.includes(path)).map((step) => step.path);
  return { isPossible: remove.length === 0 && mount.length === 0, remove, mount };
}

/** Stara noga Patcha i zwykły akumulator pasują z powrotem, ale lepsza część ma pierwszeństwo. */
const rankOf = (def: ItemId): number => (def.startsWith('molLegOld') || def === 'vaultPack' ? 1 : 0);

/** Rzeczy z plecaka i schowka, które pasują w puste miejsce. */
export function candidates(store: ItemStore, { kind, step }: WorkStep): string[] {
  return [...itemsIn(store, 'tray'), ...itemsIn(store, 'bag'), ...itemsIn(store, 'stash')]
    .filter(([, { def }]) => step.item !== undefined && fits(kind, step.id, def))
    // Ogniwo, o którym Pix wie, że jest martwe, nie wraca do pakietu. Niezbadane idzie po zbadanych.
    .filter(([, { def, wear, isKnown }]) => def !== 'cell' || wear !== WEAR.broken || isKnown !== true)
    .sort(([, a], [, b]) => (a.def === 'cell' ? Number(b.isKnown === true) - Number(a.isKnown === true) : rankOf(a.def) - rankOf(b.def) || a.wear - b.wear))
    .map(([uid]) => uid);
}

/** Zdejmuje element. Zwraca numer odzyskanej części, która trafia na tackę. */
export function takeOff(store: ItemStore, device: string, path: string): string | undefined {
  const steps = workSteps(store, device);
  if (!judge(steps, path).isPossible) {
    throw new Error(`Najpierw trzeba odblokować ${path}.`);
  }
  const { owner, step, isOff } = steps.find((other) => other.path === path) as WorkStep;
  if (isOff) {
    throw new Error(`${path} jest już zdjęte.`);
  }
  const part = step.item === undefined ? undefined : itemInSlot(store, owner, step.id);
  store.all[owner]?.off?.push(step.id);
  const screws = screwsIn(step);
  if (screws > 0) {
    createItem(store, 'screws', { in: 'tray' }, { n: screws });
  }
  return part === undefined ? undefined : moveItem(store, part, { in: 'tray' });
}

/** Zakłada element z powrotem. Część bierze się z tacki, plecaka albo schowka. */
export function putOn(store: ItemStore, device: string, path: string, part?: string): void {
  const steps = workSteps(store, device);
  if (!judge(steps, path).isPossible) {
    throw new Error(`Nie da się teraz założyć ${path}.`);
  }
  const target = steps.find((other) => other.path === path) as WorkStep;
  const { owner, step, isOff, kind } = target;
  const item = store.all[owner];
  if (!isOff || item?.off === undefined) {
    throw new Error(`${path} jest już na miejscu.`);
  }
  const screws = screwsIn(step);
  if (screws > screwsAtHand(store)) {
    throw new Error(`Do ${path} brakuje śrubek.`);
  }
  takeScrews(store, screws);
  if (step.item !== undefined) {
    const chosen = part ?? candidates(store, target)[0];
    const def = chosen === undefined ? undefined : store.all[chosen]?.def;
    if (chosen === undefined || def === undefined || !fits(kind, step.id, def)) {
      throw new Error(`Do ${path} nic nie pasuje.`);
    }
    moveItem(store, chosen, { in: 'device', owner, slot: step.id });
  }
  item.off = item.off.filter((id) => id !== step.id);
}

/** Ogniwa siedzące teraz w pakiecie: ścieżka kroku i sztuka. */
export function cellsOf(store: ItemStore, pack: string): { path: string; item: Item }[] {
  return workSteps(store, pack).flatMap(({ path, step }) => {
    const uid = step.item === 'cell' ? itemInSlot(store, pack, step.id) : undefined;
    const item = uid === undefined ? undefined : store.all[uid];
    return item === undefined ? [] : [{ path, item }];
  });
}

/** Śrubki na tacce, w plecaku i w schowku. */
export function screwsAtHand(store: ItemStore): number {
  return (['tray', 'bag', 'stash'] as const)
    .flatMap((place) => itemsIn(store, place))
    .reduce((sum, [, { def, n }]) => sum + (def === 'screws' ? n : 0), 0);
}

/** Zabiera śrubki najpierw z tacki, bo zwykle to te same, które przed chwilą wyszły z otworów. */
function takeScrews(store: ItemStore, count: number): void {
  let left = count;
  for (const place of ['tray', 'bag', 'stash'] as const) {
    for (const [uid, { def, n }] of itemsIn(store, place)) {
      if (def === 'screws' && left > 0) {
        const taken = Math.min(left, n);
        removeItem(store, uid, taken);
        left -= taken;
      }
    }
  }
}

export interface Diagnosis {
  /** Puste gniazda. */
  missing: readonly string[];
  /** Części uszkodzone. */
  broken: readonly string[];
  /** Mocowania i przewody, które wiszą luźno. */
  loose: readonly string[];
  works: boolean;
}

/** Diagnostyka: czego brakuje, co jest uszkodzone i co nie jest podłączone. */
export function diagnose(store: ItemStore, uid: string, prefix = ''): Diagnosis {
  const { item, kind } = ownerOf(store, uid);
  const missing: string[] = [];
  const broken: string[] = [];
  const loose: string[] = [];
  for (const { id, item: slot } of GRAPHS[kind]) {
    const path = prefix + id;
    if (item.off?.includes(id) === true) {
      (slot === undefined ? loose : missing).push(path);
      continue;
    }
    const inner = slot === undefined ? undefined : itemInSlot(store, uid, id);
    const part = inner === undefined ? undefined : store.all[inner];
    if (inner === undefined || part === undefined) {
      if (slot !== undefined) {
        missing.push(path);
      }
      continue;
    }
    if (part.wear === WEAR.broken) {
      broken.push(path);
    }
    // Martwe ogniwa w pakiecie to jego własna sprawa, a nie usterka całego urządzenia.
    if (hasGraph(part.def) && !isPack(part.def)) {
      const inside = diagnose(store, inner, `${path}/`);
      missing.push(...inside.missing);
      broken.push(...inside.broken);
      loose.push(...inside.loose);
    }
  }
  const works =
    missing.length + broken.length + loose.length === 0 && item.wear !== WEAR.broken && item.isWreck !== true;
  return { missing, broken, loose, works };
}
