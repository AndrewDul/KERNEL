import type { TextKey } from '../i18n/index.js';
import type { StoryState } from './story/state.js';
import type { ToastTone } from './story/storyUi.js';

/** Zasady życia Pixa. Wszystkie liczby można zmienić tutaj. */
export const HEALTH = {
  /** Pełne życie. */
  max: 100,
  /** Ile życia zabiera jeden strzał MEDUSY. Pix ginie od dwudziestego. */
  laser: 5,
  /** Ile życia oddaje jedna bateria. */
  battery: 40,
  /** Przez tyle sekund po trafieniu nic więcej nie rani Pixa. */
  safeTime: 1.2,
} as const;

/** Wybór gracza po śmierci Pixa. */
export type AfterDeath = 'resume' | 'menu';

/** Część ekranu, na której widać stan Pixa. */
export interface HealthScreen {
  setLife(life: number): void;
  /** Czerwony błysk na brzegach ekranu po trafieniu. */
  showHit(): void;
  /** Ściemnia świat, gdy Pix przenosi się do domu Móla. */
  setBlackout(isOn: boolean): void;
  /** Szklane okno po śmierci Pixa. */
  askAfterDeath(): Promise<AfterDeath>;
  openMenu(): void;
  toast(key: TextKey, tone?: ToastTone): void;
  refresh(): void;
}

export interface HealthWorld {
  state: StoryState;
  ui: HealthScreen;
  run: (action: () => Promise<void>) => void;
  save: () => void;
  /** Pix pada na ziemię i na niej zostaje. */
  fall: () => Promise<void>;
  /** Mól składa Pixa u siebie w domu. `onWhole` następuje, gdy Pix jest cały i się budzi. */
  rise: (onWhole: () => void) => Promise<void>;
}

/** Życie Pixa: trafienia, leczenie bateriami, śmierć i odrodzenie. */
export class Health {
  readonly #world: HealthWorld;
  #safeLeft = 0;

  constructor(world: HealthWorld) {
    this.#world = world;
    const { state, ui } = world;
    state.health = Math.max(0, Math.min(HEALTH.max, state.health));
    // Gracz wyszedł do menu albo zamknął grę po śmierci Pixa. Gra zaczyna się od odrodzenia.
    ui.setBlackout(state.health === 0);
    ui.setLife(state.health);
  }

  /** Martwy Pix odradza się, gdy tylko gracz wraca z okna albo z menu do gry. */
  update(dt: number, isPlaying: boolean): void {
    this.#safeLeft = Math.max(0, this.#safeLeft - dt);
    if (isPlaying && this.#world.state.health === 0) {
      this.#world.run(() => this.#rise());
    }
  }

  hit(damage: number): void {
    const { state, ui, run } = this.#world;
    if (this.#safeLeft > 0 || state.health === 0) {
      return;
    }
    this.#safeLeft = HEALTH.safeTime;
    state.health = Math.max(0, state.health - damage);
    ui.setLife(state.health);
    ui.showHit();
    if (state.health === 0) {
      run(() => this.#die());
    }
  }

  /** Zużywa baterię, jeśli Pix ją ma i czegoś mu brakuje. */
  useBattery(): void {
    const { state, ui, save } = this.#world;
    if (state.health === 0) {
      return;
    }
    if (state.batteries === 0 || state.health >= HEALTH.max) {
      ui.toast(state.batteries === 0 ? 'toast.noBattery' : 'toast.lifeFull');
      return;
    }
    state.batteries--;
    state.health = Math.min(HEALTH.max, state.health + HEALTH.battery);
    ui.setLife(state.health);
    ui.toast('toast.healed', 'reward');
    ui.refresh();
    save();
  }

  async #die(): Promise<void> {
    const { ui, fall, save } = this.#world;
    // Zamknięcie gry w tej chwili nie cofa śmierci.
    save();
    await fall();
    if ((await ui.askAfterDeath()) === 'menu') {
      ui.openMenu();
    }
  }

  async #rise(): Promise<void> {
    const { state, ui, rise } = this.#world;
    await rise(() => {
      state.health = HEALTH.max;
      ui.setLife(state.health);
    });
  }
}
