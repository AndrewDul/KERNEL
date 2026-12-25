import { GAME_SCALE } from './gameScale.js';
import type { Obstacle, Vec2 } from './movement.js';

/**
 * Odstęp środka postaci od przeszkód na zaplanowanej trasie, w metrach. Pix, Patch i koty mają
 * wspólną mapę tras, więc odstęp rośnie razem z Pixem (0,42 m w skali 1).
 */
export const WALK_CLEARANCE = 0.42 * GAME_SCALE.pix;
const CELL = 0.25;
/** Dopłata za przejście tuż przy przeszkodzie. Trasa woli środek przejścia. */
const WALL_COST = 0.8;
const COMFORT = 1.1;

/** Pole odległości od przeszkód: siatka ruchu pieszych albo mapa lotu. */
export interface ClearanceField {
  clearance: (x: number, z: number) => number;
}

export interface Route {
  /** Kolejne punkty bez miejsca startu. Ostatni to cel. */
  points: Vec2[];
  /** false, gdy wskazane miejsce jest niedostępne i trasa prowadzi do najbliższego dostępnego. */
  exact: boolean;
}

export interface FindOptions {
  /** Prowadzi też tam, gdzie stoi teraz kot albo Patch. */
  ignoresMoving?: boolean;
  /** Obszar, którego trasa nie opuszcza. Ogranicza też koszt nieudanego szukania. */
  within?: (x: number, z: number) => boolean;
  /** Większy odstęp od przeszkód mapy niż zwykły. */
  gap?: number;
  /** Najwięcej pól do sprawdzenia. Po ich wyczerpaniu trasy nie ma. */
  limit?: number;
}

/** Wyznacza trasy algorytmem A* na polu odległości zbudowanym z kolizji mapy. */
export class Pathfinder {
  readonly #grid: ClearanceField;
  readonly #clear: number;
  readonly #size: number;
  readonly #origin: number;
  readonly #base: Float32Array;
  /** Numer spójnego obszaru. Zero oznacza pole zablokowane. */
  readonly #region: Int32Array;
  /** Bity kierunków NEIGHBOURS: które kroki z pola są już sprawdzone i które z nich wolne. */
  readonly #known: Uint8Array;
  readonly #open: Uint8Array;
  readonly #cost: Float32Array;
  readonly #parent: Int32Array;
  readonly #stamp: Int32Array;
  readonly #closed: Int32Array;
  readonly #heap = new BinaryHeap(4096);
  #search = 0;
  #obstacles: readonly Obstacle[] = [];
  #moving: readonly Obstacle[] = [];

  /** `origin` to najmniejsze x i z mapy. Zwykle mapa ma środek w punkcie (0, 0). */
  constructor(grid: ClearanceField, mapSize: number, clearance = WALK_CLEARANCE, origin = -mapSize / 2) {
    this.#grid = grid;
    this.#clear = clearance;
    this.#size = Math.ceil(mapSize / CELL);
    this.#origin = origin;
    const count = this.#size * this.#size;
    this.#base = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      const { x, z } = this.#center(index);
      this.#base[index] = grid.clearance(x, z);
    }
    this.#region = new Int32Array(count);
    this.#known = new Uint8Array(count);
    this.#open = new Uint8Array(count);
    this.#cost = new Float32Array(count);
    this.#parent = new Int32Array(count);
    this.#stamp = new Int32Array(count);
    this.#closed = new Int32Array(count);
    this.setObstacles([]);
  }

  /** Wszystkie okrągłe przeszkody: stałe i poruszające się postacie. */
  get obstacles(): readonly Obstacle[] {
    return [...this.#obstacles, ...this.#moving];
  }

  /**
   * Ustawia poruszające się postacie. Ich położenie jest odczytywane na bieżąco, a trasy je
   * omijają. Nie dzielą mapy na obszary, bo zaraz mogą się przesunąć.
   */
  setMoving(obstacles: readonly Obstacle[]): void {
    this.#moving = obstacles;
  }

  get moving(): readonly Obstacle[] {
    return this.#moving;
  }

  /** Odczytuje na nowo przejścia wokół punktu, na przykład po otwarciu drzwi. */
  refresh(center: Vec2, radius: number): void {
    this.#forEachWithin(center, radius, (index, { x, z }) => {
      this.#base[index] = this.#grid.clearance(x, z);
    });
    // Krok mierzy się w połowie drogi, więc zmienić mogły się też kroki z pól tuż obok.
    this.#forEachWithin(center, radius + 2 * CELL, (index) => {
      this.#known[index] = 0;
    });
    this.setObstacles(this.#obstacles);
  }

  /** Ustawia dodatkowe przeszkody (postacie, skrzynie, zamknięte drzwi) i odświeża obszary. */
  setObstacles(obstacles: readonly Obstacle[]): void {
    this.#obstacles = [...obstacles];
    const region = this.#region;
    for (let index = 0; index < region.length; index++) {
      region[index] = (this.#base[index] ?? 0) < this.#clear ? 0 : UNVISITED;
    }
    for (const obstacle of obstacles) {
      this.#forEachWithin(obstacle, obstacle.radius + this.#clear, (index) => {
        region[index] = 0;
      });
    }
    let next = 0;
    const stack: number[] = [];
    for (let start = 0; start < region.length; start++) {
      if (region[start] !== UNVISITED) {
        continue;
      }
      next++;
      region[start] = next;
      stack.push(start);
      while (stack.length > 0) {
        const index = stack.pop() ?? 0;
        for (let side = 0; side < STRAIGHT.length; side++) {
          const neighbour = this.#neighbour(index, side);
          if (
            neighbour >= 0 &&
            region[neighbour] === UNVISITED &&
            this.#canStep(index, neighbour, side)
          ) {
            region[neighbour] = next;
            stack.push(neighbour);
          }
        }
      }
    }
  }

  /** Czy oba miejsca leżą w tym samym spójnym obszarze. Nie szuka trasy. */
  connects(a: Vec2, b: Vec2): boolean {
    const from = this.#nearest(a, () => true);
    const to = this.#nearest(b, () => true);
    return from >= 0 && to >= 0 && this.#region[from] === this.#region[to];
  }

  /** Trasa z `from` do `to`, a gdy to niemożliwe, do najbliższego dostępnego miejsca. */
  find(from: Vec2, to: Vec2, options: FindOptions = {}): Route | undefined {
    if (options.ignoresMoving === true) {
      const moving = this.#moving;
      this.#moving = [];
      const route = this.find(from, to, { ...options, ignoresMoving: false });
      this.#moving = moving;
      return route;
    }
    const start = this.#nearest(from, () => true);
    if (start < 0) {
      return undefined;
    }
    const region = this.#region[start] ?? 0;
    const wanted = this.#indexAt(to.x, to.z);
    const exact =
      wanted >= 0 && this.#region[wanted] === region && this.#clearance(to) >= this.#clear;
    const goalIndex = exact
      ? wanted
      : this.#nearest(to, (index) => this.#region[index] === region && !this.#isTaken(index));
    if (goalIndex < 0) {
      return undefined;
    }
    const goal = exact ? { x: to.x, z: to.z } : this.#closestPoint(to, goalIndex);
    if (this.isLineFree(from, goal)) {
      return { points: [goal], exact };
    }
    // Na zajętym miejscu żadna trasa się nie skończy, więc nie warto przeszukiwać mapy.
    if (this.#isTaken(goalIndex)) {
      return undefined;
    }
    const cells = this.#searchCells(start, goalIndex, options);
    if (cells === undefined) {
      return undefined;
    }
    return { points: this.#straighten(from, cells, goal), exact };
  }

  /** Czy Pix przejdzie po linii prostej z zachowaniem odstępu. */
  isLineFree(a: Vec2, b: Vec2): boolean {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    // Pix może stać bliżej ściany, niż zakłada trasa. Początek odcinka ma wtedy luz.
    const startGap = Math.min(this.#clear, Math.max(0, this.#clearance(a) - 0.01));
    let along = 0;
    while (along < length) {
      const share = along / length;
      const gap = this.#clearance({
        x: a.x + (b.x - a.x) * share,
        z: a.z + (b.z - a.z) * share,
      });
      const needed = startGap + (this.#clear - startGap) * Math.min(1, along / 0.5);
      if (gap < needed - 0.005) {
        return false;
      }
      along += Math.max(0.05, gap - this.#clear);
    }
    return this.#clearance(b) >= this.#clear - 0.005;
  }

  #clearance(point: Vec2): number {
    let gap = this.#grid.clearance(point.x, point.z);
    for (const { x, z, radius } of this.#obstacles) {
      gap = Math.min(gap, Math.hypot(point.x - x, point.z - z) - radius);
    }
    for (const { x, z, radius } of this.#moving) {
      gap = Math.min(gap, Math.hypot(point.x - x, point.z - z) - radius);
    }
    return gap;
  }

  #center(index: number): Vec2 {
    const column = index % this.#size;
    const row = (index - column) / this.#size;
    return {
      x: this.#origin + (column + 0.5) * CELL,
      z: this.#origin + (row + 0.5) * CELL,
    };
  }

  #indexAt(x: number, z: number): number {
    const column = Math.floor((x - this.#origin) / CELL);
    const row = Math.floor((z - this.#origin) / CELL);
    return column < 0 || row < 0 || column >= this.#size || row >= this.#size
      ? -1
      : row * this.#size + column;
  }

  #isTaken(index: number): boolean {
    if (this.#moving.length === 0) {
      return false;
    }
    const { x, z } = this.#center(index);
    return this.#moving.some(
      (other) => Math.hypot(x - other.x, z - other.z) < other.radius + this.#clear,
    );
  }

  /** Pole obok, w kierunku o podanym numerze z NEIGHBOURS. */
  #neighbour(index: number, side: number): number {
    const [dx, dz] = NEIGHBOURS[side] ?? [0, 0];
    const column = (index % this.#size) + dx;
    const row = Math.floor(index / this.#size) + dz;
    return column < 0 || row < 0 || column >= this.#size || row >= this.#size
      ? -1
      : row * this.#size + column;
  }

  /** Wywołuje `visit` dla pól, których środki leżą w kole. */
  #forEachWithin(
    { x, z }: Vec2,
    radius: number,
    visit: (index: number, center: Vec2) => void,
  ): void {
    const first = (value: number): number =>
      Math.max(0, Math.floor((value - radius - this.#origin) / CELL));
    const last = (value: number): number =>
      Math.min(this.#size - 1, Math.floor((value + radius - this.#origin) / CELL));
    for (let row = first(z); row <= last(z); row++) {
      for (let column = first(x); column <= last(x); column++) {
        const index = row * this.#size + column;
        const center = this.#center(index);
        if (Math.hypot(center.x - x, center.z - z) < radius) {
          visit(index, center);
        }
      }
    }
  }

  /** Sprawdza też środek kroku, żeby trasa nie przeskoczyła cienkiej ściany. */
  #canStep(a: number, b: number, side: number): boolean {
    // Odległość od przeszkód maleje najwyżej o długość kroku, więc daleko od ścian wystarczy to.
    if ((this.#base[a] ?? 0) >= this.#clear + CELL) {
      return true;
    }
    const bit = 1 << side;
    const known = this.#known[a] ?? 0;
    if ((known & bit) === 0) {
      const from = this.#center(a);
      const to = this.#center(b);
      const gap = this.#grid.clearance((from.x + to.x) / 2, (from.z + to.z) / 2);
      const open = this.#open[a] ?? 0;
      this.#open[a] = gap >= this.#clear - 0.06 ? open | bit : open & ~bit;
      this.#known[a] = known | bit;
    }
    return ((this.#open[a] ?? 0) & bit) !== 0;
  }

  /** Najbliższe wolne pole spełniające warunek, szukane w coraz większych kwadratach. */
  #nearest(point: Vec2, accept: (index: number) => boolean): number {
    const limit = this.#size - 1;
    const column = Math.max(0, Math.min(limit, Math.floor((point.x - this.#origin) / CELL)));
    const row = Math.max(0, Math.min(limit, Math.floor((point.z - this.#origin) / CELL)));
    let best = -1;
    let bestDistance = Infinity;
    for (let ring = 0; ring <= limit; ring++) {
      // Dalsze kwadraty nie mogą już dać bliższego pola.
      if (best >= 0 && (ring - 1) * CELL > bestDistance) {
        break;
      }
      for (let dz = -ring; dz <= ring; dz++) {
        const step = Math.abs(dz) === ring ? 1 : Math.max(1, ring * 2);
        for (let dx = -ring; dx <= ring; dx += step) {
          const c = column + dx;
          const r = row + dz;
          if (c < 0 || r < 0 || c > limit || r > limit) {
            continue;
          }
          const index = r * this.#size + c;
          if (this.#region[index] === 0 || !accept(index)) {
            continue;
          }
          const center = this.#center(index);
          const distance = Math.hypot(center.x - point.x, center.z - point.z);
          if (distance < bestDistance) {
            best = index;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  }

  /** Przesuwa środek pola w stronę wskazanego miejsca tak daleko, jak pozwala odstęp. */
  #closestPoint(wanted: Vec2, index: number): Vec2 {
    const center = this.#center(index);
    const dx = wanted.x - center.x;
    const dz = wanted.z - center.z;
    const length = Math.hypot(dx, dz);
    let best = center;
    for (let step = 0.05; step < Math.min(length, CELL); step += 0.05) {
      const point = {
        x: center.x + (dx / length) * step,
        z: center.z + (dz / length) * step,
      };
      if (this.#clearance(point) < this.#clear) {
        break;
      }
      best = point;
    }
    return best;
  }

  #searchCells(
    start: number,
    goal: number,
    { within, gap = 0, limit = Infinity }: FindOptions,
  ): number[] | undefined {
    const search = ++this.#search;
    const origin = this.#center(start);
    // Kto stoi już za blisko drugiej postaci, może się od niej oddalać. Inaczej dwie postacie,
    // które na siebie weszły, blokowałyby się na zawsze.
    const moving = this.#moving.map(({ x, z, radius }) => ({
      x,
      z,
      reach: Math.min(radius + this.#clear, Math.hypot(origin.x - x, origin.z - z)) - 1e-6,
    }));
    const isAllowed = (index: number): boolean => {
      if ((this.#base[index] ?? 0) < gap) {
        return false;
      }
      if (moving.length === 0 && within === undefined) {
        return true;
      }
      const column = index % this.#size;
      const x = this.#origin + (column + 0.5) * CELL;
      const z = this.#origin + ((index - column) / this.#size + 0.5) * CELL;
      for (const other of moving) {
        const dx = x - other.x;
        const dz = z - other.z;
        if (dx * dx + dz * dz < other.reach * other.reach) {
          return false;
        }
      }
      return within === undefined || within(x, z);
    };
    let visited = 0;
    const goalColumn = goal % this.#size;
    const goalRow = Math.floor(goal / this.#size);
    const estimate = (index: number): number => {
      const dx = Math.abs((index % this.#size) - goalColumn);
      const dz = Math.abs(Math.floor(index / this.#size) - goalRow);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    this.#heap.clear();
    this.#cost[start] = 0;
    this.#parent[start] = -1;
    this.#stamp[start] = search;
    this.#heap.push(start, estimate(start));
    for (let index = this.#heap.pop(); index >= 0; index = this.#heap.pop()) {
      if (index === goal) {
        const cells: number[] = [];
        for (let cell = goal; cell >= 0; cell = this.#parent[cell] ?? -1) {
          cells.push(cell);
        }
        return cells.reverse();
      }
      if (this.#closed[index] === search) {
        continue;
      }
      this.#closed[index] = search;
      if (++visited > limit) {
        return undefined;
      }
      for (let side = 0; side < NEIGHBOURS.length; side++) {
        const next = this.#neighbour(index, side);
        if (
          next < 0 ||
          this.#region[next] === 0 ||
          this.#closed[next] === search ||
          !this.#canStep(index, next, side) ||
          !isAllowed(next)
        ) {
          continue;
        }
        const length = NEIGHBOURS[side]?.[2] ?? 1;
        const tight = Math.max(0, 1 - ((this.#base[next] ?? 0) - this.#clear) / COMFORT);
        const cost = (this.#cost[index] ?? 0) + length * (1 + WALL_COST * tight);
        if (this.#stamp[next] !== search || cost < (this.#cost[next] ?? Infinity)) {
          this.#stamp[next] = search;
          this.#cost[next] = cost;
          this.#parent[next] = index;
          this.#heap.push(next, cost + estimate(next));
        }
      }
    }
    return undefined;
  }

  /** Zostawia tylko zakręty: z każdego punktu idzie prosto do najdalszego widocznego. */
  #straighten(from: Vec2, cells: readonly number[], goal: Vec2): Vec2[] {
    const points = [from, ...cells.map((cell) => this.#center(cell)), goal];
    const result: Vec2[] = [];
    let anchor = 0;
    while (anchor < points.length - 1) {
      const origin = points[anchor] ?? from;
      let next = anchor + 1;
      for (let i = next + 1; i < points.length; i++) {
        if (!this.isLineFree(origin, points[i] ?? goal)) {
          break;
        }
        next = i;
      }
      result.push(points[next] ?? goal);
      anchor = next;
    }
    return result;
  }
}

/** Wolne pole, którego obszar nie jest jeszcze znany. */
const UNVISITED = -1;

const STRAIGHT = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const NEIGHBOURS = [
  ...STRAIGHT.map(([x, z]) => [x, z, 1] as const),
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const;

/** Kolejka priorytetowa na tablicach liczbowych, bez tworzenia obiektów. */
class BinaryHeap {
  #items: Int32Array;
  #keys: Float32Array;
  #length = 0;

  constructor(capacity: number) {
    this.#items = new Int32Array(capacity);
    this.#keys = new Float32Array(capacity);
  }

  clear(): void {
    this.#length = 0;
  }

  push(item: number, key: number): void {
    if (this.#length === this.#items.length) {
      const items = new Int32Array(this.#length * 2);
      items.set(this.#items);
      this.#items = items;
      const keys = new Float32Array(this.#length * 2);
      keys.set(this.#keys);
      this.#keys = keys;
    }
    let index = this.#length++;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if ((this.#keys[parent] ?? 0) <= key) {
        break;
      }
      this.#items[index] = this.#items[parent] ?? 0;
      this.#keys[index] = this.#keys[parent] ?? 0;
      index = parent;
    }
    this.#items[index] = item;
    this.#keys[index] = key;
  }

  /** Najtańszy element albo −1, gdy kolejka jest pusta. */
  pop(): number {
    if (this.#length === 0) {
      return -1;
    }
    const top = this.#items[0] ?? -1;
    const length = --this.#length;
    const item = this.#items[length] ?? 0;
    const key = this.#keys[length] ?? 0;
    let index = 0;
    for (;;) {
      let child = index * 2 + 1;
      if (child >= length) {
        break;
      }
      if (child + 1 < length && (this.#keys[child + 1] ?? 0) < (this.#keys[child] ?? 0)) {
        child++;
      }
      if ((this.#keys[child] ?? 0) >= key) {
        break;
      }
      this.#items[index] = this.#items[child] ?? 0;
      this.#keys[index] = this.#keys[child] ?? 0;
      index = child;
    }
    this.#items[index] = item;
    this.#keys[index] = key;
    return top;
  }
}
