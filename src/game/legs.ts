import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';

/** Największy udział podporu w kroku. */
const STANCE_SHARE = 0.5;

/** Wymiary kroku zależne od długości nóg postaci, w metrach. */
export interface StepShape {
  /** Największa droga ciała nad stojącą stopą. Ta i następna wartość dotyczą modelu w skali 1. */
  longestStance: number;
  /** Wysokość uniesienia stopy. */
  lift: number;
  /**
   * Lekkie ugięcie kolan w marszu. Bez niego wyprostowana noga nie sięga do końca kroku.
   * Obniża ciało wewnątrz węzła postaci, więc skala modelu działa na nie sama.
   */
  crouch: number;
}

export const PIX_STEP: StepShape = { longestStance: 0.22, lift: 0.055, crouch: 0.022 };
/** W biegu krok jest dłuższy, a między podporami obie stopy są chwilę w powietrzu. */
export const PIX_RUN_STEP: StepShape = { longestStance: 0.27, lift: 0.1, crouch: 0.03 };

interface Leg {
  thigh: TransformNode;
  knee: TransformNode;
  ankle: TransformNode;
  sole: TransformNode;
  /** Przesunięcie fazy. Lewa stopa zaczyna podpór na początku klipu Walk. */
  offset: number;
  planted: Vector3;
  lifted: Vector3;
  isStanding: boolean;
  isReady: boolean;
}

export interface Stride {
  /** Faza klipu Walk od 0 do 1. */
  phase: number;
  /** Liczba powtórzeń klipu na sekundę. */
  rate: number;
  /** Udział chodu w mieszance z klipem Idle. */
  weight: number;
  velocityX: number;
  velocityZ: number;
}

export type FloorHeight = (x: number, z: number) => number;

/**
 * Stawia stopy na podłodze. Klip Walk przesuwa je tylko o 18 cm na krok, więc przy prędkości
 * gry ślizgałyby się. Tu stopa w podporze stoi w jednym miejscu świata, a kolano i biodro
 * dopasowują się do niej. Reszta ciała nadal porusza się według klipu.
 */
export class Legs {
  readonly #legs: Leg[];
  /** Skala modelu (GAME_SCALE). Krok w świecie jest tyle razy dłuższy i wyższy. */
  readonly #size: number;
  /** Można podmienić, gdy postać zmienia chód w bieg. */
  shape: StepShape;

  constructor(find: (name: string) => TransformNode, shape: StepShape = PIX_STEP, size = 1) {
    this.shape = shape;
    this.#size = size;
    this.#legs = (['L', 'R'] as const).map((side) => ({
      thigh: find(`Thigh_${side}`),
      knee: find(`Knee_${side}`),
      ankle: find(`Ankle_${side}`),
      sole: find(`Socket_Foot_${side}`),
      offset: side === 'L' ? 0 : 0.5,
      planted: new Vector3(),
      lifted: new Vector3(),
      isStanding: false,
      isReady: false,
    }));
  }

  /** O ile metrów obniżyć ciało w tej klatce. */
  crouch(weight: number): number {
    return this.shape.crouch * weight;
  }

  /** Zapomina miejsca stóp, na przykład gdy postać wraca do kadru w innym miejscu. */
  reset(): void {
    for (const leg of this.#legs) {
      leg.isReady = false;
    }
  }

  /** Wywoływać po obliczeniu animacji, a przed rysowaniem. */
  solve(stride: Stride, floorHeight: FloorHeight): void {
    if (stride.weight < 0.02) {
      this.reset();
      return;
    }
    const speed = Math.hypot(stride.velocityX, stride.velocityZ);
    const perCycle = speed / stride.rate;
    const longest = this.shape.longestStance * this.#size;
    const share = Math.min(STANCE_SHARE, longest / Math.max(perCycle, 0.001));
    // Ciało przebywa w czasie podporu drogę perCycle * share, więc stopa ląduje
    // o połowę tej drogi przed biodrem.
    const ahead = (share / stride.rate) * 0.5;
    const reach = new Vector3(stride.velocityX * ahead, 0, stride.velocityZ * ahead);
    for (const leg of this.#legs) {
      solveLeg(leg, stride, reach, share, this.shape.lift * this.#size, floorHeight);
    }
  }
}

function solveLeg(
  leg: Leg,
  stride: Stride,
  reach: Vector3,
  share: number,
  lift: number,
  floorHeight: FloorHeight,
): void {
  const onFloor = (point: Vector3): Vector3 => {
    point.y = floorHeight(point.x, point.z);
    return point;
  };
  const animated = leg.sole.getAbsolutePosition().clone();
  const hip = leg.thigh.getAbsolutePosition();
  const under = new Vector3(hip.x, 0, hip.z);
  const phase = (stride.phase + leg.offset) % 1;
  const isStanding = phase < share;

  if (!leg.isReady) {
    leg.isReady = true;
    leg.isStanding = isStanding;
    leg.planted.copyFrom(onFloor(animated.clone()));
    leg.lifted.copyFrom(leg.planted);
  } else if (isStanding && !leg.isStanding) {
    leg.planted.copyFrom(onFloor(under.add(reach)));
  } else if (!isStanding && leg.isStanding) {
    leg.lifted.copyFrom(leg.planted);
  }
  leg.isStanding = isStanding;

  let wanted = leg.planted;
  if (!isStanding) {
    const swing = (phase - share) / (1 - share);
    const timeLeft = (1 - phase) / stride.rate;
    const landing = onFloor(
      new Vector3(
        under.x + reach.x + stride.velocityX * timeLeft,
        0,
        under.z + reach.z + stride.velocityZ * timeLeft,
      ),
    );
    wanted = Vector3.Lerp(leg.lifted, landing, swing * swing * (3 - 2 * swing));
    wanted.y += Math.sin(Math.PI * swing) * lift;
  }
  bend(leg, wanted.subtract(animated).scaleInPlace(stride.weight));
}

/** Przesuwa stopę o `shift`, zginając biodro i kolano, i zachowuje jej ustawienie. */
function bend(leg: Leg, shift: Vector3): void {
  const ankle = leg.ankle.getAbsolutePosition();
  // Kolano zostaje w płaszczyźnie, w której zgina je klip.
  const pole = leg.knee.getAbsolutePosition().subtract(leg.thigh.getAbsolutePosition());
  bendLimb(leg, ankle.add(shift), leg.ankle.absoluteRotationQuaternion.clone(), pole);
}

/** Dwa odcinki ręki albo nogi: staw górny, środkowy i końcowy. */
export interface Limb {
  thigh: TransformNode;
  knee: TransformNode;
  ankle: TransformNode;
}

/**
 * Zgina kończynę tak, żeby jej koniec znalazł się w `target` z obrotem `rotation`. Staw
 * środkowy odchyla się w stronę `pole`. Gdy cel jest za daleko, kończyna tylko się prostuje.
 */
export function bendLimb(
  limb: Limb,
  target: Vector3,
  rotation: Quaternion,
  pole: Vector3,
): void {
  const hip = limb.thigh.getAbsolutePosition().clone();
  const knee = limb.knee.getAbsolutePosition().clone();
  const ankle = limb.ankle.getAbsolutePosition();
  const upper = Vector3.Distance(hip, knee);
  const lower = Vector3.Distance(knee, ankle);
  const toTarget = target.subtract(hip);
  const length = Math.max(
    Math.abs(upper - lower) + 0.001,
    Math.min(toTarget.length(), (upper + lower) * 0.998),
  );
  toTarget.normalize();

  const aside = pole.subtract(toTarget.scale(Vector3.Dot(pole, toTarget)));
  if (aside.lengthSquared() < 1e-8) {
    return;
  }
  aside.normalize();
  const along = (upper * upper - lower * lower + length * length) / (2 * length);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const newKnee = hip.add(toTarget.scale(along)).addInPlace(aside.scale(out));
  const newAnkle = hip.add(toTarget.scale(length));

  rotateTowards(limb.thigh, knee.subtract(hip), newKnee.subtract(hip));
  const movedKnee = limb.knee.getAbsolutePosition().clone();
  const movedAnkle = limb.ankle.getAbsolutePosition().clone();
  rotateTowards(limb.knee, movedAnkle.subtract(movedKnee), newAnkle.subtract(movedKnee));
  setWorldRotation(limb.ankle, rotation);
}

/** Obraca węzeł najkrótszą drogą, żeby kierunek `from` przeszedł na `to`. */
export function rotateTowards(node: TransformNode, from: Vector3, to: Vector3): void {
  const turn = new Quaternion();
  Quaternion.FromUnitVectorsToRef(from.normalize(), to.normalize(), turn);
  setWorldRotation(node, turn.multiply(node.absoluteRotationQuaternion));
}

/** Ustawia obrót węzła w świecie i od razu odświeża wszystko, co od niego zależy. */
export function setWorldRotation(node: TransformNode, rotation: Quaternion): void {
  const parent = node.parent as TransformNode;
  node.rotationQuaternion = Quaternion.Inverse(parent.absoluteRotationQuaternion)
    .multiply(rotation)
    .normalize();
  updateMatrices(node);
}

/** Odświeża macierze węzła i wszystkiego pod nim, od rodziców do dzieci. */
export function updateMatrices(node: TransformNode): void {
  node.computeWorldMatrix(true);
  for (const child of node.getChildTransformNodes(true)) {
    updateMatrices(child);
  }
}
