import { cue } from './audioEvents.js';
import { canCharge } from './items/bag.js';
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
  /** Pojemność powerbanku i ile dokłada do niego jedna bateria. */
  shield: 100,
  charge: 50,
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
  /** Ściemnia świat, gdy Pix przenosi się do domu Patcha. */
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
  /** Patch składa Pixa u siebie w domu. `onWhole` następuje, gdy Pix jest cały i się budzi. */
  rise: (onWhole: () => void) => Promise<void>;
}

/** Bateria oddaje życie, a zdrowemu Pixowi ładuje założony powerbank. Zwraca false, gdy nic nie zużyła. */
export function spendBattery(
  state: StoryState,
  ui: Pick<HealthScreen, 'setLife' | 'toast' | 'refresh'>,
): boolean {
  if (state.health === 0) {
    return false;
  }
  if (state.batteries > 0 && state.health >= HEALTH.max && canCharge(state)) {
    const { powerbank } = state.bin;
    state.batteries--;
    powerbank.charge = Math.min(HEALTH.shield, powerbank.charge + HEALTH.charge);
    cue('powerbank.on');
    ui.toast('powerbank.charged', 'reward');
  } else if (state.batteries === 0 || state.health >= HEALTH.max) {
    ui.toast(state.batteries === 0 ? 'toast.noBattery' : 'toast.lifeFull');
    return false;
  } else {
    state.batteries--;
    state.health = Math.min(HEALTH.max, state.health + HEALTH.battery);
    ui.toast('toast.healed', 'reward');
  }
  ui.setLife(state.health);
  ui.refresh();
  return true;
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
    // Założony powerbank przyjmuje trafienie pierwszy, a na życie przechodzi tylko reszta.
    const { powerbank } = state.bin;
    const taken = powerbank.isOn ? Math.min(powerbank.charge, damage) : 0;
    if (taken > 0) {
      powerbank.charge -= taken;
      cue('powerbank.hit');
      if (powerbank.charge === 0) {
        ui.toast('powerbank.empty');
      }
    }
    state.health = Math.max(0, state.health - (damage - taken));
    ui.setLife(state.health);
    ui.showHit();
    if (state.health === 0) {
      run(() => this.#die());
    }
  }

  /** Zużywa baterię, jeśli Pix ją ma i czegoś mu brakuje. */
  useBattery(): void {
    const { state, ui, save } = this.#world;
    if (spendBattery(state, ui)) {
      save();
    }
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
