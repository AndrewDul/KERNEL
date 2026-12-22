/** Róg ekranu, w którym stoi mini mapka. */
export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];

export interface MinimapSettings {
  corner: Corner;
  isOpen: boolean;
}

const STORAGE_KEY = 'kernel-3d-minimap';
const DEFAULTS: MinimapSettings = { corner: 'bottom-right', isOpen: true };

/** Odczytuje zapisany wybór. Uszkodzony zapis daje ustawienia początkowe. */
export function parseMinimap(text: string | null): MinimapSettings {
  try {
    const saved: unknown = JSON.parse(text ?? '');
    if (typeof saved === 'object' && saved !== null) {
      const { corner, isOpen } = saved as Record<string, unknown>;
      return {
        corner: CORNERS.find((name) => name === corner) ?? DEFAULTS.corner,
        isOpen: typeof isOpen === 'boolean' ? isOpen : DEFAULTS.isOpen,
      };
    }
  } catch {
    // Brak zapisu albo uszkodzony tekst.
  }
  return { ...DEFAULTS };
}

export function loadMinimap(): MinimapSettings {
  try {
    return parseMinimap(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveMinimap(settings: MinimapSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}
