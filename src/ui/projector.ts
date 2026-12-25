import { onLanguageChange, t, type TextKey } from '../i18n/index.js';
import { button, create, setText } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';

type Attributes = Readonly<Record<string, string | number>>;

function shape(
  name: string,
  attributes: Attributes,
  ...children: SVGElement[]
): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  element.append(...children);
  return element;
}

/** Rysunki w kwadracie 48 × 48: `fill` ma lekkie wypełnienie, `solid` pełne, `line` samą linię. */
const PICTURES = {
  bag: [
    ['fill', 'M10 21c0-8 5-12 14-12s14 4 14 12v17a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z'],
    ['line', 'M18 9V7a6 6 0 0 1 12 0v2M10 24h28M20 24v5h8v-5M16 42v-7h16v7'],
  ],
  quest: [
    ['fill', 'M12 9h24a2 2 0 0 1 2 2v29a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z'],
    ['line', 'M18 9V5h12v7H18zM15 21l2.5 2.5L22 19M27 22h6M15 32l2.5 2.5L22 30M27 33h6'],
  ],
  run: [
    ['solid', 'M26.400 8a4.600 4.600 0 1 0 9.200 0a4.600 4.600 0 1 0-9.200 0z'],
    ['bold', 'M27 17l-7 12 8 5-3 10M20 29l-4 8-9 1M27 17l-9-1-5 7M27 17l4 7 8 1'],
    ['line', 'M4 18h6M2 26h7'],
  ],
  dash: [
    ['solid', 'M26 9l16 15-16 15v-9l6-6-6-6z'],
    ['bold', 'M15 13l11 11-11 11'],
    ['line', 'M3 17h7M1 24h13M3 31h7'],
  ],
  camera: [
    [
      'line',
      'M5 15V8a3 3 0 0 1 3-3h7M33 5h7a3 3 0 0 1 3 3v7M43 33v7a3 3 0 0 1-3 3h-7M15 43H8a3 3 0 0 1-3-3v-7',
    ],
    ['line', 'M14 25a10 10 0 1 0 3.500-8.500M17 10v7h7'],
    ['solid', 'M20.800 24a3.200 3.200 0 1 0 6.400 0a3.200 3.200 0 1 0-6.400 0z'],
  ],
  home: [
    ['fill', 'M9 22L24 8l15 14v18a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z'],
    ['line', 'M4 26L24 7l20 19M19 42V29h10v13'],
  ],
  menu: [['bold', 'M9 14h30M9 24h30M9 34h30']],
  battery: [
    ['fill', 'M14 11h20a2 2 0 0 1 2 2v28a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V13a2 2 0 0 1 2-2z'],
    ['line', 'M20 11V6h8v5'],
    ['solid', 'M26 17l-9 12h6l-2 9 10-13h-7z'],
  ],
  owl: [
    ['fill', 'M24 6c10 0 15 7 15 17 0 11-6 19-15 19S9 34 9 23C9 13 14 6 24 6z'],
    ['line', 'M10 12c4-1 10 1 14 7 4-6 10-8 14-7M24 24l-3 5 3 4 3-4z'],
    ['solid', 'M13 21a4 4 0 1 0 8 0a4 4 0 1 0-8 0zM27 21a4 4 0 1 0 8 0a4 4 0 1 0-8 0z'],
  ],
  emp: [
    ['fill', 'M24 13a13 13 0 1 0 0 26a13 13 0 1 0 0-26z'],
    ['line', 'M15 15V7h18v8M24 13a13 13 0 1 0 0 26a13 13 0 1 0 0-26z'],
    ['solid', 'M27 17l-9 11h6l-2 8 9-12h-6z'],
  ],
  bits: [
    ['fill', 'M12 12h24v24H12z'],
    [
      'line',
      'M19 19h10v10H19zM18 12V5M24 12V5M30 12V5M18 43v-7M24 43v-7M30 43v-7M12 18H5M12 24H5M12 30H5M43 18h-7M43 24h-7M43 30h-7',
    ],
  ],
} as const;

export type PictureName = keyof typeof PICTURES;

export function drawing(name: PictureName): SVGElement {
  return shape(
    'svg',
    { viewBox: '0 0 48 48', class: 'hud-picture', 'aria-hidden': 'true' },
    ...PICTURES[name].map(([look, d]) => shape('path', { d, class: look })),
  );
}

let beams = 0;

/** Wiązka światła, która rozszerza się ku górze. Kolor podaje CSS w `--ink`. */
function beam(id: string): SVGElement {
  return shape(
    'linearGradient',
    { id, x1: 0, y1: 1, x2: 0, y2: 0 },
    shape('stop', { offset: 0, class: 'beam-near' }),
    shape('stop', { offset: 0.4, class: 'beam-middle' }),
    shape('stop', { offset: 1, class: 'beam-far' }),
  );
}

/** Szeroki projektor pod oknem. */
export function stageLight(): HTMLElement {
  return create(
    'div',
    'stage-light',
    projector({ width: 460, height: 44, x: 230, y: 32, radius: 52, spread: 210, top: 0, rays: 25 }),
  );
}

export interface ProjectorShape {
  width: number;
  height: number;
  /** Środek i promień poziomy projektora na podłodze. */
  x: number;
  y: number;
  radius: number;
  /** Połowa szerokości wiązki u góry i wysokość, na której się kończy. */
  spread: number;
  top: number;
  rays: number;
}

/** Projektor z wiązką i promieniami, wspólny dla wszystkich hologramów na ekranie gry. */
export function projector(size: ProjectorShape): SVGElement {
  const { width, height, x, y, radius, spread, top, rays } = size;
  const id = `hud-beam-${String(beams++)}`;
  const lens = radius * 0.13;
  const ring = (share: number, name: string): SVGElement =>
    shape('ellipse', {
      cx: x,
      cy: y,
      rx: radius * share,
      ry: radius * share * 0.28,
      class: name,
    });
  return shape(
    'svg',
    {
      viewBox: `0 0 ${String(width)} ${String(height)}`,
      class: 'projector',
      'aria-hidden': 'true',
    },
    beam(id),
    shape('path', {
      d: `M${String(x - lens)} ${String(y)}L${String(x - spread)} ${String(top)}H${String(x + spread)}L${String(x + lens)} ${String(y)}z`,
      fill: `url(#${id})`,
    }),
    ...Array.from({ length: rays }, (_, index) => {
      const share = (index / (rays - 1)) * 2 - 1;
      return shape('line', {
        x1: x + share * lens,
        y1: y,
        x2: x + share * spread * 0.95,
        y2: top + 6,
        class: 'projector-ray',
        opacity: (0.12 + 0.28 * Math.abs(Math.sin(index * 7.3))).toFixed(2),
      });
    }),
    ring(1, 'projector-rim'),
    ring(0.68, 'projector-ring'),
    ring(0.26, 'projector-lens'),
  );
}

const BUTTON: ProjectorShape = {
  width: 100,
  height: 128,
  x: 50,
  y: 113,
  radius: 31,
  spread: 44,
  top: 46,
  rays: 15,
};

export interface HoloButton {
  picture: PictureName;
  label: TextKey;
  /** Klawisz pokazany obok nazwy. Na ekranach dotykowych go nie ma. */
  key?: TextKey | { text: string };
  onClick: () => void;
}

/** Przycisk z ikoną, która unosi się w wiązce projektora, i nazwą pod nim. */
export function holoIcon({ picture, label, key, onClick }: HoloButton): HTMLButtonElement {
  const element = button('hud-holo', undefined, onClick);
  const name = create('span', 'hud-holo-label');
  if (key !== undefined) {
    const cap = create('kbd', 'for-mouse');
    if (typeof key === 'string') {
      setText(cap, key);
    } else {
      cap.textContent = key.text;
    }
    name.append(cap);
  }
  name.append(setText(create('span', 'hud-holo-name'), label));
  element.append(projector(BUTTON), create('span', 'hud-holo-icon', drawing(picture)), name);
  nameButton(element, label);
  return element;
}

/** Na małym ekranie widać samą ikonę, więc nazwę dostaje też czytnik ekranu. */
function nameButton(element: HTMLElement, label: TextKey): void {
  const render = (): void => {
    element.setAttribute('aria-label', t(label));
  };
  render();
  onLanguageChange(render);
}
