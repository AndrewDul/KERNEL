import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Side } from '../animation/bodyPose.js';
import { ease, halt, mix, type Script } from '../animation/script.js';
import type { Vec2 } from '../movement.js';
import type { Furniture, Track } from './furniture.js';
import {
  before,
  carry,
  facing,
  flat,
  follow,
  glide,
  handleGrip,
  holdItem,
  onItem,
  orient,
  reach,
  release,
  turnBy,
  walkAlong,
  walkUp,
  whileMoving,
  type Actor,
  type Grip,
  type ItemPose,
} from './gestures.js';

/** Drzwi albo szuflada jednego mebla. */
export interface Openable {
  id: string;
  piece: Furniture;
  kind: 'door' | 'drawer';
  /** Klipy z paczki. */
  open: string;
  close: string;
  /** Węzeł uchwytu i węzeł, wokół którego albo wzdłuż którego część się rusza. */
  handle: string;
  part: string;
  /** Drzwi z zawiasem po lewej stronie patrzącego mają 1, a z prawym −1. Szuflady 0. */
  hinge: -1 | 0 | 1;
  isOpen: boolean;
}

/** Drzwi, przed którymi ktoś stoi, czekają najwyżej tyle sekund, a potem się cofają. */
export const PATIENCE = 6;
/** Drzwi otwierają się wolniej niż w klipie, żeby postać nadążyła się cofnąć. */
const DOOR_SPEED = 0.55;
const DRAWER_SPEED = 0.8;
/** Kąt, przy którym dłoń puszcza klamkę, a drzwi kończą obrót siłą rozpędu. */
const LET_GO = 1.05;
/** Krok w tył po zamknięciu drzwi z wysoką klamką, w metrach. */
const STEP_BACK = 0.42;

export function createDoor(piece: Furniture, name: string, hinge: -1 | 1): Openable {
  return {
    id: `${piece.id} ${name}`,
    piece,
    kind: 'door',
    // Szafa połączeniowa ma jedne drzwi, więc jej klipy nie wymieniają strony.
    open: piece.hasClip(`${name}_Open`) ? `${name}_Open` : 'DoorOpen',
    close: piece.hasClip(`${name}_Close`) ? `${name}_Close` : 'DoorClose',
    handle: `${name}_Hand`,
    part: name,
    hinge,
    isOpen: false,
  };
}

export function createDrawer(piece: Furniture, number: number): Openable {
  const name = `Drawer${String(number)}`;
  return {
    id: `${piece.id} ${name}`,
    piece,
    kind: 'drawer',
    open: `${name}_Open`,
    close: `${name}_Close`,
    handle: `Hand_${String(number)}`,
    part: name,
    hinge: 0,
    isOpen: false,
  };
}

/** Miejsce, w którym postać staje, zanim sięgnie do uchwytu, i kierunek jej twarzy. */
export function openableSpot(item: Openable, { body }: Actor): Vec2 & { yaw: number } {
  const { piece } = item;
  if (item.kind === 'drawer') {
    const front = piece.point(item.handle).add(piece.direction(0, 0, 1).scale(body.gap));
    // Szufladę wyciąga się prawą ręką, więc postać stoi trochę z lewej strony uchwytu.
    const spot = front.add(piece.direction(1, 0, 0).scale(-body.shoulderX * body.size * 0.5));
    return { ...flat(spot), yaw: piece.yaw + Math.PI };
  }
  return doorSpot(item, body.gap, 0.64);
}

/** Klamka tak wysoko, że postać sięga do niej tylko z bliska i chwyta ją od dołu. */
function isHigh({ piece, handle }: Openable, { body }: Actor): boolean {
  return piece.point(handle).y > (body.shoulderY + body.arm * 0.7) * body.size;
}

/** Miejsce, z którego postać trzyma uchwyt. Dalej od niego stoi tylko przed podejściem. */
function gripSpot(item: Openable, actor: Actor): Vec2 & { yaw: number } {
  return isHigh(item, actor) ? doorSpot(item, 0.18, 0.44) : openableSpot(item, actor);
}

function gripOf(item: Openable, actor: Actor, side: Side): Grip {
  return handleGrip(item.piece, item.handle, side, isHigh(item, actor) ? 0.8 : undefined);
}

/**
 * Miejsce na przedłużeniu drzwi, `gap` metrów za klamką i `front` metrów przed skrzydłem.
 * Z odstępem z wymiarów ciała leży poza zasięgiem skrzydła.
 */
function doorSpot(item: Openable, gap: number, front: number): Vec2 & { yaw: number } {
  const { piece } = item;
  const hinge = piece.point(item.part);
  const handle = piece.point(item.handle);
  const leaf = handle.subtract(hinge);
  leaf.y = 0;
  const radius = leaf.length();
  leaf.normalize();
  const lead = (front * item.hinge) / (radius + gap);
  const cos = Math.cos(lead);
  const sin = Math.sin(lead);
  const ahead = new Vector3(leaf.x * cos - leaf.z * sin, 0, leaf.x * sin + leaf.z * cos);
  const spot = hinge.add(ahead.scale(radius + gap));
  return { ...flat(spot), yaw: Math.atan2(handle.x - spot.x, handle.z - spot.z) };
}

/** Skrzydło sięga trochę dalej niż klamka. */
const LEAF_EDGE = 0.08;

/**
 * Punkty, którymi postać omija koniec skrzydła, gdy stoi ono między `from` a `to`.
 * Od strony zawiasu nie da się przejść, bo tam jest mebel.
 */
export function aroundLeaf(
  hinge: Vec2,
  tip: Vec2,
  from: Vec2,
  to: Vec2,
  gap: number,
): Vec2[] {
  const length = Math.hypot(tip.x - hinge.x, tip.z - hinge.z);
  const x = (tip.x - hinge.x) / length;
  const z = (tip.z - hinge.z) / length;
  /** Położenie wzdłuż skrzydła, licząc od jego końca, i odległość w bok. */
  const measure = (point: Vec2): { along: number; side: number } => ({
    along: (point.x - tip.x) * x + (point.z - tip.z) * z,
    side: (point.z - tip.z) * x - (point.x - tip.x) * z,
  });
  const a = measure(from);
  const b = measure(to);
  if (a.side * b.side >= 0) {
    return [];
  }
  const crossing = a.along + ((b.along - a.along) * a.side) / (a.side - b.side);
  if (crossing >= gap) {
    return [];
  }
  // Postać wchodzi na łuk najwyżej z boku skrzydła i tak samo z niego schodzi.
  const limit = (angle: number): number =>
    Math.max(-Math.PI / 2, Math.min(Math.PI / 2, angle));
  const first = limit(Math.atan2(a.side, a.along));
  const last = limit(Math.atan2(b.side, b.along));
  const count = Math.max(1, Math.ceil(Math.abs(last - first) / 0.3));
  return Array.from({ length: count + 1 }, (_, i) => {
    const angle = mix(first, last, i / count);
    const along = Math.cos(angle) * gap;
    const side = Math.sin(angle) * gap;
    return { x: tip.x + x * along - z * side, z: tip.z + z * along + x * side };
  });
}

/** Podchodzi do mebla, a gdy drogę dzieli otwarte skrzydło, obchodzi je dookoła. */
export function* walkPast(
  actor: Actor,
  { piece, part, handle, kind }: Openable,
  spot: Vec2,
  yaw: number,
): Script {
  if (kind === 'door') {
    const hinge = flat(piece.point(part));
    const grip = flat(piece.point(handle));
    const share = 1 + LEAF_EDGE / Math.hypot(grip.x - hinge.x, grip.z - hinge.z);
    const tip = { x: mix(hinge.x, grip.x, share), z: mix(hinge.z, grip.z, share) };
    const points = aroundLeaf(hinge, tip, actor.puppet.walker, spot, actor.body.gap);
    if (points.length > 0) {
      yield* walkAlong(actor, [...points, spot], yaw);
      return;
    }
  }
  yield* walkUp(actor, spot, yaw);
}

/** Skrzydła obracają się od 0 do 100 stopni. */
export function doorAngle(item: Openable): number {
  const { rotationQuaternion } = item.piece.find(item.part);
  return rotationQuaternion === null
    ? 0
    : 2 * Math.atan2(Math.abs(rotationQuaternion.y), Math.abs(rotationQuaternion.w));
}

/** Ręka, która ciągnie za uchwyt: przy drzwiach ta bliższa zawiasowi. */
function handFor(item: Openable): Side {
  return item.hinge < 0 ? 'left' : 'right';
}

/**
 * Otwiera albo zamyka drzwi lub szufladę: chwyt, ruch i puszczenie uchwytu. Zwraca przez
 * `onDone`, czy się udało. Gdy ktoś zagradza drogę, część czeka, a potem wraca.
 */
export function* moveOpenable(
  actor: Actor,
  item: Openable,
  isOpen: boolean,
  onDone: (isMoved: boolean) => void = () => undefined,
): Script {
  if (item.isOpen === isOpen) {
    onDone(true);
    return;
  }
  const side = handFor(item);
  const spot = gripSpot(item, actor);
  yield* walkPast(actor, item, spot, spot.yaw);
  yield* reach(actor, side, 0.57, () => gripOf(item, actor, side));
  const track = yield* pull(actor, item, isOpen, side);
  if (track.isDone) {
    item.isOpen = isOpen;
    yield* release(actor, 0.4);
    halt(actor.puppet.walker);
    if (!isOpen && isHigh(item, actor)) {
      // Przy wysokiej klamce postać stoi tak blisko mebla, że trasy by się od niej nie zaczęły.
      const { walker } = actor.puppet;
      const back = item.piece.direction(0, 0, 1).scale(STEP_BACK);
      yield* walkUp(actor, { x: walker.x + back.x, z: walker.z + back.z }, walker.yaw);
    }
    onDone(true);
    return;
  }
  // Droga dalej jest zastawiona, więc część wraca tam, skąd ruszyła.
  yield* release(actor, 0.4);
  const back = item.piece.run(isOpen ? item.close : item.open, {
    speed: 0.6,
    resume: true,
  });
  yield* whileMoving(back, undefined, PATIENCE);
  item.isOpen = back.isDone ? !isOpen : isOpen;
  halt(actor.puppet.walker);
  onDone(false);
}

function* pull(
  actor: Actor,
  item: Openable,
  isOpen: boolean,
  side: Side,
): Generator<undefined, Track, number> {
  const { walker, pose } = actor.puppet;
  // Klamka szerokich drzwi zatacza dłuższy łuk, więc postać potrzebuje na niego więcej czasu.
  const { x, z } = item.piece.point(item.part).subtract(item.piece.point(item.handle));
  const speed =
    item.kind === 'door' ? DOOR_SPEED / Math.max(1, Math.hypot(x, z)) : DRAWER_SPEED;
  const track = item.piece.run(isOpen ? item.open : item.close, { speed });
  const hand = pose[side];
  let isHolding = true;
  let blocked = 0;
  while (!track.isDone && blocked < PATIENCE) {
    const dt = yield;
    blocked = track.isBlocked ? blocked + dt : 0;
    // Postać idzie za uchwytem, ale nie okrąża całych drzwi: puszcza je, gdy są już uchylone.
    isHolding &&= item.kind === 'drawer' || !isOpen || doorAngle(item) < LET_GO;
    if (isHolding) {
      const spot = gripSpot(item, actor);
      glide(walker, spot, 2.4, dt);
      turnBy(walker, spot.yaw, 3, dt);
      follow(actor, side, gripOf(item, actor, side), dt);
    } else {
      // Dalej skrzydło otwiera się samo, a postać schodzi mu z drogi.
      const spot = openableSpot(item, actor);
      if (isHigh(item, actor)) {
        glide(walker, spot, 1.6, dt);
      } else {
        halt(walker);
      }
      hand.weight = Math.max(0, hand.weight - dt * 3);
    }
  }
  halt(walker);
  return track;
}

/** Przedmiot, który Pix może wziąć do ręki i obejrzeć. */
export interface Pickable {
  piece: Furniture;
  /** Chwyt w układzie przedmiotu: miejsce i kierunek, z którego podchodzi dłoń. */
  hold: { x: number; y: number; z: number };
  /** Wysokość przedmiotu. Od niej zależy, jak blisko twarzy go trzyma. */
  height: number;
  /** Ujęcie za ucho albo za grzbiet z boku zamiast od góry. */
  isUpright: boolean;
}

/** Dłoń trzyma przedmiot z prawej strony postaci, z kciukiem do góry. */
function pickGrip(actor: Actor, item: Pickable): (pose: ItemPose) => Grip {
  return (pose) => {
    const { x, y, z } = item.hold;
    return {
      point: onItem(pose, x, y, z),
      fingers: item.isUpright
        ? facing(actor.puppet, 0.75, -0.05, 0.7)
        : facing(actor.puppet, 0.25, -0.55, 0.85),
      thumb: item.isUpright ? facing(actor.puppet, -0.1, 1, 0.1) : facing(actor.puppet, 1, 0.3, 0),
      curl: 0.75,
    };
  };
}

/** Miejsce przed twarzą, w którym postać ogląda przedmiot. */
export function showPose(actor: Actor, height: number, turn = 0, pitch = 0.35): ItemPose {
  const { puppet, body } = actor;
  const y = body.shoulderY * 0.94 * body.size - height / 2;
  const back = facing(puppet, 0, 0, -1);
  const spin = Quaternion.RotationAxis(Vector3.Up(), turn);
  const tip = Quaternion.RotationAxis(facing(puppet, 1, 0, 0), pitch);
  return {
    position: before(puppet, 0, y, (body.depth + 0.13) * body.size),
    rotation: tip.multiply(spin).multiply(orient(back, Vector3.Up())),
  };
}

/** Tak postać odwraca się od mebla, żeby kamera widziała trzymaną rzecz, a nie jej plecy. */
const TURN_OUT = 0.95;

type Spot = Vec2 & { yaw: number };

/** Miejsce o krok od mebla, w którym postać ogląda rzecz albo czyta. */
function stepOut({ puppet, body }: Actor): Spot {
  const { walker } = puppet;
  const back = before(puppet, 0, 0, -0.2 * body.size);
  return { ...flat(back), yaw: walker.yaw - TURN_OUT };
}

/** Idzie z rzeczą w rękach. `place` podaje jej położenie względem idącej postaci. */
function* walkWith(
  actor: Actor,
  piece: Furniture,
  spot: Spot,
  place: () => ItemPose,
  grip: (pose: ItemPose) => Grip,
): Script {
  const walk = walkUp(actor, spot, spot.yaw);
  walk.next();
  for (;;) {
    const dt = yield;
    const isThere = walk.next(dt).done === true;
    const pose = place();
    piece.hold(pose.position, pose.rotation);
    holdItem(actor, pose, { right: grip }, dt);
    if (isThere) {
      return;
    }
  }
}

/** Bierze przedmiot, ogląda go z obu stron i odkłada dokładnie na miejsce. */
export function* inspectItem(actor: Actor, item: Pickable, onLook: () => Script): Script {
  const { piece } = item;
  const grip = pickGrip(actor, item);
  const home = (): ItemPose => piece.homePose();
  yield* reach(actor, 'right', 0.63, () => grip(home()));
  yield* carry(
    actor,
    piece,
    0.8,
    () => showPose(actor, item.height),
    { right: grip },
  );
  const { x, z, yaw } = actor.puppet.walker;
  const show = (): ItemPose => showPose(actor, item.height);
  yield* walkWith(actor, piece, stepOut(actor), show, grip);
  const look = onLook();
  let time = 0;
  for (;;) {
    const dt = yield;
    if (look.next(dt).done === true) {
      break;
    }
    time += dt;
    const shown = showPose(actor, item.height, Math.sin(time * 1.1) * 0.55);
    piece.hold(shown.position, shown.rotation);
    holdItem(actor, shown, { right: grip }, dt);
  }
  yield* walkWith(actor, piece, { x, z, yaw }, show, grip);
  yield* carry(actor, piece, 0.8, home, { right: grip });
  piece.putBack();
  yield* release(actor, 0.4);
}

/** Książka, którą można otworzyć. Grzbiet leży na osi x = 0, okładka ma 0,256 × 0,372 m. */
const BOOK = { width: 0.256, height: 0.372 };

/** Chwyt zamkniętej książki za krawędź, od prawej strony postaci. */
const bookEdge =
  (actor: Actor) =>
  (pose: ItemPose): Grip => ({
    point: onItem(pose, 0.118, 0.17, 0),
    fingers: facing(actor.puppet, 0.8, 0, 0.6),
    thumb: facing(actor.puppet, -0.1, 1, 0.1),
    curl: 0.7,
  });

/** Dłonie pod dolnymi rogami otwartych okładek. Kciuki leżą na stronach. */
function coverGrips(
  actor: Actor,
  piece: Furniture,
): { left: (pose: ItemPose) => Grip; right: (pose: ItemPose) => Grip } {
  const corner = (side: Side) => (): Grip => {
    const sign = side === 'left' ? 1 : -1;
    // Okładki to dwa węzły po obu stronach grzbietu, więc dłoń trzyma tę po swojej stronie.
    const [first, second] = ['Cover1', 'Cover-1'].map((name) => coverEdge(piece, name));
    const across = facing(actor.puppet, 1, 0, 0);
    const mine = [first, second]
      .filter((point) => point !== undefined)
      .sort((a, b) => sign * (Vector3.Dot(b, across) - Vector3.Dot(a, across)))[0];
    return {
      point: mine ?? piece.node.getAbsolutePosition().clone(),
      fingers: facing(actor.puppet, -sign * 0.55, 0.15, 0.8),
      thumb: facing(actor.puppet, -sign * 0.4, 0.9, 0.1),
      curl: 0.45,
    };
  };
  return { left: corner('left'), right: corner('right') };
}

function coverEdge(piece: Furniture, name: string): Vector3 | undefined {
  const cover = piece.nodes.get(name);
  return cover === undefined
    ? undefined
    : Vector3.TransformCoordinates(
        new Vector3(BOOK.width * 0.86, BOOK.height * 0.3, 0),
        cover.getWorldMatrix(),
      );
}

export interface Reading {
  /** Pyta w każdej klatce czytania, co dalej. `undefined` znaczy: czytaj. */
  next: () => 'flip' | 'close' | undefined;
  onOpen: () => void;
  showPages: (isShown: boolean) => void;
}

/** Książka przed twarzą. Otwarta (`open` = 1) rozkłada się grzbietem do przodu. */
function bookPose(actor: Actor, open: number): ItemPose {
  const { puppet, body } = actor;
  const turn = Quaternion.Slerp(
    orient(facing(puppet, 0, 0, -1), Vector3.Up()),
    orient(facing(puppet, 1, 0, 0), Vector3.Up()),
    open,
  );
  const tip = Quaternion.RotationAxis(facing(puppet, 1, 0, 0), 0.6);
  return {
    // Zamknięta okładka leży na prawo od grzbietu, a otwarta po obu jego stronach.
    position: before(
      puppet,
      (1 - open) * BOOK.width * 0.5,
      body.shoulderY * 0.9 * body.size - BOOK.height / 2,
      (body.depth + 0.16) * body.size,
    ),
    rotation: tip.multiply(turn),
  };
}

/** Punkt przed półką, do którego książka wysuwa się prosto, bez zawadzania o sąsiednie. */
function pulledOut(piece: Furniture, actor: Actor): ItemPose {
  const { position, rotation } = piece.homePose();
  return { rotation, position: position.subtract(facing(actor.puppet, 0, 0, 0.3)) };
}

/** Zdejmuje książkę z półki, podnosi ją przed twarz i odchodzi o krok od regału. */
export function* takeBook(actor: Actor, piece: Furniture): Script {
  const edge = bookEdge(actor);
  yield* reach(actor, 'right', 0.55, () => edge(piece.homePose()));
  yield* carry(actor, piece, 0.5, () => pulledOut(piece, actor), { right: edge }, 0);
  yield* carry(actor, piece, 0.8, () => bookPose(actor, 0), { right: edge }, 0.02);
  yield* walkWith(actor, piece, stepOut(actor), () => bookPose(actor, 0), edge);
}

/** Trzyma zamkniętą książkę, dopóki `isWaiting` zwraca true. */
export function* holdBook(actor: Actor, piece: Furniture, isWaiting: () => boolean): Script {
  const edge = bookEdge(actor);
  let time = 0;
  while (isWaiting()) {
    const dt = yield;
    time += dt;
    const pose = bookPose(actor, 0);
    pose.position.y += Math.sin(time * 1.7) * 0.004;
    piece.hold(pose.position, pose.rotation);
    holdItem(actor, pose, { right: edge }, dt);
  }
}

/** Otwiera trzymaną książkę, przewraca kartki i zamyka ją. */
export function* readBook(actor: Actor, piece: Furniture, reading: Reading): Script {
  const { pose } = actor.puppet;
  const edge = bookEdge(actor);
  const grips = coverGrips(actor, piece);
  let spread = 0;
  const settle = (dt: number): void => {
    const at = bookPose(actor, spread);
    piece.hold(at.position, at.rotation);
    holdItem(actor, at, grips, dt);
  };
  yield* reach(actor, 'left', 0.35, () => grips.left(piece.homePose()));
  reading.showPages(true);
  const open = piece.run('Open');
  yield* whileMoving(open, (dt) => {
    spread = ease(open.time / open.clip.duration);
    settle(dt);
  });
  spread = 1;
  reading.onOpen();
  for (;;) {
    settle(yield);
    const wish = reading.next();
    if (wish === 'close') {
      break;
    }
    if (wish === 'flip') {
      yield* flipPages(actor, piece, settle);
    }
  }
  const close = piece.run('Close', { fade: 0.35 });
  yield* whileMoving(close, (dt) => {
    spread = 1 - ease(close.time / close.clip.duration);
    settle(dt);
  });
  reading.showPages(false);
  pose.left.weight = 0;
  yield* reach(actor, 'right', 0.25, () => edge(bookPose(actor, 0)));
}

/** Palec prowadzi róg kartek z prawej strony na lewą. Klip przewraca cztery jedna po drugiej. */
function* flipPages(
  actor: Actor,
  piece: Furniture,
  settle: (dt: number) => void,
): Script {
  const track = piece.run('PageFlip');
  const grips = coverGrips(actor, piece);
  const page = piece.find('Page0');
  yield* whileMoving(track, (dt) => {
    settle(dt);
    const share = track.time / track.clip.duration;
    const corner = Vector3.TransformCoordinates(
      new Vector3(BOOK.width * 0.8, BOOK.height * 0.55, 0),
      page.getWorldMatrix(),
    );
    // Dłoń dotyka rogu na początku, prowadzi go do połowy i wraca pod okładkę.
    const back = grips.right(piece.homePose());
    const lead = share < 0.2 ? share / 0.2 : 1 - (share - 0.45) / 0.45;
    const part = ease(Math.max(0, Math.min(1, lead)));
    const hand = actor.puppet.pose.right;
    hand.point.copyFrom(Vector3.Lerp(back.point, corner, part));
    hand.fingers.copyFrom(
      Vector3.Lerp(back.fingers, facing(actor.puppet, 0.5, -0.1, 0.85), part),
    );
    hand.curl = mix(back.curl, 0.25, part);
  });
}

/** Wraca do regału na `spot` i odkłada książkę tą samą drogą, którą ją wyjęto. */
export function* returnBook(actor: Actor, piece: Furniture, spot: Spot): Script {
  const edge = bookEdge(actor);
  yield* walkWith(actor, piece, spot, () => bookPose(actor, 0), edge);
  yield* carry(actor, piece, 0.85, () => pulledOut(piece, actor), { right: edge }, 0.02);
  yield* carry(actor, piece, 0.5, () => piece.homePose(), { right: edge }, 0);
  piece.putBack();
  yield* release(actor, 0.4);
}

/** Klatka gestu CollectBook, w której książka trafia do ekwipunku. */
const COLLECT_TIME = 28 / 30;

/**
 * Chowa trzymaną książkę. `collect` wykonuje się raz, w klatce 28 gestu, i zwraca, czy
 * ekwipunek ją przyjął. Gdy nie przyjął, książka zostaje w ręku.
 */
export function* collectBook(actor: Actor, piece: Furniture, collect: () => boolean): Script {
  const edge = bookEdge(actor);
  const { puppet, body } = actor;
  const { rotation } = bookPose(actor, 0);
  const goal: ItemPose = {
    position: before(puppet, -0.1 * body.size, body.hips * body.size, 0.1 * body.size),
    rotation,
  };
  yield* carry(actor, piece, COLLECT_TIME, () => goal, { right: edge }, 0.05);
  if (collect()) {
    yield* release(actor, 0.45);
  } else {
    yield* carry(actor, piece, 0.6, () => bookPose(actor, 0), { right: edge }, 0.03);
  }
}
