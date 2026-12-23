/** Co gra ma zrobić po ponownym wczytaniu strony. */
export type Launch = 'new' | 'continue' | 'menu' | 'arrive';

const STORAGE_KEY = 'kernel-3d-launch';

/** Wczytuje stronę od nowa i zapamiętuje, od czego gra ma potem zacząć. */
export function launch(mode: Launch): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Bez zapisu gra otworzy się na menu głównym.
  }
  window.location.reload();
}

/** Odczytuje i kasuje wybór, żeby zwykłe odświeżenie strony otwierało menu. */
export function takeLaunch(): Launch {
  try {
    const mode = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    return mode === 'new' || mode === 'continue' || mode === 'arrive' ? mode : 'menu';
  } catch {
    return 'menu';
  }
}

const LOST_KEY = 'kernel-3d-lost';
/** Druga utrata karty w tym czasie oznacza, że ponowne wczytanie nie pomaga. */
const LOST_PAUSE = 60_000;

/** Czy po utracie karty graficznej gra może sama wczytać się od nowa. Chroni przed pętlą. */
export function mayReload(now = Date.now()): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(LOST_KEY));
    window.sessionStorage.setItem(LOST_KEY, String(now));
    return now - last > LOST_PAUSE;
  } catch {
    return false;
  }
}
