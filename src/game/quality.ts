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

/** `sharp` dla komputera, `smooth` dla telefonu. */
export type Guard = 'sharp' | 'smooth';

export interface Quality {
  profile: ProfileName;
  name: QualityName;
  map: 'The_Bin.glb' | 'The_Bin_Lite.glb';
  /** Postacie. Lekkie mają te same siatki i ruchy, a tekstury 1024 zamiast 2048. */
  pix: 'Pix.glb' | 'Pix_Lite.glb';
  mol: 'Mol.glb' | 'Mol_Lite.glb';
  /** Meble domu Patcha. Plik lekki ma tekstury o połowę mniejsze i prostsze siatki. */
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
  /** Czy przy braku płynności ważniejszy jest ostry obraz, czy równe klatki. */
  guard: Guard;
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
  guard: 'sharp',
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
  guard: 'smooth',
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
  guard: 'smooth',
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
export function chooseQuality(saved: string | null, device: Device): Quality {
  // O strażniku decyduje urządzenie, a nie profil: na dużym ekranie mały obraz od razu widać.
  return { ...chooseProfile(saved, device), guard: device.isTouch ? 'smooth' : 'sharp' };
}

function chooseProfile(saved: string | null, { isTouch, renderer }: Device): Quality {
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

const RESOLUTION_KEY = 'kernel-3d-resolution';

/** Rozdzielczości świata do wyboru w ustawieniach, jako ułamek rozdzielczości profilu. */
export const RESOLUTIONS = [1, 0.9, 0.85, 0.8] as const;
export type Resolution = (typeof RESOLUTIONS)[number] | 'auto';

/** Stała rozdzielczość wybrana przez gracza albo `auto`, czyli decyzja strażnika. */
export function loadResolution(): Resolution {
  try {
    const saved = Number(window.localStorage.getItem(RESOLUTION_KEY));
    return RESOLUTIONS.find((value) => value === saved) ?? 'auto';
  } catch {
    return 'auto';
  }
}

export function saveResolution(resolution: Resolution): void {
  try {
    window.localStorage.setItem(RESOLUTION_KEY, String(resolution));
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}

const LIMIT_KEY = 'kernel-3d-fps';

/** Limity klatek do wyboru. `display` to częstotliwość ekranu. */
export const FRAME_LIMITS = [30, 60, 'display'] as const;
export type FrameLimit = (typeof FRAME_LIMITS)[number];

/** Limit wybrany przez gracza. Bez wyboru obowiązuje limit profilu. */
export function loadFrameLimit({ maxFps }: Quality): FrameLimit {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(LIMIT_KEY);
  } catch {
    // Tryb prywatny może blokować zapis.
  }
  const known = FRAME_LIMITS.find((limit) => String(limit) === saved);
  return known ?? (maxFps === 30 ? 30 : 'display');
}

export function saveFrameLimit(limit: FrameLimit): void {
  try {
    window.localStorage.setItem(LIMIT_KEY, String(limit));
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}

/** Cel strażnika. Przy limicie 30 klatek równa gra nie może uchodzić za zbyt wolną. */
export function targetFor(quality: Quality, limit: FrameLimit): number {
  return limit === 'display' ? quality.targetFps : Math.min(quality.targetFps, limit);
}

/** Nowa nazwa, bo dawne stopnie znaczyły co innego i trzymały obraz w niskiej rozdzielczości. */
const STEP_KEY = 'kernel-3d-detail-3';

/**
 * Stopień, na którym gra działała płynnie ostatnim razem, osobno dla każdego profilu. Komputer
 * zaczyna zawsze od pełnego obrazu, więc chwilowe spowolnienie nie przechodzi na następną grę.
 */
export function loadStep({ profile, guard }: Quality): number {
  if (guard === 'sharp') {
    return 0;
  }
  try {
    const [saved, step] = (window.localStorage.getItem(STEP_KEY) ?? '').split(' ');
    // Chwilowe przegrzanie telefonu nie może zepsuć obrazu na zawsze, więc start jest o stopień lepszy.
    return saved === profile ? Math.max(0, (Number(step) || 0) - 1) : 0;
  } catch {
    return 0;
  }
}

export function saveStep({ profile, guard }: Quality, step: number): void {
  if (guard === 'sharp') {
    return;
  }
  try {
    window.localStorage.setItem(STEP_KEY, `${profile} ${String(step)}`);
  } catch {
    // Bez zapisu gra przy następnym uruchomieniu znów sama dobierze stopień.
  }
}

/** Długość jednego pomiaru w sekundach. */
const WINDOW = 1.5;
/** Tyle sekund gra nie próbuje znowu, gdy mniejszy obraz niczego nie przyspieszył. */
const REST = 60;
/** Tyle sekund równej gry wystarcza, żeby spróbować lepszego obrazu. */
const PATIENCE = 8;
/** Obniżka tak krótko po powrocie znaczy, że powrót był za wczesny. */
const TOO_EARLY = 10;
/** Tyle ostatnich zmian pamięta strażnik. */
const HISTORY = 200;

/** Jak strażnik pilnuje płynności. */
interface Policy {
  /** Sekundy po wczytaniu, których się nie ocenia: karta dopiero się rozpędza. */
  grace: number;
  steps: readonly DetailStep[];
  /** Ułamek docelowej płynności, poniżej którego wolno zmniejszyć obraz. Efekty mają 0,87. */
  slowForPixels: number;
  /** Przy bardzo niskiej płynności przeskakuje kilka stopni naraz. */
  canJump: boolean;
  /**
   * Po ilu obniżkach sprawdza się, czy cokolwiek dały. Bez liczby ocenia się każde zmniejszenie
   * obrazu z osobna.
   */
  judgeAfter?: number;
  /** Tyle razy musiała wzrosnąć płynność, żeby obniżka została. */
  usefulGain: number;
  /** Gdy JavaScript zajmuje większą część klatki, mniejszy obraz jej nie skróci. */
  cpuBound: number;
  /** Najdłuższa przerwa po obniżkach bez zysku. Każda kolejna jest dwa razy dłuższa. */
  longestRest: number;
  /** Najdłuższe czekanie z powrotem do lepszego obrazu. */
  longestPatience: number;
}

const POLICIES: Readonly<Record<Guard, Policy>> = {
  /**
   * Komputer z dużym ekranem. Najpierw znika okluzja, a świat nigdy nie schodzi poniżej 85%, bo
   * niżej wracają ziarno i ząbki. Zmniejszenie obrazu wymaga wyraźnego braku płynności.
   */
  sharp: {
    grace: 8,
    steps: [
      { scale: 1, detail: 'full' },
      { scale: 1, detail: 'clean' },
      { scale: 0.92, detail: 'clean' },
      { scale: 0.85, detail: 'clean' },
    ],
    slowForPixels: 0.75,
    canJump: false,
    usefulGain: 1.04,
    cpuBound: 0.8,
    longestRest: 240,
    longestPatience: 120,
  },
  /** Telefon. Gęste piksele ukrywają mniejszy obraz, a płynność i chłodny telefon są ważniejsze. */
  smooth: {
    grace: 3,
    steps: [
      { scale: 1, detail: 'full' },
      { scale: 1, detail: 'clean' },
      { scale: 1, detail: 'light' },
      { scale: 0.9, detail: 'light' },
      { scale: 0.8, detail: 'light' },
      { scale: 0.7, detail: 'light' },
      { scale: 0.62, detail: 'light' },
    ],
    slowForPixels: 0.87,
    canJump: true,
    judgeAfter: 4,
    usefulGain: 1.04,
    cpuBound: Infinity,
    longestRest: REST,
    longestPatience: PATIENCE,
  },
};

/** Jedna automatyczna zmiana jakości, do raportu. */
export interface Transition {
  /** Sekundy gry od startu strażnika. */
  at: number;
  from: number;
  to: number;
  /** Płynność, która wywołała zmianę. */
  fps: number;
  reason: 'wolno' | 'zapas' | 'bez zysku';
  /** Płynność po zmianie. Pojawia się po następnym pomiarze. */
  after?: number;
}

/**
 * Pilnuje płynności: gdy klatki są stale za długie, najpierw ogranicza efekty, a dopiero potem
 * rozdzielczość świata. Gdy jest zapas, wraca krok po kroku do pełnego obrazu. Jeśli mniejszy
 * obraz nie pomaga, bo hamuje procesor albo tryb oszczędny, przywraca poprzedni.
 */
export class ResolutionGovernor {
  readonly #policy: Policy;
  #step: number;
  readonly #samples: number[] = [];
  #time = 0;
  #busy = 0;
  #clock = 0;
  #calmTime = 0;
  #wasSlow = false;
  /** Po nieudanym powrocie do wyższego stopnia następna próba czeka dłużej. */
  #patience = PATIENCE;
  /** Chwila ostatniego powrotu do lepszego obrazu. */
  #raisedAt = -Infinity;
  #rest = REST;
  /** Wczytywanie okolicy zaraz po starcie nie świadczy o wydajności karty. */
  #grace: number;
  #isOn = true;
  /** Rozdzielczość wybrana przez gracza. Strażnik zmienia wtedy tylko efekty. */
  #fixedScale: number | undefined;
  /** Płynność i stopień sprzed serii obniżek. */
  #before: { fps: number; step: number; drops: number } | undefined;
  /** Ostatnie zmiany, od najstarszej. */
  readonly history: Transition[] = [];

  constructor(
    private target: number,
    firstStep = 0,
    guard: Guard = 'smooth',
  ) {
    this.#policy = POLICIES[guard];
    this.#grace = this.#policy.grace;
    this.#step = Math.max(0, Math.min(this.#policy.steps.length - 1, firstStep));
  }

  get steps(): readonly DetailStep[] {
    return this.#policy.steps;
  }

  get step(): number {
    return this.#step;
  }

  get scale(): number {
    return this.#fixedScale ?? this.steps[this.#step]?.scale ?? 1;
  }

  get detail(): Detail {
    return this.steps[this.#step]?.detail ?? 'full';
  }

  get targetFps(): number {
    return this.target;
  }

  set targetFps(fps: number) {
    this.target = fps;
    this.#restart(0);
    this.#before = undefined;
  }

  get fixedScale(): number | undefined {
    return this.#fixedScale;
  }

  set fixedScale(scale: number | undefined) {
    this.#fixedScale = scale;
    this.#step = Math.min(this.#step, this.#lastStep);
    this.#restart(0);
    this.#before = undefined;
  }

  get isOn(): boolean {
    return this.#isOn;
  }

  /** Wyłączony zostawia wszystkie efekty i wybraną rozdzielczość. */
  set isOn(isOn: boolean) {
    this.#isOn = isOn;
    if (!isOn) {
      this.#step = 0;
    }
    this.#restart(0);
    this.#before = undefined;
  }

  /** Najniższy dozwolony stopień. Przy stałej rozdzielczości kończą go same efekty. */
  get #lastStep(): number {
    const last = this.steps.length - 1;
    if (this.#fixedScale === undefined) {
      return last;
    }
    const firstSmaller = this.steps.findIndex(({ scale }) => scale < 1);
    return firstSmaller < 0 ? last : firstSmaller - 1;
  }

  #restart(grace: number): void {
    this.#samples.length = 0;
    this.#time = 0;
    this.#busy = 0;
    this.#wasSlow = false;
    this.#calmTime = 0;
    this.#grace = grace;
  }

  #change(to: number, fps: number, reason: Transition['reason']): true {
    this.history.push({
      at: Math.round(this.#clock * 10) / 10,
      from: this.#step,
      to,
      fps: Math.round(fps * 10) / 10,
      reason,
    });
    if (this.history.length > HISTORY) {
      this.history.shift();
    }
    this.#step = to;
    return true;
  }

  /**
   * `elapsed` to czas klatki, a `busy` praca JavaScriptu w poprzedniej, w sekundach. Zwraca true,
   * gdy zmienił się stopień szczegółów.
   */
  update(elapsed: number, busy = 0): boolean {
    this.#clock += elapsed;
    if (!this.#isOn) {
      return false;
    }
    // Długie przerwy (ukryta karta, wczytywanie) nie świadczą o wydajności, a klatki tuż po nich też.
    if (elapsed > 0.25) {
      this.#samples.length = 0;
      this.#time = 0;
      this.#busy = 0;
      this.#wasSlow = false;
      this.#grace = Math.max(this.#grace, 1);
      return false;
    }
    if (this.#grace > 0) {
      this.#grace -= elapsed;
      return false;
    }
    this.#samples.push(elapsed);
    this.#time += elapsed;
    this.#busy += busy;
    if (this.#time < WINDOW) {
      return false;
    }
    const window = this.#time;
    const fps = steadyFps(this.#samples);
    const isCpuBound = this.#busy > window * this.#policy.cpuBound;
    this.#samples.length = 0;
    this.#time = 0;
    this.#busy = 0;
    const newest = this.history.at(-1);
    if (newest !== undefined) {
      newest.after ??= Math.round(fps * 10) / 10;
    }
    const isSlow = fps < this.target * 0.87;
    // Pojedyncze zacięcie nie wystarcza. Dopiero drugi wolny pomiar z rzędu zmienia obraz.
    const isStillSlow = isSlow && this.#wasSlow;
    this.#wasSlow = isSlow;
    if (isStillSlow && !isCpuBound) {
      return this.#lower(fps);
    }
    if (!isSlow) {
      this.#before = undefined;
      this.#rest = REST;
    }
    this.#calmTime = fps >= this.target * 0.95 ? this.#calmTime + window : 0;
    if (this.#step > 0 && this.#calmTime > this.#patience) {
      this.#calmTime = 0;
      this.#raisedAt = this.#clock;
      return this.#change(this.#step - 1, fps, 'zapas');
    }
    return false;
  }

  #lower(fps: number): boolean {
    const { judgeAfter, usefulGain, slowForPixels, canJump } = this.#policy;
    const last = this.#lastStep;
    this.#before ??= { fps, step: this.#step, drops: 0 };
    const before = this.#before;
    const isJudged =
      judgeAfter === undefined
        ? (this.steps[this.#step]?.scale ?? 1) < 1
        : this.#step >= Math.min(last, before.step + judgeAfter);
    if (before.drops > 0 && isJudged) {
      if (fps < before.fps * usefulGain) {
        // Mniejszy obraz nic nie dał, więc hamuje coś innego niż karta graficzna.
        this.#before = undefined;
        this.#restart(this.#rest);
        this.#rest = Math.min(this.#policy.longestRest, this.#rest * 2);
        return before.step !== this.#step && this.#change(before.step, fps, 'bez zysku');
      }
      if (judgeAfter === undefined) {
        // Ta obniżka pomogła. Następną ocenia się osobno, bo gracz mógł wejść w gęstszy las.
        this.#before = { fps, step: this.#step, drops: 0 };
      }
    }
    const next = Math.min(last, this.#step + (canJump && fps < this.target * 0.6 ? 3 : 1));
    const isSmaller = (this.steps[next]?.scale ?? 1) < (this.steps[this.#step]?.scale ?? 1);
    if (next === this.#step || (isSmaller && fps >= this.target * slowForPixels)) {
      if (judgeAfter === undefined) {
        this.#before = undefined;
      }
      this.#calmTime = 0;
      return false;
    }
    const isTooEarly = this.#clock - this.#raisedAt < TOO_EARLY;
    this.#patience = isTooEarly
      ? Math.min(this.#policy.longestPatience, this.#patience * 2)
      : PATIENCE;
    this.#calmTime = 0;
    this.#before.drops += 1;
    return this.#change(next, fps, 'wolno');
  }
}

/** Płynność bez pojedynczych zacięć: najdłuższe pięć procent klatek nie wchodzi do średniej. */
function steadyFps(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const kept = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.95)));
  return kept.length / kept.reduce((sum, value) => sum + value, 0);
}
