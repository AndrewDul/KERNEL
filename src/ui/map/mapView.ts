import { currentObjective, type GoalId } from '../../game/story/quests.js';
import type { StoryState } from '../../game/story/state.js';
import { onLanguageChange, t, type TextKey } from '../../i18n/index.js';
import { create, setText } from '../dom.js';
import { holoButton, INK, setHoloText, setInk } from '../holo.js';
import type { Tracking } from '../questView.js';
import {
  mapFile,
  metresBetween,
  PLACE_OF_GOAL,
  type MapPlaces,
  type MapPoint,
  type MapState,
  type PlaceId,
} from './mapState.js';
import { fromMap, RISE, toMap, type MapSheet } from './projection.js';

const GOAL_NAMES: Readonly<Record<GoalId, TextKey>> = {
  mol: 'map.goal.mol',
  note: 'map.goal.note',
  guardian: 'map.goal.guardian',
  bench: 'name.bench',
  container: 'map.goal.container',
  module: 'inv.module',
  panel: 'name.panel',
};
/** Długości nóżek w metrach mapy The Bin. Na większej mapie rosną razem z nią. Podpisy w tym samym miejscu stają jeden nad drugim. */
const STEMS = { target: 3.4, quest: 6.2, waypoint: 7.8, pix: 9.5, place: 15.5 } as const;
/** Cel misji pobocznej jest żółty, a główny pomarańczowy. */
const QUEST_COLOUR = '#ffe45c';
/** Znacznik wisi tyle metrów nad środkiem kopuły MEDUSY. */
const OVER_MEDUSA = 3.4;

/** Szerokość mapy The Bin, do której dobrano nóżki podpisów. */
const STEM_WIDTH = 190;

/** Duża mapa: makieta całego świata rozdziału z miejscami, Pixem, celem misji i MEDUSAMI. */
export class MapView {
  readonly element = create('section', 'kernel-map');
  readonly #sheet: MapSheet;
  readonly #state: StoryState;
  readonly #tracking: Tracking;
  readonly #current: () => MapState | undefined;
  readonly #marks = create('div', 'kernel-map-marks');
  readonly #model: HTMLElement;
  readonly #mark: (point: MapPoint | undefined) => void;
  /** Następne kliknięcie makiety stawia znacznik. */
  #isPlacing = false;
  readonly #list = create('div', 'kernel-pane kernel-list kernel-map-list');
  /** Niewidoczny napis, z którego projektor bierze szerokość wiązki pod makietą. */
  readonly #projector = create('div', 'holo kernel-map-projector', create('span'));
  readonly #track: HTMLButtonElement;
  #places: MapPlaces | undefined;
  #chosen: PlaceId | undefined;

  constructor(
    sheet: MapSheet,
    state: StoryState,
    tracking: Tracking,
    current: () => MapState | undefined,
    mark: (point: MapPoint | undefined) => void,
  ) {
    this.#sheet = sheet;
    this.element.style.setProperty('--map-width', String(sheet.width));
    this.element.style.setProperty('--map-height', String(sheet.height));
    this.#state = state;
    this.#tracking = tracking;
    this.#current = current;
    this.#mark = mark;
    const image = create('img');
    image.src = mapFile(`${sheet.folder}map.webp`);
    image.alt = '';
    image.decoding = 'async';
    image.draggable = false;
    setInk(this.#projector, INK.active);
    this.#projector.setAttribute('aria-hidden', 'true');
    this.#track = holoButton('map.track', INK.continue, false, () => {
      tracking.toggle('escape');
      this.refresh();
    });
    this.#track.classList.add('kernel-track');
    this.#model = create('div', 'kernel-map-model', image, this.#marks);
    this.#model.addEventListener('click', (event) => {
      this.#place(event);
    });
    this.element.append(
      this.#projector,
      this.#model,
      this.#list,
      legend(sheet),
      this.#track,
    );
    onLanguageChange(() => {
      if (!this.element.hidden) {
        this.refresh();
      }
    });
  }

  get holograms(): HTMLElement[] {
    return [this.#projector, this.#track];
  }

  set places(places: MapPlaces) {
    this.#places = places;
  }

  /** Po otwarciu zaznaczone jest miejsce, w którym leży cel misji. */
  open(): void {
    this.#setPlacing(false);
    const { goal } = currentObjective(this.#state);
    this.#chosen =
      goal === undefined || this.#current()?.goal === undefined
        ? undefined
        : PLACE_OF_GOAL[goal];
  }

  #setPlacing(isPlacing: boolean): void {
    this.#isPlacing = isPlacing;
    this.element.classList.toggle('is-placing', isPlacing);
  }

  #place({ clientX, clientY }: MouseEvent): void {
    const { floor, pix } = this.#current() ?? {};
    if (!this.#isPlacing || pix === undefined) {
      return;
    }
    const box = this.#model.getBoundingClientRect();
    const spot = { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height };
    const point = fromMap(this.#sheet, spot, floor ?? (() => pix.y));
    // Kliknięcie obok makiety niczego nie stawia i pozwala spróbować jeszcze raz.
    if (point !== undefined) {
      this.#mark(point);
      this.#setPlacing(false);
      this.refresh();
    }
  }

  /** Przyciski znacznika nad listą miejsc. */
  #tools(hasWaypoint: boolean): HTMLElement {
    const tool = (key: TextKey, isOn: boolean, run: () => void): HTMLButtonElement => {
      const element = setText(create('button', 'kernel-map-tool'), key);
      element.type = 'button';
      element.setAttribute('aria-pressed', String(isOn));
      element.addEventListener('click', () => {
        run();
        this.refresh();
      });
      return element;
    };
    return create(
      'div',
      'kernel-map-tools',
      tool(this.#isPlacing ? 'map.placing' : 'map.setWaypoint', this.#isPlacing, () => {
        this.#setPlacing(!this.#isPlacing);
      }),
      ...(hasWaypoint
        ? [tool('map.clearWaypoint', false, () => {
            this.#setPlacing(false);
            this.#mark(undefined);
          })]
        : []),
    );
  }

  refresh(): void {
    const now = this.#current();
    const places = this.#places;
    if (now === undefined || places === undefined) {
      return;
    }
    // O pozostałych miejscach w Koszu opowiada Pixowi dopiero Patch.
    const isGuided = this.#state.talkedMol || !this.#sheet.hasMedusas;
    const known = this.#sheet.places.slice(0, isGuided ? undefined : 1).flatMap((id) => {
      const place = places[id];
      return place === undefined ? [] : [{ id, place }];
    });
    const goal = now.goal === undefined ? undefined : currentObjective(this.#state).goal;
    const focused = document.activeElement?.getAttribute('data-place');
    this.#list.replaceChildren(
      setText(create('h2', 'pane-title'), this.#sheet.title),
      this.#tools(now.waypoint !== undefined),
      setText(create('h3'), 'map.places'),
      ...known.map(({ id, place }) => this.#row(id, metresBetween(now.pix, place))),
    );
    if (focused !== undefined && focused !== null) {
      this.#list
        .querySelector<HTMLElement>(`[data-place="${focused}"]`)
        ?.focus({ preventScroll: true });
    }

    const marks = now.medusas.map((medusa) => medusaMark(this.#sheet, medusa));
    for (const { id, place } of known) {
      const mark = this.#pin(place, 'place', setText(create('b'), `map.${id}`));
      mark.classList.toggle('chosen', id === this.#chosen);
      marks.push(mark);
    }
    if (goal !== undefined && now.goal !== undefined) {
      const metres = create('small', '', distance(metresBetween(now.pix, now.goal)));
      marks.push(
        this.#pin(now.goal, 'target', setText(create('b'), GOAL_NAMES[goal]), metres),
      );
    }
    if (now.quest !== undefined) {
      const metres = create('small', '', distance(metresBetween(now.pix, now.quest)));
      const mark = this.#pin(
        now.quest,
        'quest',
        setText(create('b'), now.quest.name),
        metres,
      );
      mark.classList.add('target');
      mark.style.setProperty('--c', QUEST_COLOUR);
      marks.push(mark);
    }
    if (now.waypoint !== undefined) {
      const metres = create('small', '', distance(metresBetween(now.pix, now.waypoint)));
      marks.push(this.#pin(now.waypoint, 'waypoint', setText(create('b'), 'map.waypoint'), metres));
    }
    marks.push(this.#pin(now.pix, 'pix', create('b', '', 'Pix')));
    this.#marks.replaceChildren(...marks);

    const isTracked = this.#tracking.isTracked('escape');
    setHoloText(this.#track, isTracked ? 'map.tracking' : 'map.track');
    this.#track.setAttribute('aria-pressed', String(isTracked));
    this.#track.hidden = goal === undefined;
  }

  /** Okrąg na podłodze, nóżka i podpis. */
  #pin(
    { x, y, z }: MapPoint,
    kind: keyof typeof STEMS,
    ...label: HTMLElement[]
  ): HTMLElement {
    const element = create('div', `kernel-pin ${kind}`, create('p', '', ...label));
    const stem = (STEMS[kind] * RISE * this.#sheet.width) / STEM_WIDTH;
    element.style.setProperty('--stem', stem.toFixed(2));
    put(this.#sheet, element, x, y, z);
    return element;
  }

  #row(id: PlaceId, metres: number): HTMLButtonElement {
    const row = create(
      'button',
      '',
      setText(create('span'), `map.${id}`),
      create('span', 'kernel-map-distance', distance(metres)),
    );
    row.type = 'button';
    row.dataset['place'] = id;
    if (id === this.#chosen) {
      row.setAttribute('aria-current', 'true');
    }
    row.addEventListener('click', () => {
      this.#chosen = id;
      this.refresh();
    });
    return row;
  }
}

const distance = (metres: number): string => t('hud.meters', { n: metres });

function put(
  sheet: MapSheet,
  element: HTMLElement,
  x: number,
  y: number,
  z: number,
): void {
  const at = toMap(sheet, x, y, z);
  element.style.left = `${(at.x * 100).toFixed(2)}%`;
  element.style.top = `${(at.y * 100).toFixed(2)}%`;
}

function medusaMark(sheet: MapSheet, { x, y, z, fade = 1 }: MapPoint & { fade?: number }): HTMLElement {
  const picture = create('img');
  picture.src = mapFile('medusa.webp');
  picture.alt = '';
  const element = create('div', 'kernel-medusa', picture, create('i'));
  element.style.opacity = fade.toFixed(2);
  element.style.setProperty('--over', (OVER_MEDUSA * RISE).toFixed(2));
  put(sheet, element, x, y, z);
  return element;
}

function legend({ hasMedusas }: MapSheet): HTMLElement {
  const row = (kind: string, key: TextKey): HTMLElement =>
    create('li', kind, create('i'), setText(create('span'), key));
  return create(
    'ul',
    'kernel-legend',
    create('li', 'pix', create('i'), create('span', '', 'Pix')),
    ...(hasMedusas ? [row('target', 'map.legendGoal')] : []),
    row('place', 'map.legendPlace'),
    row('waypoint', 'map.waypoint'),
    ...(hasMedusas
      ? [create('li', 'medusa', create('i'), create('span', '', 'MEDUSA'))]
      : []),
  );
}
