export interface ScreenDirection {
  x: number;
  y: number;
}

const UP: ScreenDirection = { x: 0, y: 1 };
const DOWN: ScreenDirection = { x: 0, y: -1 };
const LEFT: ScreenDirection = { x: -1, y: 0 };
const RIGHT: ScreenDirection = { x: 1, y: 0 };

const KEYS: ReadonlyMap<string, ScreenDirection> = new Map([
  ['KeyW', UP],
  ['ArrowUp', UP],
  ['KeyS', DOWN],
  ['ArrowDown', DOWN],
  ['KeyA', LEFT],
  ['ArrowLeft', LEFT],
  ['KeyD', RIGHT],
  ['ArrowRight', RIGHT],
]);

/** Kierunek z wciśniętych klawiszy. Ruch na ukos nie jest szybszy. */
export function keyboardDirection(pressed: ReadonlySet<string>): ScreenDirection {
  // Zbiór sprawia, że strzałka i litera w tę samą stronę liczą się raz.
  const active = new Set<ScreenDirection>();
  for (const code of pressed) {
    const key = KEYS.get(code);
    if (key !== undefined) {
      active.add(key);
    }
  }
  let x = 0;
  let y = 0;
  for (const key of active) {
    x += key.x;
    y += key.y;
  }
  const length = Math.hypot(x, y);
  return length === 0 ? { x: 0, y: 0 } : { x: x / length, y: y / length };
}

/** Bieg trwa, dopóki klawisz jest wciśnięty. Krótsze naciśnięcie włącza albo wyłącza go na stałe. */
const RUN_KEYS = new Set(['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight']);
const TAP_TIME = 250;
/** Krótki skok do przodu. */
const DASH_KEY = 'Space';
/** Przywraca domyślną odległość kamery. */
const ZOOM_RESET_KEY = 'KeyK';

export interface Point {
  x: number;
  y: number;
}

export interface PointerActions {
  /** Pojedyncze wskazanie miejsca, w pikselach CSS względem płótna. */
  onTarget: (point: Point) => void;
  /** Zaczął się zoom dwoma palcami, więc rozpoczęte prowadzenie palcem nie obowiązuje. */
  onCancel: () => void;
  /** Mnożnik wysokości kadru: poniżej 1 przybliża, powyżej 1 oddala. */
  onZoom: (factor: number) => void;
}

export interface InputActions extends PointerActions {
  /** Powrót kamery do domyślnej odległości. */
  onZoomReset: () => void;
  /** Krótki skok do przodu. */
  onDash: () => void;
}

/** Po tylu sekundach albo pikselach przytrzymanie zamienia się w ciągłe prowadzenie. */
const HOLD_TIME = 0.16;
const DRAG_DISTANCE = 10;

interface Steering {
  id: number;
  point: Point;
  start: Point;
  age: number;
  isHeld: boolean;
}

/**
 * Rozpoznaje gesty wskaźnika. Mysz wyznacza cel od razu po wciśnięciu. Palec dopiero po
 * puszczeniu albo przytrzymaniu, żeby rozpoczęcie zoomu dwoma palcami nie ruszyło Pixa.
 */
export class PointerGestures {
  readonly #actions: PointerActions;
  readonly #touches = new Map<number, Point>();
  #steering: Steering | undefined;
  #pinch = 0;

  constructor(actions: PointerActions) {
    this.#actions = actions;
  }

  /** Miejsce, w którego stronę gracz stale prowadzi Pixa. */
  get held(): Point | undefined {
    return this.#steering?.isHeld === true ? this.#steering.point : undefined;
  }

  /** Przycisk albo palec jest wciśnięty i może prowadzić Pixa. */
  get isPressed(): boolean {
    return this.#steering !== undefined;
  }

  down(id: number, isTouch: boolean, point: Point): void {
    if (!isTouch) {
      this.#steering = { id, point, start: point, age: 0, isHeld: false };
      this.#actions.onTarget(point);
      return;
    }
    this.#touches.set(id, point);
    if (this.#touches.size === 1) {
      this.#steering = { id, point, start: point, age: 0, isHeld: false };
      return;
    }
    if (this.held !== undefined) {
      this.#actions.onCancel();
    }
    this.#steering = undefined;
    this.#pinch = this.#spread();
  }

  move(id: number, point: Point): void {
    if (this.#touches.has(id)) {
      this.#touches.set(id, point);
      if (this.#touches.size === 2) {
        const spread = this.#spread();
        if (this.#pinch > 0 && spread > 0) {
          this.#actions.onZoom(this.#pinch / spread);
        }
        this.#pinch = spread;
      }
    }
    const steering = this.#steering;
    if (steering?.id === id) {
      steering.point = point;
      const moved = Math.hypot(point.x - steering.start.x, point.y - steering.start.y);
      steering.isHeld ||= moved > DRAG_DISTANCE;
    }
  }

  up(id: number, isCancelled: boolean): void {
    const wasTouch = this.#touches.delete(id);
    const steering = this.#steering;
    if (steering?.id === id) {
      this.#steering = undefined;
      if (wasTouch && !steering.isHeld && !isCancelled) {
        this.#actions.onTarget(steering.point);
      }
    }
    // Palec, który został po zoomie, nie prowadzi Pixa. Trzeba dotknąć ekranu od nowa.
    this.#pinch = this.#touches.size === 2 ? this.#spread() : 0;
  }

  reset(): void {
    this.#touches.clear();
    this.#steering = undefined;
    this.#pinch = 0;
  }

  update(elapsed: number): void {
    if (this.#steering !== undefined) {
      this.#steering.age += elapsed;
      this.#steering.isHeld ||= this.#steering.age > HOLD_TIME;
    }
  }

  #spread(): number {
    const [a, b] = [...this.#touches.values()];
    return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
  }
}

/** Klawiatura, mysz i dotyk na płótnie gry. Elementy interfejsu nad płótnem nie ruszają Pixa. */
export class GameInput {
  readonly #pressed = new Set<string>();
  readonly #listeners = new AbortController();
  readonly #gestures: PointerGestures;
  /** Bieg włączony na stałe przyciskiem albo krótkim naciśnięciem klawisza. */
  isRunLocked = false;
  #isActive = true;
  #runPressedAt = 0;

  constructor(canvas: HTMLCanvasElement, actions: InputActions) {
    this.#gestures = new PointerGestures(actions);
    this.#listenToKeyboard(actions);
    this.#listenToPointers(canvas, actions);
  }

  get direction(): ScreenDirection {
    return keyboardDirection(this.#pressed);
  }

  get isRunning(): boolean {
    return this.isRunLocked || this.#isRunHeld;
  }

  get #isRunHeld(): boolean {
    return [...RUN_KEYS].some((code) => this.#pressed.has(code));
  }

  get isActive(): boolean {
    return this.#isActive;
  }

  /** Nieaktywne sterowanie pomija klawisze i dotyk, na przykład w menu. */
  set isActive(isActive: boolean) {
    if (this.#isActive !== isActive) {
      this.#isActive = isActive;
      this.#pressed.clear();
      this.#gestures.reset();
    }
  }

  get held(): Point | undefined {
    return this.#gestures.held;
  }

  get isPressed(): boolean {
    return this.#gestures.isPressed;
  }

  update(elapsed: number): void {
    this.#gestures.update(elapsed);
  }

  dispose(): void {
    this.#listeners.abort();
  }

  #listenToKeyboard(actions: InputActions): void {
    const { signal } = this.#listeners;
    window.addEventListener(
      'keydown',
      (event) => {
        // Strzałki w rozwijanej liście jakości wybierają pozycję, a nie kierunek ruchu.
        if (!this.#isActive || event.target instanceof HTMLSelectElement) {
          return;
        }
        if (RUN_KEYS.has(event.code)) {
          if (!event.repeat) {
            this.#runPressedAt = event.timeStamp;
          }
          this.#pressed.add(event.code);
        } else if (KEYS.has(event.code) && !event.metaKey && !event.altKey) {
          // Z wciśniętym Ctrl Pix biegnie, więc skróty przeglądarki z WASD nie działają w grze.
          this.#pressed.add(event.code);
          event.preventDefault();
        } else if (
          event.code === DASH_KEY &&
          !event.metaKey &&
          !event.altKey &&
          // Spacja naciska przycisk zaznaczony klawiszem Tab.
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          if (!event.repeat) {
            actions.onDash();
          }
        } else if (
          event.code === ZOOM_RESET_KEY &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          actions.onZoomReset();
        }
      },
      { signal },
    );
    window.addEventListener(
      'keyup',
      (event) => {
        const wasPressed = this.#pressed.delete(event.code);
        if (
          wasPressed &&
          RUN_KEYS.has(event.code) &&
          event.timeStamp - this.#runPressedAt < TAP_TIME
        ) {
          this.isRunLocked = !this.isRunLocked;
        }
      },
      { signal },
    );
    // Ctrl+W zamyka kartę i strona nie może tego wyłączyć. Przeglądarka najpierw jednak zapyta.
    window.addEventListener(
      'beforeunload',
      (event) => {
        if (this.#isActive && this.#isRunHeld) {
          event.preventDefault();
        }
      },
      { signal },
    );
    window.addEventListener(
      'blur',
      () => {
        this.#pressed.clear();
        this.#gestures.reset();
      },
      { signal },
    );
  }

  #listenToPointers(canvas: HTMLCanvasElement, actions: PointerActions): void {
    const { signal } = this.#listeners;
    const position = (event: PointerEvent): Point => {
      const bounds = canvas.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const pixels =
          event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 33;
        actions.onZoom(Math.exp(Math.max(-200, Math.min(200, pixels)) * 0.0012));
      },
      { signal, passive: false },
    );
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.#isActive || (event.pointerType !== 'touch' && event.button !== 0)) {
          return;
        }
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Bez przechwycenia gest działa dalej, tylko kończy się na krawędzi płótna.
        }
        this.#gestures.down(event.pointerId, event.pointerType === 'touch', position(event));
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        this.#gestures.move(event.pointerId, position(event));
      },
      { signal },
    );
    canvas.addEventListener(
      'pointerup',
      (event) => {
        this.#gestures.up(event.pointerId, false);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointercancel',
      (event) => {
        this.#gestures.up(event.pointerId, true);
      },
      { signal },
    );
    // Safari na iPhonie ignoruje część touch-action, stąd jawne blokady gestów strony.
    const block = (event: Event): void => {
      event.preventDefault();
    };
    for (const name of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu']) {
      canvas.addEventListener(name, block, { signal, passive: false });
    }
  }
}
