/** Zestaw plików i tekstur. Kilka profili może korzystać z tego samego zestawu. */
export type QualityName = 'high' | 'medium' | 'low';

/** Profil grafiki wybierany w ustawieniach, od najlżejszego. */
export type ProfileName = 'eco' | 'balanced' | 'mobile' | 'desktop' | 'ultra';

export const PROFILE_NAMES: readonly ProfileName[] = [
  'eco',
  'balanced',
  'mobile',
  'desktop',
  'ultra',
];

export type ScrapLevel = 'LOD0' | 'LOD1' | 'LOD2';

export interface Quality {
  profile: ProfileName;
  name: QualityName;
  map: 'The_Bin.glb' | 'The_Bin_Lite.glb';
  /** Postacie. Lekkie mają te same siatki i ruchy, a tekstury 1024 zamiast 2048. */
  pix: 'Pix.glb' | 'Pix_Lite.glb';
  mol: 'Mol.glb' | 'Mol_Lite.glb';
  /** Meble domu Móla. Plik lekki ma tekstury o połowę mniejsze i prostsze siatki. */
  home: 'home/Mol_Home.glb' | 'home/Mol_Home_Lite.glb';
  plants: 'home/Plants.glb' | 'home/Plants_Lite.glb';
  /** Warianty stert i urządzeń od najdokładniejszego. LOD0 ma tekstury 2048, pozostałe 1024. */
  scrap: readonly ScrapLevel[];
  /** Największa gęstość pikseli płótna. Na płótno trafia gotowy, wyostrzony obraz. */
  pixelRatio: number;
  /** Najwięcej pikseli, w których rysuje się świat 3D. Większe płótno dostaje powiększenie. */
  pixelBudget: number;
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
  /** Płynność, poniżej której gra ogranicza efekty, a potem rozdzielczość obrazu. */
  targetFps: number;
  /** Równe 30 klatek jest przyjemniejsze niż skoki między 30 a 60 i mniej grzeje telefon. */
  maxFps?: number;
}

const MEGA = 1e6;

const DESKTOP: Quality = {
  profile: 'desktop',
  name: 'high',
  map: 'The_Bin.glb',
  pix: 'Pix.glb',
  mol: 'Mol.glb',
  home: 'home/Mol_Home.glb',
  plants: 'home/Plants.glb',
  scrap: ['LOD0', 'LOD1', 'LOD2'],
  pixelRatio: 2,
  pixelBudget: 3.7 * MEGA,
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
};

const MOBILE: Quality = {
  profile: 'mobile',
  name: 'medium',
  map: 'The_Bin_Lite.glb',
  pix: 'Pix_Lite.glb',
  mol: 'Mol_Lite.glb',
  home: 'home/Mol_Home.glb',
  plants: 'home/Plants.glb',
  scrap: ['LOD1', 'LOD2'],
  pixelRatio: 2,
  pixelBudget: 2.1 * MEGA,
  msaa: 4,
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
};

const BALANCED: Quality = {
  profile: 'balanced',
  name: 'low',
  map: 'The_Bin_Lite.glb',
  pix: 'Pix_Lite.glb',
  mol: 'Mol_Lite.glb',
  home: 'home/Mol_Home_Lite.glb',
  plants: 'home/Plants_Lite.glb',
  scrap: ['LOD2'],
  pixelRatio: 2,
  pixelBudget: 1.4 * MEGA,
  msaa: 4,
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
};

/** Profile od telefonu w trybie oszczędnym po mocny komputer. */
export const PROFILES: Readonly<Record<ProfileName, Quality>> = {
  eco: {
    ...BALANCED,
    profile: 'eco',
    pixelRatio: 1.75,
    pixelBudget: 0.95 * MEGA,
    msaa: 2,
    drops: 300,
    splashes: 80,
    maxFps: 30,
  },
  balanced: BALANCED,
  mobile: MOBILE,
  desktop: DESKTOP,
  ultra: {
    ...DESKTOP,
    profile: 'ultra',
    pixelBudget: 8.3 * MEGA,
    mirrorRatio: 0.75,
    mirrorEvery: 1,
    shadowSize: 4096,
    shadowEvery: 1,
  },
};

/** Podstawowy profil każdego zestawu plików, dla narzędzi i testów. */
export const QUALITY: Readonly<Record<QualityName, Quality>> = {
  high: DESKTOP,
  medium: MOBILE,
  low: BALANCED,
};

const STORAGE_KEY = 'kernel-3d-quality';

/** Wybór sprzed profili nazywał się tak jak zestaw plików. */
const OLD_NAMES: Readonly<Record<string, ProfileName>> = {
  high: 'desktop',
  medium: 'mobile',
  low: 'balanced',
};

export interface Device {
  isTouch: boolean;
  /** Nazwa karty graficznej, o ile przeglądarka ją podaje. */
  renderer: string;
}

/** Układy w telefonach, które mają zapas na profil wysoki. Reszta zaczyna od zrównoważonego. */
const STRONG_MOBILE = /apple (gpu|a1[4-9]|a[2-9]\d|m\d)|adreno.*\b[78]\d\d|immortalis|mali-g[67]1\d|xclipse/i;
const INTEGRATED = /intel|iris|uhd graphics|vega|radeon\(tm\) graphics|swiftshader|basic render/i;

/**
 * Profil na start. Wybór gracza ma pierwszeństwo, a potem liczy się karta graficzna. Pomiar w
 * trakcie gry i tak dopasowuje obraz dalej.
 */
export function chooseQuality(
  saved: string | null,
  { isTouch, renderer }: Device,
): Quality {
  const wanted = saved === null ? undefined : (OLD_NAMES[saved] ?? saved);
  const known = PROFILE_NAMES.find((name) => name === wanted);
  if (known !== undefined) {
    return PROFILES[known];
  }
  if (isTouch) {
    return STRONG_MOBILE.test(renderer) ? PROFILES.mobile : PROFILES.balanced;
  }
  if (INTEGRATED.test(renderer)) {
    // Laptop ma pamięć na pełne pliki, a jego karta tylko mniej pikseli i lżejsze efekty.
    const { map, pix, mol, home, plants, scrap } = DESKTOP;
    return { ...MOBILE, map, pix, mol, home, plants, scrap };
  }
  return DESKTOP;
}

/** Pyta o kartę na chwilowym płótnie, bo profil trzeba znać przed startem silnika. */
function findRenderer(): string {
  try {
    const gl = document
      .createElement('canvas')
      .getContext('webgl2', { powerPreference: 'high-performance' });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name: unknown = gl?.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

export function loadQuality(): Quality {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Tryb prywatny może blokować zapis. Zostaje wybór automatyczny.
  }
  return chooseQuality(saved, {
    isTouch: window.matchMedia('(hover: none) and (pointer: coarse)').matches,
    renderer: saved === null ? findRenderer() : '',
  });
}

export function saveQuality(name: ProfileName): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, name);
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}

/**
 * `full`: wszystkie efekty. `clean`: bez okluzji otoczenia. `light`: odbicia odświeżają się
 * rzadziej, a krawędzie mają dwie próbki. Nawet wtedy liście i postacie są gładkie.
 */
export type Detail = 'full' | 'clean' | 'light';

export interface DetailStep {
  /** Ułamek pełnej rozdzielczości świata 3D. Napisy i gotowy obraz mają zawsze pełną. */
  scale: number;
  detail: Detail;
}

const DYNAMIC_KEY = 'kernel-3d-dynamic';

/** Czy gra może sama ograniczać efekty i rozdzielczość, gdy brakuje płynności. */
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
const STEP_KEY = 'kernel-3d-detail-3';

/** Stopień, na którym gra działała płynnie ostatnim razem, osobno dla każdego profilu. */
export function loadStep(name: ProfileName): number {
  try {
    const [saved, step] = (window.localStorage.getItem(STEP_KEY) ?? '').split(' ');
    // Chwilowe przegrzanie laptopa nie może zepsuć obrazu na zawsze, więc start jest o stopień lepszy.
    return saved === name ? Math.max(0, (Number(step) || 0) - 1) : 0;
  } catch {
    return 0;
  }
}

export function saveStep(name: ProfileName, step: number): void {
  try {
    window.localStorage.setItem(STEP_KEY, `${name} ${String(step)}`);
  } catch {
    // Bez zapisu gra przy następnym uruchomieniu znów sama dobierze stopień.
  }
}

/** Sekundy gry po wczytaniu, których strażnik płynności nie ocenia. */
const GRACE = 3;
/** Długość jednego pomiaru w sekundach. */
const WINDOW = 1.5;
/** O tyle musi urosnąć płynność, żeby obniżenie stopnia miało sens. */
const USEFUL_GAIN = 1.04;
/** Tyle sekund gra nie próbuje znowu, gdy mniejszy obraz niczego nie przyspieszył. */
const REST = 60;

/**
 * Pilnuje płynności: gdy klatki są stale za długie, najpierw ogranicza efekty, a dopiero potem
 * rozdzielczość świata. Gdy jest zapas, wraca krok po kroku do pełnego obrazu. Jeśli mniejszy
 * obraz nie pomaga, bo hamuje procesor albo tryb oszczędny telefonu, zostawia pełny.
 */
export class ResolutionGovernor {
  static readonly STEPS: readonly DetailStep[] = [
    { scale: 1, detail: 'full' },
    { scale: 1, detail: 'clean' },
    { scale: 1, detail: 'light' },
    { scale: 0.9, detail: 'light' },
    { scale: 0.8, detail: 'light' },
    { scale: 0.7, detail: 'light' },
    { scale: 0.62, detail: 'light' },
  ];
  #step: number;
  readonly #samples: number[] = [];
  #time = 0;
  #calmTime = 0;
  #wasSlow = false;
  /** Po nieudanym powrocie do wyższego stopnia następna próba czeka dłużej. */
  #patience = 8;
  /** Wczytywanie okolicy zaraz po starcie nie świadczy o wydajności karty. */
  #grace = GRACE;
  #isOn = true;
  /** Płynność i stopień sprzed serii obniżek. */
  #before: { fps: number; step: number; drops: number } | undefined;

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
    this.#restart(0);
    this.#before = undefined;
  }

  #restart(grace: number): void {
    this.#samples.length = 0;
    this.#time = 0;
    this.#wasSlow = false;
    this.#grace = grace;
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
    this.#samples.push(elapsed);
    this.#time += elapsed;
    if (this.#time < WINDOW) {
      return false;
    }
    const window = this.#time;
    const fps = steadyFps(this.#samples);
    this.#samples.length = 0;
    this.#time = 0;
    const isSlow = fps < this.targetFps * 0.87;
    // Pojedyncze zacięcie nie wystarcza. Dopiero drugi wolny pomiar z rzędu zmienia obraz.
    const isStillSlow = isSlow && this.#wasSlow;
    this.#wasSlow = isSlow;
    if (isStillSlow) {
      return this.#lower(fps);
    }
    if (!isSlow) {
      this.#before = undefined;
    }
    this.#calmTime = fps >= this.targetFps * 0.95 ? this.#calmTime + window : 0;
    if (this.#step > 0 && this.#calmTime > this.#patience) {
      this.#calmTime = 0.001;
      this.#step--;
      return true;
    }
    return false;
  }

  #lower(fps: number): boolean {
    const last = ResolutionGovernor.STEPS.length - 1;
    this.#before ??= { fps, step: this.#step, drops: 0 };
    if (this.#before.drops > 0 && this.#step >= Math.min(last, this.#before.step + 4)) {
      if (fps < this.#before.fps * USEFUL_GAIN) {
        // Mniejszy obraz nic nie dał, więc hamuje coś innego niż karta graficzna.
        this.#step = this.#before.step;
        this.#before = undefined;
        this.#calmTime = 0;
        this.#restart(REST);
        return true;
      }
    }
    if (this.#step >= last) {
      return false;
    }
    if (this.#calmTime > 0 && this.#calmTime < 6) {
      this.#patience = Math.min(120, this.#patience * 2);
    }
    this.#calmTime = 0;
    // Przy bardzo niskiej płynności gracz nie czeka na kolejne małe kroki.
    this.#step = Math.min(last, this.#step + (fps < this.targetFps * 0.6 ? 3 : 1));
    this.#before.drops += 1;
    return true;
  }
}

/** Płynność bez pojedynczych zacięć: najdłuższe pięć procent klatek nie wchodzi do średniej. */
function steadyFps(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const kept = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.95)));
  return kept.length / kept.reduce((sum, value) => sum + value, 0);
}
