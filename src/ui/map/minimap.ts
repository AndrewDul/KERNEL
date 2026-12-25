import { onLanguageChange, t } from '../../i18n/index.js';
import { button, create, setHidden, setText } from '../dom.js';
import { CORNERS, loadMinimap, saveMinimap, type Corner } from './corner.js';
import { mapFile, metresBetween, type MapPoint, type MapState } from './mapState.js';
import { DISC_RADIUS, MinimapPainter } from './minimapPainter.js';
import { screenAngle, toScreen, type MapSheet } from './projection.js';
import { ELEVATION_SIN } from '../../game/view.js';

/** Rysunek ma własne jednostki, a CSS skaluje go do ekranu. */
const BOX = { width: 460, height: 380, pictureHeight: 304 } as const;
const DISC = { x: 230, y: 190, radius: 191, thickness: 20 } as const;
const EMITTER_Y = 354;
const UNITS_PER_METRE = DISC.radius / DISC_RADIUS;
/** Najkrótszy odstęp między odświeżeniami w milisekundach. Pix idzie tu kilka pikseli na sekundę. */
const REFRESH = 30;
/** Cel bliżej niż tyle metrów od krawędzi dysku ma już okrąg na mapie zamiast strzałki. */
const GOAL_MARGIN = 1.5;
/** Rozmiar kadru w pliku medusa.webp w metrach. */
const MEDUSA_SIZE = 9;

const SVG = 'http://www.w3.org/2000/svg';

function shape(name: string, attributes: Readonly<Record<string, string | number>>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

function drawing(className: string, ...children: SVGElement[]): SVGElement {
  const svg = shape('svg', {
    viewBox: `0 0 ${String(BOX.width)} ${String(BOX.height)}`,
    class: className,
    'aria-hidden': 'true',
  });
  svg.append(...children);
  return svg;
}

/** Mini mapka: hologram okolicy Pixa nad projektorem, w wybranym rogu ekranu. */
export class Minimap {
  readonly element = create('section', 'minimap');
  readonly #settings = loadMinimap();
  readonly #body = create('div', 'minimap-body');
  readonly #medusas = create('div', 'minimap-medusas');
  readonly #pix = shape('path', { d: 'M2.9 0L-1.75 1.35L-1 0L-1.75-1.35z', class: 'minimap-pix' });
  readonly #goal = createGoalSign();
  /** Cel misji drukarki widać zawsze, także obok celu głównego. */
  readonly #quest = createGoalSign('quest');
  readonly #waypoint = createGoalSign('waypoint');
  readonly #toggle: HTMLButtonElement;
  readonly #choose: HTMLButtonElement;
  readonly #options = create('div', 'minimap-options glass');
  readonly #corners: ReadonlyMap<Corner, HTMLButtonElement>;
  readonly #painter: MinimapPainter | undefined;
  /** Szerokość rysunku na ekranie. Odczyt układu strony w każdej klatce byłby kosztowny. */
  #width = 0;
  /** Zajęty prostokąt ekranu, liczony od nowa po zmianie rozmiaru albo rogu. */
  #area: DOMRect | undefined;
  #updatedAt = -Infinity;
  /** Strzałka celu jest wyłączona razem ze śledzeniem misji. */
  isGoalOn = true;

  constructor(sheet: MapSheet, isLight: boolean, openMap: () => void) {
    this.#painter = createPainter(sheet, isLight);
    const marks = drawing(
      'minimap-marks',
      this.#pix,
      this.#waypoint.element,
      this.#quest.element,
      this.#goal.element,
    );
    const open = button('minimap-open', undefined, openMap);
    this.#body.append(drawing('minimap-base', ...base()));
    if (this.#painter !== undefined) {
      this.#body.append(this.#painter.canvas);
    }
    // Poświata krawędzi ma osobny rysunek, żeby ruch strzałek nie malował jej od nowa.
    this.#body.append(
      drawing('minimap-front', rim(DISC.y)),
      this.#medusas,
      marks,
      this.#waypoint.metres,
      this.#quest.metres,
      this.#goal.metres,
      open,
    );

    this.#toggle = button('glass minimap-toggle', undefined, () => {
      this.toggle();
    });
    this.#toggle.append(create('kbd', 'for-mouse', 'M'), setText(create('span'), 'map.minimap'));
    this.#choose = button('glass minimap-choose', undefined, () => {
      this.#showOptions(!this.areOptionsOpen);
    });
    this.#choose.append(cornerIcon(undefined));
    this.#corners = new Map(
      CORNERS.map((corner) => {
        const option = button('', undefined, () => {
          this.#settings.corner = corner;
          this.#showOptions(false);
          this.#apply();
          saveMinimap(this.#settings);
        });
        option.append(cornerIcon(corner));
        return [corner, option];
      }),
    );
    this.#options.setAttribute('role', 'group');
    this.#options.append(...this.#corners.values());
    this.element.append(
      this.#body,
      create('div', 'minimap-controls', this.#toggle, this.#choose, this.#options),
    );
    const name = (): void => {
      open.setAttribute('aria-label', t('map.open'));
      this.#choose.setAttribute('aria-label', t('map.move'));
      this.#choose.title = t('map.move');
      this.#options.setAttribute('aria-label', t('map.move'));
      for (const [corner, option] of this.#corners) {
        option.setAttribute('aria-label', t(`map.${corner}`));
        option.title = t(`map.${corner}`);
      }
    };
    name();
    onLanguageChange(name);
    new ResizeObserver(([entry]) => {
      this.#resize(entry?.contentRect.width ?? 0);
    }).observe(this.#body);
    // Kliknięcie obok zamyka wysunięte opcje.
    window.addEventListener('pointerdown', ({ target }) => {
      if (this.areOptionsOpen && !(target instanceof Node && this.element.contains(target))) {
        this.#showOptions(false);
      }
    });
    window.addEventListener('resize', () => {
      this.#area = undefined;
    });
    this.#showOptions(false);
    this.#apply();
  }

  get areOptionsOpen(): boolean {
    return !this.#options.inert;
  }

  covers(x: number, y: number): boolean {
    if (!this.#settings.isOpen) {
      return false;
    }
    const { left, right, top, bottom } = (this.#area ??= this.element.getBoundingClientRect());
    return x > left && x < right && y > top && y < bottom;
  }

  closeOptions(): void {
    this.#showOptions(false);
  }

  toggle(): void {
    this.#settings.isOpen = !this.#settings.isOpen;
    this.#showOptions(false);
    this.#apply();
    saveMinimap(this.#settings);
  }

  update(state: MapState): void {
    const now = performance.now();
    if (!this.#settings.isOpen || this.#width === 0 || now - this.#updatedAt < REFRESH) {
      return;
    }
    this.#updatedAt = now;
    const { pix } = state;
    const canvas = this.#painter?.canvas;
    if (canvas !== undefined) {
      const ratio = canvas.width / BOX.width;
      this.#painter?.draw(pix, DISC.x * ratio, DISC.y * ratio, UNITS_PER_METRE * ratio);
    }

    // Strzałka leży na podłodze, więc obraca się w tym samym rzucie co mapa.
    const forward = toScreen(Math.sin(pix.yaw), 0, Math.cos(pix.yaw));
    const side = toScreen(Math.cos(pix.yaw), 0, -Math.sin(pix.yaw));
    const matrix = [forward.x, forward.y, side.x, side.y].map((value) =>
      (value * UNITS_PER_METRE).toFixed(3),
    );
    this.#pix.setAttribute(
      'transform',
      `matrix(${matrix.join(' ')} ${String(DISC.x)} ${String(DISC.y)})`,
    );
    showSign(this.#goal, state.pix, this.isGoalOn ? state.goal : undefined);
    showSign(this.#quest, state.pix, state.quest);
    showSign(this.#waypoint, state.pix, state.waypoint);
    this.#showMedusas(state);
  }

  #showMedusas({ pix, medusas }: MapState): void {
    while (this.#medusas.childElementCount < medusas.length) {
      const picture = create('img');
      picture.src = mapFile('medusa.webp');
      picture.alt = '';
      this.#medusas.append(create('div', '', picture, create('i')));
    }
    const scale = (UNITS_PER_METRE * this.#width) / BOX.width;
    for (const [index, element] of [...this.#medusas.children].entries()) {
      const medusa = medusas[index];
      if (!(element instanceof HTMLElement)) {
        continue;
      }
      const isNear =
        medusa !== undefined &&
        Math.hypot(medusa.x - pix.x, medusa.z - pix.z) < DISC_RADIUS;
      setHidden(element, !isNear);
      if (isNear) {
        const at = toScreen(medusa.x - pix.x, medusa.y - pix.y, medusa.z - pix.z);
        const x = (DISC.x * this.#width) / BOX.width + at.x * scale;
        const y = (DISC.y * this.#width) / BOX.width + at.y * scale;
        element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        element.style.opacity = (medusa.fade ?? 1).toFixed(2);
      }
    }
  }

  #resize(width: number): void {
    this.#width = width;
    this.#area = undefined;
    this.#medusas.style.setProperty(
      '--medusa',
      `${((MEDUSA_SIZE * UNITS_PER_METRE * width) / BOX.width).toFixed(1)}px`,
    );
    const canvas = this.#painter?.canvas;
    if (canvas !== undefined && width > 0) {
      const ratio = Math.min(2, window.devicePixelRatio);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round((canvas.width * BOX.pictureHeight) / BOX.width);
    }
    this.#updatedAt = -Infinity;
  }

  #apply(): void {
    const { corner, isOpen } = this.#settings;
    this.#area = undefined;
    this.element.dataset['corner'] = corner;
    this.element.classList.toggle('closed', !isOpen);
    this.#toggle.setAttribute('aria-pressed', String(isOpen));
    for (const [name, option] of this.#corners) {
      option.setAttribute('aria-pressed', String(name === corner));
    }
  }

  #showOptions(isShown: boolean): void {
    this.#options.inert = !isShown;
    this.#choose.setAttribute('aria-expanded', String(isShown));
  }
}

interface GoalSign {
  element: SVGElement;
  ring: SVGElement;
  arrow: SVGElement;
  metres: HTMLElement;
}

function createGoalSign(kind = ''): GoalSign {
  const element = shape('g', { class: `minimap-goal ${kind}`.trim() });
  const ring = shape('ellipse', { rx: 13, ry: 7.5 });
  const arrow = shape('path', { d: 'M-9-11L13 0L-9 11L-4 0z' });
  element.append(ring, arrow);
  return { element, ring, arrow, metres: create('span', `minimap-metres ${kind}`.trim()) };
}

/** Okrąg na mapie albo strzałka na jej krawędzi i odległość w metrach. */
function showSign(
  { ring, arrow, metres: label }: GoalSign,
  pix: MapState['pix'],
  goal: MapPoint | undefined,
): void {
  ring.style.display = arrow.style.display = 'none';
  setHidden(label, goal === undefined);
  if (goal === undefined) {
    return;
  }
  const metres = metresBetween(pix, goal);
  const isNear = Math.hypot(goal.x - pix.x, goal.z - pix.z) < DISC_RADIUS - GOAL_MARGIN;
  let x: number;
  let y: number;
  if (isNear) {
    const at = toScreen(goal.x - pix.x, goal.y - pix.y, goal.z - pix.z);
    x = DISC.x + at.x * UNITS_PER_METRE;
    y = DISC.y + at.y * UNITS_PER_METRE;
    ring.style.display = '';
    ring.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  } else {
    const angle = screenAngle({ x: goal.x - pix.x, z: goal.z - pix.z });
    // Strzałka obiega elipsę dysku tuż za jego krawędzią.
    const reach =
      (DISC.radius + 14) / Math.hypot(Math.cos(angle), Math.sin(angle) / ELEVATION_SIN);
    x = DISC.x + Math.cos(angle) * reach;
    y = DISC.y + Math.sin(angle) * reach;
    arrow.style.display = '';
    arrow.setAttribute(
      'transform',
      `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((angle * 180) / Math.PI).toFixed(1)})`,
    );
  }
  const text = t('hud.meters', { n: metres });
  if (label.textContent !== text) {
    label.textContent = text;
  }
  const left = Math.max(26, Math.min(BOX.width - 26, x));
  label.style.left = `${((left / BOX.width) * 100).toFixed(2)}%`;
  label.style.top = `${(((y - 30) / BOX.height) * 100).toFixed(2)}%`;
}

/** Bez WebGL albo plików mapy zostaje sam dysk ze znacznikami, a gra działa dalej. */
function createPainter(sheet: MapSheet, isLight: boolean): MinimapPainter | undefined {
  try {
    const painter = new MinimapPainter(sheet);
    painter.load(isLight).catch((error: unknown) => {
      console.error('Nie udało się wczytać mini mapki.', error);
    });
    return painter;
  } catch (error) {
    console.error('Nie udało się uruchomić mini mapki.', error);
    return undefined;
  }
}

/** Przednia krawędź dysku na podanej wysokości rysunku. */
function rim(y: number): SVGElement {
  const { x, radius } = DISC;
  const depth = radius * ELEVATION_SIN;
  return shape('path', {
    d: `M${String(x - radius)} ${String(y)}A${String(radius)} ${depth.toFixed(1)} 0 0 0 ${String(x + radius)} ${String(y)}`,
    class: 'minimap-rim',
  });
}

/** Projektor, wiązka i bok dysku. */
function base(): SVGElement[] {
  const { x, y, radius, thickness } = DISC;
  const depth = radius * ELEVATION_SIN;
  const top = y + thickness + 30;
  const half = radius * 0.93;
  const beam = (id: string): SVGElement => {
    const gradient = shape('linearGradient', { id, x1: 0, y1: 1, x2: 0, y2: 0 });
    gradient.append(
      shape('stop', { offset: 0, 'stop-color': '#83daff', 'stop-opacity': 0.5 }),
      shape('stop', { offset: 1, 'stop-color': '#83daff', 'stop-opacity': 0.03 }),
    );
    return gradient;
  };
  const rays = Array.from({ length: 33 }, (_, index) => {
    const share = (index - 16) / 16;
    return shape('line', {
      x1: x + share * 8,
      y1: EMITTER_Y,
      x2: x + share * half,
      y2: top,
      class: 'minimap-ray',
      opacity: (0.12 + 0.3 * Math.abs(Math.sin(index * 7.3))).toFixed(2),
    });
  });
  const lines = Array.from({ length: 47 }, (_, index) => {
    const angle = (Math.PI * (index + 1)) / 48;
    const left = x + Math.cos(angle) * radius;
    const edge = y + Math.sin(angle) * depth;
    return shape('line', { x1: left, y1: edge, x2: left, y2: edge + thickness, class: 'minimap-seam' });
  });
  return [
    beam('minimap-beam'),
    shape('path', {
      d: `M${String(x - 9)} ${String(EMITTER_Y)}L${String(x - half)} ${String(top)}H${String(x + half)}L${String(x + 9)} ${String(EMITTER_Y)}z`,
      fill: 'url(#minimap-beam)',
    }),
    ...rays,
    ...[62, 44, 24].map((width) =>
      shape('ellipse', {
        cx: x,
        cy: EMITTER_Y,
        rx: width,
        ry: width * 0.24,
        class: width === 62 ? 'minimap-emitter outer' : 'minimap-emitter',
      }),
    ),
    shape('ellipse', { cx: x, cy: EMITTER_Y, rx: 13, ry: 5, class: 'minimap-lens' }),
    shape('path', {
      d: `M${String(x - radius)} ${String(y)}v${String(thickness)}A${String(radius)} ${depth.toFixed(1)} 0 0 0 ${String(x + radius)} ${String(y + thickness)}v${String(-thickness)}z`,
      class: 'minimap-side',
    }),
    ...lines,
    rim(y + thickness),
  ];
}

/** Ekran z zaznaczonym rogiem. Bez rogu: przycisk wyboru położenia. */
function cornerIcon(corner: Corner | undefined): SVGElement {
  const svg = shape('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(shape('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }));
  if (corner === undefined) {
    svg.append(shape('path', { d: 'M12 8.500v7M8.500 12h7M10.500 9.700 12 8.200l1.500 1.500M10.500 14.300 12 15.800l1.500-1.500' }));
  } else {
    svg.append(
      shape('rect', {
        x: corner.endsWith('left') ? 5.5 : 12.5,
        y: corner.startsWith('top') ? 7.5 : 12,
        width: 6,
        height: 4.5,
        rx: 1,
        class: 'minimap-spot',
      }),
    );
  }
  return svg;
}
