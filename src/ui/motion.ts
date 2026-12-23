const STORAGE_KEY = 'kernel-3d-motion';

/** Wybór gracza ma pierwszeństwo przed ustawieniem systemu. */
export function chooseReducedMotion(saved: string | null, system: boolean): boolean {
  return saved === 'reduced' ? true : saved === 'full' ? false : system;
}

function load(): boolean {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Tryb prywatny może blokować zapis. Zostaje ustawienie systemu.
  }
  return chooseReducedMotion(
    saved,
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
}

/** Ograniczony ruch interfejsu: bez deszczu cyfr, kroków, mrugania i obrotu projektorów. */
export class MotionSetting {
  #isReduced = load();

  constructor() {
    this.#mark();
  }

  get isReduced(): boolean {
    return this.#isReduced;
  }

  set isReduced(isReduced: boolean) {
    this.#isReduced = isReduced;
    this.#mark();
    try {
      window.localStorage.setItem(STORAGE_KEY, isReduced ? 'reduced' : 'full');
    } catch {
      // Bez zapisu wybór działa do zamknięcia strony.
    }
  }

  #mark(): void {
    document.documentElement.dataset['motion'] = this.#isReduced ? 'reduced' : 'full';
  }
}

/** Gracz wybrał spokojniejszy obraz. Świat gry pyta o to przy wstrząsach. */
export function isMotionReduced(): boolean {
  return document.documentElement.dataset['motion'] === 'reduced';
}
