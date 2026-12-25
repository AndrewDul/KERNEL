import type { TextKey } from '../i18n/index.js';
import type { Vec2 } from './movement.js';

export type InteractionKind =
  'npc' | 'item' | 'chest' | 'monitor' | 'vending-machine' | 'door' | 'other';

/** Mebel, urządzenie albo postać z nazwą. Jeden mebel może mieć kilka akcji. */
export interface Subject {
  id: string;
  name: TextKey;
}

/** Obiekt, z którym Pix wykonuje akcję po kliknięciu, zwykle po podejściu do niego. */
export interface Interactable extends Vec2 {
  id: string;
  kind: InteractionKind;
  /** Do czego należy akcja. Ekran pokazuje najpierw tę nazwę. */
  subject: Subject;
  /** Wysokość środka obiektu. Obiekt z wysokością klika się tam, gdzie widać go w kadrze. */
  y?: number;
  /** Promień klikalnego obszaru w metrach. */
  pickRadius: number;
  /** Dokładny kształt klikalnego obszaru, gdy koło nie wystarcza. */
  contains?: (point: Vec2) => boolean;
  /** Miejsce, w którym Pix staje, i kierunek, w którym patrzy. Bez niego akcja rusza od razu. */
  approach?: Vec2 & { yaw: number };
  /** Nazwa akcji na przycisku. Undefined oznacza, że teraz nie da się jej wykonać. */
  label?: () => TextKey | undefined;
  /** Z tej odległości w metrach gra pokazuje kafelek. Bez niej obiekt tylko się klika. */
  reach?: number;
  /** Pix rusza w stronę obiektu albo z tego rezygnuje. Patch zatrzymuje się wtedy i czeka. */
  onSelect?: (isSelected: boolean) => void;
  perform: () => void;
}

/** Wskazane miejsce. Wysokość pozwala sprawdzić, co widać pod kursorem nad podłogą. */
export interface PickPoint extends Vec2 {
  y?: number;
}

/** Spis obiektów interaktywnych. */
export class Interactions {
  readonly #items = new Map<string, Interactable>();

  add(item: Interactable): void {
    if (this.#items.has(item.id)) {
      throw new Error(`Obiekt interaktywny ${item.id} już istnieje.`);
    }
    this.#items.set(item.id, item);
  }

  remove(id: string): void {
    this.#items.delete(id);
  }

  get(id: string): Interactable | undefined {
    return this.#items.get(id);
  }

  /** Miejsca wszystkich obiektów, żeby nic na nie nie spadło. */
  get spots(): Vec2[] {
    return [...this.#items.values()].flatMap((item) => [item, item.approach ?? item]);
  }

  /** Najbliższy obiekt, w którego obszar trafia wskazany punkt. `isHidden` pomija zakryte. */
  pick(
    point: PickPoint,
    isHidden: (item: Vec2) => boolean = () => false,
  ): Interactable | undefined {
    let best: Interactable | undefined;
    let bestDistance = Infinity;
    for (const item of this.#items.values()) {
      if (!isAvailable(item) || isHidden(item)) {
        continue;
      }
      const distance = distanceFromView(item, point);
      if (distance < bestDistance && (item.contains?.(point) ?? distance <= item.pickRadius)) {
        best = item;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Dostępne akcje jednego mebla, urządzenia albo postaci w stałej kolejności. */
  of(subject: string): Interactable[] {
    return [...this.#items.values()].filter(
      (item) => item.subject.id === subject && (item.reach ?? 0) > 0 && isAvailable(item),
    );
  }

  /** Obiekty z kafelkiem w zasięgu Pixa, od najbliższego. `stretch` powiększa zasięg. */
  nearby(pix: Vec2, stretch = 1): Interactable[] {
    return [...this.#items.values()]
      .map((item) => ({ item, distance: distanceTo(item, pix) }))
      .filter(
        ({ item, distance }) =>
          item.reach !== undefined && distance <= item.reach * stretch && isAvailable(item),
      )
      .sort((a, b) => a.distance - b.distance)
      .map(({ item }) => item);
  }
}

function isAvailable(item: Interactable): boolean {
  return item.label === undefined || item.label() !== undefined;
}

function distanceTo(item: Interactable, pix: Vec2): number {
  const spot = item.approach ?? item;
  return Math.min(
    Math.hypot(item.x - pix.x, item.z - pix.z),
    Math.hypot(spot.x - pix.x, spot.z - pix.z),
  );
}

/** Odległość obiektu od promienia widzenia, który biegnie przez wskazany punkt. */
function distanceFromView(item: Interactable, point: PickPoint): number {
  const dx = item.x - point.x;
  const dz = item.z - point.z;
  if (item.y === undefined || point.y === undefined) {
    return Math.hypot(dx, dz);
  }
  // Kamera patrzy wzdłuż (−1, −1, −1), więc przesunięcie po tej osi nic nie zmienia w kadrze.
  const dy = item.y - point.y;
  const along = (dx + dy + dz) / 3;
  return Math.hypot(dx - along, dy - along, dz - along);
}
