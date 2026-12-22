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
import { RISE, toMap } from './projection.js';

const PLACES: readonly PlaceId[] = ['home', 'edge', 'corner', 'container'];
const GOAL_NAMES: Readonly<Record<GoalId, TextKey>> = {
  mol: 'map.goal.mol',
  note: 'map.goal.note',
  guardian: 'map.goal.guardian',
  plate: 'map.goal.plate',
  block: 'inv.block',
  container: 'map.goal.container',
  module: 'inv.module',
};
/** Długości nóżek w metrach. Podpisy w tym samym miejscu stają jeden nad drugim. */
const STEMS = { target: 3.4, quest: 6.2, pix: 9.5, place: 15.5 } as const;
/** Cel misji pobocznej jest żółty, a główny pomarańczowy. */
const QUEST_COLOUR = '#ffe45c';
/** Znacznik wisi tyle metrów nad środkiem kopuły MEDUSY. */
const OVER_MEDUSA = 3.4;

/** Duża mapa: makieta całego Kosza z miejscami, Pixem, celem misji i MEDUSAMI. */
export class MapView {
  readonly element = create('section', 'kernel-map');
  readonly #state: StoryState;
  readonly #tracking: Tracking;
  readonly #current: () => MapState | undefined;
  readonly #marks = create('div', 'kernel-map-marks');
  readonly #list = create('div', 'kernel-pane kernel-list kernel-map-list');
  /** Niewidoczny napis, z którego projektor bierze szerokość wiązki pod makietą. */
  readonly #projector = create('div', 'holo kernel-map-projector', create('span'));
  readonly #track: HTMLButtonElement;
  #places: MapPlaces | undefined;
  #chosen: PlaceId | undefined;

  constructor(state: StoryState, tracking: Tracking, current: () => MapState | undefined) {
    this.#state = state;
    this.#tracking = tracking;
    this.#current = current;
    const image = create('img');
    image.src = mapFile('map.webp');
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
    this.element.append(
      this.#projector,
      create('div', 'kernel-map-model', image, this.#marks),
      this.#list,
      legend(),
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
    const { goal } = currentObjective(this.#state);
    this.#chosen = goal === undefined ? undefined : PLACE_OF_GOAL[goal];
  }

  refresh(): void {
    const now = this.#current();
    const places = this.#places;
    if (now === undefined || places === undefined) {
      return;
    }
    // O pozostałych miejscach opowiada Pixowi dopiero Mól.
    const known = this.#state.talkedMol ? PLACES : PLACES.slice(0, 1);
    const { goal } = currentObjective(this.#state);
    const focused = document.activeElement?.getAttribute('data-place');
    this.#list.replaceChildren(
      create('h2', 'pane-title', 'The Bin'),
      setText(create('h3'), 'map.places'),
      ...known.map((id) => this.#row(id, metresBetween(now.pix, places[id]))),
    );
    if (focused !== undefined && focused !== null) {
      this.#list
        .querySelector<HTMLElement>(`[data-place="${focused}"]`)
        ?.focus({ preventScroll: true });
    }

    const marks = now.medusas.map((medusa) => medusaMark(medusa));
    for (const id of known) {
      const mark = pin(places[id], 'place', setText(create('b'), `map.${id}`));
      mark.classList.toggle('chosen', id === this.#chosen);
      marks.push(mark);
    }
    if (goal !== undefined && now.goal !== undefined) {
      const metres = create('small', '', distance(metresBetween(now.pix, now.goal)));
      marks.push(pin(now.goal, 'target', setText(create('b'), GOAL_NAMES[goal]), metres));
    }
    if (now.quest !== undefined) {
      const metres = create('small', '', distance(metresBetween(now.pix, now.quest)));
      const mark = pin(now.quest, 'quest', setText(create('b'), now.quest.name), metres);
      mark.classList.add('target');
      mark.style.setProperty('--c', QUEST_COLOUR);
      marks.push(mark);
    }
    marks.push(pin(now.pix, 'pix', create('b', '', 'Pix')));
    this.#marks.replaceChildren(...marks);

    const isTracked = this.#tracking.isTracked('escape');
    setHoloText(this.#track, isTracked ? 'map.tracking' : 'map.track');
    this.#track.setAttribute('aria-pressed', String(isTracked));
    this.#track.hidden = goal === undefined;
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

function put(element: HTMLElement, x: number, y: number, z: number): void {
  const at = toMap(x, y, z);
  element.style.left = `${(at.x * 100).toFixed(2)}%`;
  element.style.top = `${(at.y * 100).toFixed(2)}%`;
}

/** Okrąg na podłodze, nóżka i podpis. */
function pin(
  { x, y, z }: MapPoint,
  kind: keyof typeof STEMS,
  ...label: HTMLElement[]
): HTMLElement {
  const element = create('div', `kernel-pin ${kind}`, create('p', '', ...label));
  element.style.setProperty('--stem', (STEMS[kind] * RISE).toFixed(2));
  put(element, x, y, z);
  return element;
}

function medusaMark({ x, y, z }: MapPoint): HTMLElement {
  const picture = create('img');
  picture.src = mapFile('medusa.webp');
  picture.alt = '';
  const element = create('div', 'kernel-medusa', picture, create('i'));
  element.style.setProperty('--over', (OVER_MEDUSA * RISE).toFixed(2));
  put(element, x, y, z);
  return element;
}

function legend(): HTMLElement {
  const row = (kind: string, key: TextKey): HTMLElement =>
    create('li', kind, create('i'), setText(create('span'), key));
  return create(
    'ul',
    'kernel-legend',
    create('li', 'pix', create('i'), create('span', '', 'Pix')),
    row('target', 'map.legendGoal'),
    row('place', 'map.legendPlace'),
    create('li', 'medusa', create('i'), create('span', '', 'MEDUSA')),
  );
}
