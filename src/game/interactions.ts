import type { Vec2 } from './movement.js';

export type InteractionKind =
  'npc' | 'item' | 'chest' | 'monitor' | 'vending-machine' | 'door' | 'other';

/** Obiekt, z którym Pix wykonuje akcję po kliknięciu, zwykle po podejściu do niego. */
export interface Interactable extends Vec2 {
  id: string;
  kind: InteractionKind;
  /** Promień klikalnego obszaru w metrach. */
  pickRadius: number;
  /** Dokładny kształt klikalnego obszaru, gdy koło nie wystarcza. */
  contains?: (point: Vec2) => boolean;
  /** Miejsce, w którym Pix staje, i kierunek, w którym patrzy. Bez niego akcja rusza od razu. */
  approach?: Vec2 & { yaw: number };
  perform: () => void;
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

  /** Najbliższy obiekt, w którego obszar trafia wskazany punkt podłogi. */
  pick(point: Vec2): Interactable | undefined {
    let best: Interactable | undefined;
    let bestDistance = Infinity;
    for (const item of this.#items.values()) {
      const distance = Math.hypot(item.x - point.x, item.z - point.z);
      if (distance < bestDistance && (item.contains?.(point) ?? distance <= item.pickRadius)) {
        best = item;
        bestDistance = distance;
      }
    }
    return best;
  }
}
