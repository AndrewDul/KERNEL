import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { TextKey } from '../../i18n/index.js';
import {
  DESK_YAW,
  deskSpot,
  DRAWER_SPOT,
  LAMP_SPOT,
  LAMP_YAW,
  MUG_SPOT,
  MUG_YAW,
  PIX_FIT,
  PULL_HEIGHTS,
} from '../home/deskScripts.js';
import { GAME_SCALE } from '../gameScale.js';
import { DESK_SCALE, DRAWERS, type DrawerIndex } from '../home/workstation.js';
import type { Vec2 } from '../movement.js';
import type { CatId } from '../population.config.js';
import { BLOCK_COUNT, type StoryState } from './state.js';
import type { StoryWorld } from './story.js';

type Action = () => Promise<void>;
type Label = () => TextKey | undefined;

/** Akcje fabuły przypięte do obiektów na mapie. */
export interface StoryActions {
  talkToMol: Action;
  useGuardian: Action;
  takeNote: Action;
  takeBlock: (index: number) => Promise<void>;
  placeBlock: Action;
  useLock: Action;
  takeModule: Action;
  takeBattery: (index: number) => Promise<void>;
  meetCat: (id: CatId) => Promise<void>;
  useComputer: Action;
  useLamp: Action;
  useMug: Action;
  useDrawer: (index: DrawerIndex) => Promise<void>;
  /** Szuflada, którą proponuje przycisk akcji. Pozostałe otwiera kliknięcie w nie. */
  nextDrawer: () => DrawerIndex;
  run: (action: Action) => void;
}

/** Odległość, z której Pix rozmawia z Mólem. Rośnie razem z obiema postaciami. */
const TALK_DISTANCE = (1.15 * (GAME_SCALE.pix + GAME_SCALE.mol)) / 2;
/** Zasięgi przycisków akcji rosną razem z Pixem, bo to on podchodzi i sięga. */
const REACH = GAME_SCALE.pix;
const { mol: MOL, guardian: GUARDIAN, cats: CATS, items: ITEMS } = GAME_SCALE;
/** Odstęp Pixa od przedmiotu albo kota zależy od wielkości obu. */
const gap = (metres: number, size: number): number => (metres * (GAME_SCALE.pix + size)) / 2;

/** Dodaje do gry wszystko, czego Pix może użyć: postacie, przedmioty misji, zamek i biurko. */
export function addStoryInteractions(
  world: StoryWorld,
  state: StoryState,
  actions: StoryActions,
): void {
  addCharacters(world, state, actions);
  addMissionItems(world, state, actions);
  addDesk(world, state, actions);
}

/** Miejsce w odległości `distance` od celu po stronie Pixa, twarzą do celu. */
function beside(walker: Vec2, target: Vec2, distance: number): Vec2 & { yaw: number } {
  const dx = walker.x - target.x;
  const dz = walker.z - target.z;
  const length = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, -dz);
  if (length <= distance + 0.15) {
    return { x: walker.x, z: walker.z, yaw };
  }
  const share = distance / length;
  return { x: target.x + dx * share, z: target.z + dz * share, yaw };
}

function addCharacters(
  { interactions, population, desk, director }: StoryWorld,
  state: StoryState,
  actions: StoryActions,
): void {
  const { walker } = director.puppet;
  const { mol, guardian } = population;
  const molPlace = mol.stroller.walker;
  interactions.add({
    id: 'mol',
    kind: 'npc',
    subject: { id: 'mol', name: 'name.mol' },
    get x() {
      return molPlace.x;
    },
    get y() {
      return molPlace.y + 0.5 * MOL;
    },
    get z() {
      return molPlace.z;
    },
    pickRadius: 0.5 * MOL,
    reach: 1.7 * REACH,
    get approach() {
      const { talkSpot } = mol;
      if (talkSpot !== undefined) {
        const yaw = Math.atan2(molPlace.x - talkSpot.x, molPlace.z - talkSpot.z);
        return { ...talkSpot, yaw };
      }
      if (!mol.isAtDesk) {
        return beside(walker, molPlace, TALK_DISTANCE);
      }
      // Przy biurku Pix staje obok krzesła, żeby nie wchodzić między meble.
      const spot = deskSpot(desk, { x: 1.05, z: 1 });
      return { ...spot, yaw: Math.atan2(molPlace.x - spot.x, molPlace.z - spot.z) };
    },
    label: () => 'prompt.talk',
    onSelect: (isSelected) => {
      mol.attend(isSelected ? walker : undefined);
    },
    perform: () => {
      actions.run(actions.talkToMol);
    },
  });

  const body = guardian.model.node.position;
  const front = { x: body.x + 0.2 * GUARDIAN, z: body.z + 1.5 * GUARDIAN };
  interactions.add({
    id: 'guardian',
    kind: 'npc',
    subject: { id: 'guardian', name: 'name.guardian' },
    x: body.x,
    y: body.y + 0.6 * GUARDIAN,
    z: body.z,
    pickRadius: 0.75 * GUARDIAN,
    reach: 2 * REACH,
    approach: { ...front, yaw: Math.atan2(body.x - front.x, body.z - front.z) },
    label: () =>
      state.blocksPlaced.length >= BLOCK_COUNT && !state.frag2
        ? 'prompt.plug'
        : 'prompt.warden',
    perform: () => {
      actions.run(actions.useGuardian);
    },
  });

  for (const cat of population.cats) {
    const place = cat.stroller.walker;
    interactions.add({
      id: cat.id,
      kind: 'npc',
      subject: { id: cat.id, name: 'name.cat' },
      get x() {
        return place.x;
      },
      get y() {
        return place.y + 0.15 * CATS;
      },
      get z() {
        return place.z;
      },
      pickRadius: 0.35 * CATS,
      reach: 1.2 * REACH,
      get approach() {
        return beside(walker, place, gap(0.5, CATS));
      },
      label: () => {
        if (cat.isFollowing) {
          return undefined;
        }
        const isLost = state.catQuest && !state.catsHome.includes(cat.id);
        return isLost ? 'prompt.takeCat' : 'prompt.pet';
      },
      onSelect: (isSelected) => {
        cat.hold(isSelected);
      },
      perform: () => {
        actions.run(() => actions.meetCat(cat.id));
      },
    });
  }
}

function addMissionItems(
  { interactions, container, props, director }: StoryWorld,
  state: StoryState,
  actions: StoryActions,
): void {
  const { walker } = director.puppet;
  const onFloor = (
    id: string,
    name: TextKey,
    { position }: TransformNode,
    { distance, pickRadius }: { distance: number; pickRadius: number },
    label: Label,
    action: Action,
  ): void => {
    interactions.add({
      id,
      kind: 'item',
      subject: { id, name },
      get x() {
        return position.x;
      },
      get y() {
        return position.y + 0.08 * ITEMS;
      },
      get z() {
        return position.z;
      },
      pickRadius: pickRadius * ITEMS,
      reach: 1.1 * REACH,
      get approach() {
        return beside(walker, position, gap(distance, ITEMS));
      },
      label,
      perform: () => {
        actions.run(action);
      },
    });
  };
  const small = { distance: 0.42, pickRadius: 0.45 };
  onFloor(
    'note',
    'name.note',
    props.note,
    small,
    () => (state.frag1 ? undefined : 'prompt.pickup'),
    actions.takeNote,
  );
  for (const [index, block] of props.blocks.entries()) {
    onFloor(
      `block ${String(index)}`,
      'inv.block',
      block,
      small,
      () =>
        state.carriedBlock === null && !state.blocksPlaced.includes(index)
          ? 'prompt.pickup'
          : undefined,
      () => actions.takeBlock(index),
    );
  }
  for (const [index, battery] of props.batteries.entries()) {
    onFloor(
      `battery ${String(index)}`,
      'inv.battery',
      battery,
      small,
      () => (state.batteriesTaken.includes(index) ? undefined : 'prompt.pickup'),
      () => actions.takeBattery(index),
    );
  }
  onFloor(
    'plate',
    'map.goal.plate',
    props.plate,
    { distance: 0.6, pickRadius: 0.65 },
    () => (state.carriedBlock === null ? undefined : 'prompt.place'),
    actions.placeBlock,
  );

  const { lockSpot, moduleSpot, modulePoint } = container;
  interactions.add({
    id: 'lock',
    kind: 'door',
    subject: { id: 'lock', name: 'map.container' },
    x: lockSpot.x,
    z: lockSpot.z - 2,
    pickRadius: 3,
    contains: ({ x, z }) => container.isClosedAt(x, z),
    reach: 2.2,
    approach: lockSpot,
    label: () => (state.containerOpen ? undefined : 'prompt.lock'),
    perform: () => {
      actions.run(actions.useLock);
    },
  });
  interactions.add({
    id: 'module',
    kind: 'item',
    subject: { id: 'module', name: 'inv.module' },
    ...modulePoint,
    pickRadius: 0.4 * GAME_SCALE.restoreModule,
    reach: 1.5 * REACH,
    approach: moduleSpot,
    label: () => (container.isOpen && !state.hasModule ? 'prompt.module' : undefined),
    perform: () => {
      actions.run(actions.takeModule);
    },
  });
}

function addDesk(
  { interactions, desk }: StoryWorld,
  state: StoryState,
  actions: StoryActions,
): void {
  const add = (
    id: string,
    { x, y, z }: Vector3,
    pickRadius: number,
    spot: Vec2 & { yaw: number },
    reach: () => number | undefined,
    label: Label,
    action: Action,
  ): void => {
    interactions.add({
      id,
      kind: 'monitor',
      subject: { id: 'desk', name: 'name.desk' },
      x,
      y,
      z,
      pickRadius: pickRadius * DESK_SCALE,
      approach: { ...deskSpot(desk, spot), yaw: spot.yaw },
      // Z blokiem w rękach Pix nie ma czym sięgnąć do biurka.
      label: () => (state.carriedBlock === null ? label() : undefined),
      get reach() {
        return (reach() ?? 0) * REACH;
      },
      perform: () => {
        actions.run(action);
      },
    });
  };
  add(
    'computer',
    desk.point(0.05, 0.72, 0.2),
    0.42,
    { ...PIX_FIT.approach, yaw: DESK_YAW },
    () => 1.5,
    () => 'prompt.computer',
    actions.useComputer,
  );
  add(
    'lamp',
    desk.point(0.5, 0.85, 0),
    0.26,
    { ...LAMP_SPOT.approach, yaw: LAMP_YAW },
    () => 1.1,
    () => (desk.isLampOn ? 'prompt.lampOff' : 'prompt.lampOn'),
    actions.useLamp,
  );
  add(
    'mug',
    desk.point(-0.57, 0.63, 0.115),
    0.14,
    { ...MUG_SPOT.approach, yaw: MUG_YAW },
    () => 1.1,
    () => 'prompt.mug',
    actions.useMug,
  );
  for (const index of DRAWERS) {
    add(
      `drawer ${String(index)}`,
      desk.point(-0.52, PULL_HEIGHTS[index], 0.36),
      0.11,
      { ...DRAWER_SPOT.approach, yaw: DESK_YAW },
      () => (index === actions.nextDrawer() ? 1.2 : undefined),
      () => 'prompt.drawerOpen',
      () => actions.useDrawer(index),
    );
  }
}
