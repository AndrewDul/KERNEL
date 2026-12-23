export type QualityName = 'high' | 'medium' | 'low';

export type ScrapLevel = 'LOD0' | 'LOD1' | 'LOD2';

export interface Quality {
  name: QualityName;
  map: 'The_Bin.glb' | 'The_Bin_Lite.glb';
  /** Meble domu Móla. Plik lekki ma tekstury o połowę mniejsze i prostsze siatki. */
  home: 'home/Mol_Home.glb' | 'home/Mol_Home_Lite.glb';
  plants: 'home/Plants.glb' | 'home/Plants_Lite.glb';
  /** Warianty stert i urządzeń od najdokładniejszego. LOD0 ma tekstury 2048, pozostałe 1024. */
  scrap: readonly ScrapLevel[];
  /** Największa gęstość pikseli, w której gra rysuje obraz. */
  pixelRatio: number;
  msaa: number;
  ambientOcclusion: boolean;
  /** Rozmiar odbicia względem obrazu i co ile klatek odświeża się w nim nieruchoma mapa. */
  mirrorRatio: number;
  mirrorEvery: number;
  shadowSize: number;
  /** Co ile klatek odświeżają się cienie. Wypadają między klatkami z odbiciami. */
  shadowEvery: number;
  /** Cienie rzuca także mapa, a nie tylko postacie. */
  mapShadows: boolean;
  bloomScale: number;
  drops: number;
  splashes: number;
  localLights: number;
  /** Płynność, poniżej której gra zmniejsza rozdzielczość obrazu. */
  targetFps: number;
}

export const QUALITY: Readonly<Record<QualityName, Quality>> = {
  high: {
    name: 'high',
    map: 'The_Bin.glb',
    home: 'home/Mol_Home.glb',
    plants: 'home/Plants.glb',
    scrap: ['LOD0', 'LOD1', 'LOD2'],
    pixelRatio: 1.5,
    msaa: 4,
    ambientOcclusion: true,
    mirrorRatio: 0.6,
    mirrorEvery: 2,
    shadowSize: 2048,
    shadowEvery: 2,
    mapShadows: true,
    bloomScale: 0.5,
    drops: 1500,
    splashes: 700,
    localLights: 2,
    targetFps: 60,
  },
  medium: {
    name: 'medium',
    map: 'The_Bin_Lite.glb',
    home: 'home/Mol_Home.glb',
    plants: 'home/Plants.glb',
    scrap: ['LOD1', 'LOD2'],
    pixelRatio: 1.25,
    msaa: 2,
    ambientOcclusion: true,
    mirrorRatio: 0.45,
    mirrorEvery: 2,
    shadowSize: 1024,
    shadowEvery: 2,
    mapShadows: false,
    bloomScale: 0.5,
    drops: 900,
    splashes: 350,
    localLights: 2,
    targetFps: 60,
  },
  low: {
    name: 'low',
    map: 'The_Bin_Lite.glb',
    home: 'home/Mol_Home_Lite.glb',
    plants: 'home/Plants_Lite.glb',
    scrap: ['LOD2'],
    pixelRatio: 1.25,
    msaa: 1,
    ambientOcclusion: false,
    mirrorRatio: 0.3,
    mirrorEvery: 2,
    shadowSize: 1024,
    shadowEvery: 2,
    mapShadows: false,
    bloomScale: 0.25,
    drops: 450,
    splashes: 150,
    localLights: 1,
    targetFps: 30,
  },
};

const STORAGE_KEY = 'kernel-3d-quality';

/** Sekundy gry po wczytaniu, których strażnik płynności nie ocenia. */
const GRACE = 3;

function isQualityName(value: string | null): value is QualityName {
  return value !== null && value in QUALITY;
}

/** Komputer dostaje pełną mapę, a telefon i tablet wariant lekki. Wybór gracza ma pierwszeństwo. */
export function chooseQuality(saved: string | null, isTouchDevice: boolean): Quality {
  if (isQualityName(saved)) {
    return QUALITY[saved];
  }
  return isTouchDevice ? QUALITY.low : QUALITY.high;
}

export function loadQuality(): Quality {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Tryb prywatny może blokować zapis. Zostaje wybór automatyczny.
  }
  return chooseQuality(saved, window.matchMedia('(hover: none) and (pointer: coarse)').matches);
}

export function saveQuality(name: QualityName): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, name);
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}

/**
 * `full`: wszystkie efekty. `clean`: bez okluzji otoczenia, ale z wielokrotnym próbkowaniem.
 * `light`: krawędzie wygładza już tylko FXAA, a odbicia odświeżają się na przemian.
 */
export type Detail = 'full' | 'clean' | 'light';

export interface DetailStep {
  /** Ułamek pełnej rozdzielczości. */
  scale: number;
  detail: Detail;
}

const DYNAMIC_KEY = 'kernel-3d-dynamic';

/** Czy gra może sama zmniejszać rozdzielczość, gdy brakuje płynności. */
export function loadDynamic(): boolean {
  try {
    return window.localStorage.getItem(DYNAMIC_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveDynamic(isOn: boolean): void {
  try {
    window.localStorage.setItem(DYNAMIC_KEY, isOn ? 'on' : 'off');
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}

/** Nowa nazwa, bo dawne stopnie znaczyły co innego i trzymały obraz w niskiej rozdzielczości. */
const STEP_KEY = 'kernel-3d-detail-2';

/** Stopień, na którym gra działała płynnie ostatnim razem, osobno dla każdej jakości. */
export function loadStep(name: QualityName): number {
  try {
    const [saved, step] = (window.localStorage.getItem(STEP_KEY) ?? '').split(' ');
    // Chwilowe przegrzanie laptopa nie może zepsuć obrazu na zawsze, więc start jest o stopień lepszy.
    return saved === name ? Math.max(0, (Number(step) || 0) - 1) : 0;
  } catch {
    return 0;
  }
}

export function saveStep(name: QualityName, step: number): void {
  try {
    window.localStorage.setItem(STEP_KEY, `${name} ${String(step)}`);
  } catch {
    // Bez zapisu gra przy następnym uruchomieniu znów sama dobierze stopień.
  }
}

/**
 * Pilnuje płynności: gdy klatki są stale za długie, najpierw wyłącza okluzję otoczenia, a dopiero
 * potem zmniejsza rozdzielczość obrazu. Gdy jest zapas, wraca krok po kroku do pełnego obrazu.
 */
export class ResolutionGovernor {
  static readonly STEPS: readonly DetailStep[] = [
    { scale: 1, detail: 'full' },
    { scale: 1, detail: 'clean' },
    { scale: 0.85, detail: 'clean' },
    { scale: 0.85, detail: 'light' },
    { scale: 0.72, detail: 'light' },
    { scale: 0.6, detail: 'light' },
  ];
  #step: number;
  #time = 0;
  #frames = 0;
  #calmTime = 0;
  #wasSlow = false;
  /** Po nieudanym powrocie do wyższej rozdzielczości następna próba czeka dłużej. */
  #patience = 8;
  /** Wczytywanie okolicy zaraz po starcie nie świadczy o wydajności karty. */
  #grace = GRACE;
  #isOn = true;

  constructor(
    private readonly targetFps: number,
    firstStep = 0,
  ) {
    this.#step = Math.max(0, Math.min(ResolutionGovernor.STEPS.length - 1, firstStep));
  }

  get step(): number {
    return this.#step;
  }

  get scale(): number {
    return ResolutionGovernor.STEPS[this.#step]?.scale ?? 1;
  }

  get detail(): Detail {
    return ResolutionGovernor.STEPS[this.#step]?.detail ?? 'full';
  }

  get isOn(): boolean {
    return this.#isOn;
  }

  /** Wyłączony zostawia zawsze pełną rozdzielczość i wszystkie efekty. */
  set isOn(isOn: boolean) {
    this.#isOn = isOn;
    if (!isOn) {
      this.#step = 0;
    }
    this.#time = 0;
    this.#frames = 0;
    this.#wasSlow = false;
  }

  /** Zwraca true, gdy zmienił się stopień szczegółów. */
  update(elapsed: number): boolean {
    // Pojedyncze długie przerwy (ukryta karta, wczytywanie) nie świadczą o wydajności.
    if (elapsed > 0.25 || !this.#isOn) {
      return false;
    }
    if (this.#grace > 0) {
      this.#grace -= elapsed;
      return false;
    }
    this.#time += elapsed;
    this.#frames++;
    if (this.#time < 1.5) {
      return false;
    }
    const fps = this.#frames / this.#time;
    const window = this.#time;
    this.#time = 0;
    this.#frames = 0;
    const isSlow = fps < this.targetFps * 0.87;
    // Pojedyncze zacięcie nie wystarcza. Dopiero drugi wolny pomiar z rzędu zmniejsza obraz.
    const isStillSlow = isSlow && this.#wasSlow;
    this.#wasSlow = isSlow;
    if (isStillSlow && this.#step < ResolutionGovernor.STEPS.length - 1) {
      if (this.#calmTime > 0 && this.#calmTime < 6) {
        this.#patience = Math.min(120, this.#patience * 2);
      }
      this.#calmTime = 0;
      // Przy bardzo niskiej płynności gracz nie czeka na kolejne małe kroki.
      const drop = fps < this.targetFps * 0.6 ? 2 : 1;
      this.#step = Math.min(ResolutionGovernor.STEPS.length - 1, this.#step + drop);
      return true;
    }
    this.#calmTime = fps >= this.targetFps * 0.95 ? this.#calmTime + window : 0;
    if (this.#step > 0 && this.#calmTime > this.#patience) {
      this.#calmTime = 0.001;
      this.#step--;
      return true;
    }
    return false;
  }
}
