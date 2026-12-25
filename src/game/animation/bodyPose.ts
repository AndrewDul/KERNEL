import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { bendLimb, setWorldRotation, updateMatrices, type Limb } from '../legs.js';
import { requireNode } from '../models.js';
import { restingTail, Tail, type TailPose } from './tail.js';

/** Dokąd sięga jedna dłoń. Wszystkie wektory są w układzie świata. */
export interface HandPose {
  /** Udział tej pozy: 0 zostawia rękę w ruchu z klipu, 1 w pełni ją przejmuje. */
  weight: number;
  /** Miejsce, którego dotykają opuszki palców. */
  point: Vector3;
  /** Kierunek, w którym wskazują palce. */
  fingers: Vector3;
  /** Kierunek, w którym odchodzi kciuk. Razem z palcami wyznacza ułożenie dłoni. */
  thumb: Vector3;
  /** Zgięcie palców w radianach: wspólne i dodatkowe dla kolejnych palców. */
  curl: number;
  taps: number[];
}

/** Ułożenie ciała nakładane na ruch z klipu, na przykład siedzenie przy biurku. */
export interface BodyPose {
  /** Zgięcie nóg od stania (0) do siedzenia z opuszczonymi łydkami (1). */
  sit: number;
  /** Obniżenie bioder w metrach przy nieruchomych stopach. */
  crouch: number;
  /** Pochylenie tułowia do przodu w radianach. Głowa dalej patrzy przed siebie. */
  lean: number;
  headYaw: number;
  headPitch: number;
  /** Pochylenie całego ciała w biodrach przy stopach w miejscu, w radianach. Do przodu dodatnie. */
  tilt: number;
  /** Przesunięcie bioder do przodu nad stojącymi stopami, w metrach modelu. */
  push: number;
  /** Skręt tułowia w lewo w radianach. */
  twist: number;
  /** Położenie się na plecach: obrót całego ciała razem z nogami do tyłu, w radianach. */
  recline: number;
  left: HandPose;
  right: HandPose;
  /** Przewód Pixa. Patch go nie ma, więc u niego nic nie zmienia. */
  tail: TailPose;
}

export type Side = 'left' | 'right';
export const SIDES = ['left', 'right'] as const;

function restingHand(): HandPose {
  return {
    weight: 0,
    point: new Vector3(),
    fingers: new Vector3(0, 0, 1),
    thumb: new Vector3(1, 0, 0),
    curl: 0.3,
    taps: [0, 0, 0],
  };
}

export function createBodyPose(): BodyPose {
  return {
    sit: 0,
    crouch: 0,
    lean: 0,
    headYaw: 0,
    headPitch: 0,
    tilt: 0,
    push: 0,
    twist: 0,
    recline: 0,
    left: restingHand(),
    right: restingHand(),
    tail: restingTail(),
  };
}

export function isNeutral(pose: BodyPose): boolean {
  return (
    pose.sit === 0 &&
    pose.crouch === 0 &&
    pose.lean === 0 &&
    pose.headYaw === 0 &&
    pose.headPitch === 0 &&
    pose.tilt === 0 &&
    pose.push === 0 &&
    pose.twist === 0 &&
    pose.recline === 0 &&
    pose.tail.weight === 0 &&
    pose.left.weight === 0 &&
    pose.right.weight === 0
  );
}

const DOWN = new Vector3(0, -1, 0);
const TAIL_JOINTS = 16;
/** Promień tułowia w skali 1, którego przewód nie przecina. */
const BODY_RADIUS = 0.115;

interface Arm extends Limb {
  /** Odległość od nadgarstka do opuszek wyprostowanych palców. */
  length: number;
  /** Odwrócony obrót od osi nadgarstka do układu palce, kciuk. */
  toAxes: Quaternion;
  fingers: { base: TransformNode; tip: TransformNode }[];
}

interface LegBones extends Limb {
  shin: number;
  thighLength: number;
}

/**
 * Nakłada `BodyPose` na szkielet Pixa albo Patcha. Oba mają te same nazwy kości. Paczka mebli
 * nie zawiera ruchów postaci, więc dłonie trafiają w klawisze, uchwyty i kubek dzięki
 * obliczaniu zgięcia rąk, a nie dzięki klipom.
 */
export class BodyPoser {
  readonly #root: TransformNode;
  readonly #torso: TransformNode;
  readonly #head: TransformNode;
  readonly #arms: Readonly<Record<Side, Arm>>;
  readonly #legs: readonly LegBones[];
  /** Węzeł między postacią a jej kośćmi. Pochyla i przesuwa całe ciało naraz. */
  readonly #carrier: TransformNode;
  /** Wysokość bioder w układzie postaci. Wokół nich ciało się pochyla. */
  #hips = 0;
  readonly #tail: Tail | undefined;
  readonly #rest = new Map<TransformNode, Quaternion>();

  constructor(root: TransformNode, nodes: ReadonlyMap<string, TransformNode>) {
    this.#root = root;
    this.#carrier = new TransformNode(`${root.name} carrier`, root.getScene());
    this.#carrier.rotationQuaternion = Quaternion.Identity();
    const children = root.getChildren();
    this.#carrier.parent = root;
    for (const child of children) {
      child.parent = this.#carrier;
    }
    updateMatrices(root);
    const find = (name: string): TransformNode => requireNode(nodes, name);
    this.#torso = find('Torso');
    this.#head = find('Head');
    this.#arms = { left: createArm('L', nodes), right: createArm('R', nodes) };
    this.#legs = ['L', 'R'].map((side) => {
      const limb = {
        thigh: find(`Thigh_${side}`),
        knee: find(`Knee_${side}`),
        ankle: find(`Ankle_${side}`),
      };
      return { ...limb, thighLength: 0, shin: 0 };
    });
    this.measure();
    const joints = Array.from({ length: TAIL_JOINTS }, (_, index) =>
      nodes.get(`Tail_${String(index + 1).padStart(2, '0')}`),
    ).filter((node) => node !== undefined);
    const plug = nodes.get('Plug');
    this.#tail = plug === undefined ? undefined : new Tail(joints, plug);
    for (const node of this.#tail?.nodes ?? []) {
      this.#keep(node);
    }
    for (const { base, tip } of [...this.#arms.left.fingers, ...this.#arms.right.fingers]) {
      this.#keep(base);
      this.#keep(tip);
    }
    this.#keep(this.#torso);
    this.#keep(this.#head);
  }

  /** Mierzy nogi i wysokość bioder w pozie spoczynkowej. Potrzebne też po zmianie długości nóg. */
  measure(): void {
    for (const leg of this.#legs) {
      const knee = leg.knee.getAbsolutePosition();
      leg.thighLength = Vector3.Distance(leg.thigh.getAbsolutePosition(), knee);
      leg.shin = Vector3.Distance(knee, leg.ankle.getAbsolutePosition());
    }
    const [first] = this.#legs;
    if (first !== undefined) {
      const inverse = this.#root.getWorldMatrix().clone().invert();
      this.#hips = Vector3.TransformCoordinates(first.thigh.getAbsolutePosition(), inverse).y;
    }
  }

  /** Cofa poprzednią pozę kości, których klipy mogą nie poruszać. Wywoływać przed klipami. */
  restore(): void {
    for (const [node, rotation] of this.#rest) {
      node.rotationQuaternion?.copyFrom(rotation);
    }
    this.#carrier.position.setAll(0);
    this.#carrier.rotationQuaternion = Quaternion.Identity();
  }

  /** Przewód Pixa z długościami odcinków, do sprawdzania zasięgu. */
  get tail(): Tail | undefined {
    return this.#tail;
  }

  /** Wywoływać po obliczeniu klipu i ustawieniu stóp, a przed rysowaniem. */
  apply(pose: BodyPose): void {
    // Klip przestawił kości, a ich macierze pamiętają jeszcze poprzednią klatkę, już z nałożoną pozą.
    // Bez odświeżenia każdy obrót dodawałby się do poprzedniego i głowa wirowałaby coraz szybciej.
    updateMatrices(this.#root);
    const forward = this.#root.getDirection(new Vector3(0, 0, 1));
    const across = this.#root.getDirection(new Vector3(1, 0, 0));
    const feet = this.#legs.map(({ thigh, ankle }) => ({
      position: ankle.getAbsolutePosition().clone(),
      hip: thigh.getAbsolutePosition().clone(),
      rotation: ankle.absoluteRotationQuaternion.clone(),
    }));
    if (pose.crouch !== 0 || pose.tilt !== 0 || pose.push !== 0 || pose.recline !== 0) {
      this.#carry(pose);
      updateMatrices(this.#root);
    }
    this.#poseLegs(pose, feet, forward, across);
    if (pose.twist !== 0) {
      turnInWorld(this.#torso, Vector3.Up(), pose.twist);
    }
    if (pose.lean !== 0) {
      turnInWorld(this.#torso, across, pose.lean);
    }
    // Głowa patrzy przed siebie mimo pochylonego i skręconego tułowia.
    const nod = pose.headPitch - pose.lean * 0.85 - pose.tilt * 0.7;
    if (nod !== 0) {
      turnInWorld(this.#head, across, nod);
    }
    const look = pose.headYaw - pose.twist * 0.6;
    if (look !== 0) {
      turnInWorld(this.#head, Vector3.Up(), look);
    }
    if (pose.tail.weight > 0) {
      const { x, z } = this.#torso.getAbsolutePosition();
      // Leżący Pix ma tułów w poziomie, więc pionowy walec by go nie opisywał.
      const body = pose.recline > 0.3 ? undefined : { x, z, radius: BODY_RADIUS * this.#size };
      this.#tail?.apply(pose.tail, body);
    }
    for (const side of SIDES) {
      if (pose[side].weight > 0) {
        this.#poseArm(side, pose[side], side === 'left' ? across : across.negate());
      }
    }
  }

  get #size(): number {
    return this.#root.absoluteScaling.y;
  }

  /** Ustawia węzeł niosący: przesunięcie bioder i obrót ciała wokół nich. */
  #carry({ crouch, tilt, push, recline }: BodyPose): void {
    const angle = tilt - recline;
    Quaternion.RotationAxisToRef(
      new Vector3(1, 0, 0),
      angle,
      (this.#carrier.rotationQuaternion ??= new Quaternion()),
    );
    this.#carrier.position.set(
      0,
      this.#hips * (1 - Math.cos(angle)) - crouch,
      push - this.#hips * Math.sin(angle),
    );
  }

  #poseLegs(
    pose: BodyPose,
    feet: readonly { position: Vector3; hip: Vector3; rotation: Quaternion }[],
    forward: Vector3,
    across: Vector3,
  ): void {
    const { recline } = pose;
    if (pose.sit === 0 && recline === 0 && !this.#isShifted(pose)) {
      return;
    }
    // Siedząc, postać trzyma uda na siedzisku. Leżąc, zgina nogi względem położonego ciała.
    // Nogi leżą płasko, nawet gdy tułów opiera się wyżej na poduszce albo na plecaku.
    const legs = Math.min(Math.PI / 2, recline * 1.5);
    const lying = Quaternion.RotationAxis(across, -legs);
    const ahead = forward.applyRotationQuaternion(lying);
    const down = DOWN.applyRotationQuaternion(lying);
    /** Stopy przestają stać na podłodze, zanim ciało się położy. */
    const floating = Math.min(1, recline / 0.4);
    for (const [index, leg] of this.#legs.entries()) {
      const foot = feet[index];
      if (foot === undefined) {
        continue;
      }
      const hip = leg.thigh.getAbsolutePosition();
      // Uda leżą na siedzisku, łydki zwisają lekko do przodu.
      const seated = hip
        .add(ahead.scale(leg.thighLength * 0.96 + leg.shin * 0.2))
        .addInPlace(down.scale(leg.thighLength * 0.2 + leg.shin * 0.94));
      const free = foot.position
        .subtract(foot.hip)
        .applyRotationQuaternionInPlace(lying)
        .addInPlace(hip);
      const stand = Vector3.Lerp(foot.position, free, floating);
      const target = Vector3.Lerp(stand, seated, pose.sit);
      const turn = Quaternion.RotationAxis(across, 0.16 * pose.sit - legs);
      bendLimb(leg, target, turn.multiply(foot.rotation), ahead.add(down.scale(-0.3)));
    }
  }

  #isShifted({ crouch, tilt, push }: BodyPose): boolean {
    return crouch !== 0 || tilt !== 0 || push !== 0;
  }

  #poseArm(side: Side, hand: HandPose, outward: Vector3): void {
    const arm = this.#arms[side];
    const weight = Math.min(1, hand.weight);
    const natural = arm.ankle.absoluteRotationQuaternion.clone();
    const wanted = axesToRotation(hand.fingers, hand.thumb).multiply(arm.toAxes);
    const wrist = arm.ankle.getAbsolutePosition().clone();
    // Zgięte palce sięgają bliżej niż wyprostowane.
    const reach = arm.length * (0.55 + 0.45 * Math.cos(hand.curl));
    const goal = hand.point.subtract(hand.fingers.scale(reach));
    const elbow = arm.knee.getAbsolutePosition().subtract(arm.thigh.getAbsolutePosition());
    const pole = Vector3.Lerp(
      elbow.normalize(),
      outward.scale(0.75).addInPlace(DOWN.scale(0.65)),
      weight,
    );
    bendLimb(
      arm,
      Vector3.Lerp(wrist, goal, weight),
      Quaternion.Slerp(natural, wanted, weight),
      pole,
    );
    const grip = Vector3.Cross(hand.fingers, palmDirection(side, hand.fingers, hand.thumb));
    for (const [index, { base, tip }] of arm.fingers.entries()) {
      const angle = (hand.curl + (hand.taps[index] ?? 0)) * weight;
      turnInWorld(base, grip, angle * 0.6);
      turnInWorld(tip, grip, angle * 0.6);
    }
  }

  #keep(node: TransformNode): void {
    node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
    this.#rest.set(node, node.rotationQuaternion.clone());
  }
}

function createArm(side: 'L' | 'R', nodes: ReadonlyMap<string, TransformNode>): Arm {
  const find = (name: string): TransformNode => requireNode(nodes, `${name}_${side}`);
  const wrist = find('Wrist');
  // Patch ma dwa palce i kciuk, a Pix trzy palce i kciuk.
  const names = ['Index', 'Middle', 'Ring'].filter((name) => nodes.has(`${name}_1_${side}`));
  const start = wrist.getAbsolutePosition();
  const middle = find('Middle_2').getAbsolutePosition().subtract(start);
  const axes = axesToRotation(middle, find('Thumb_1').getAbsolutePosition().subtract(start));
  return {
    thigh: find('UpperArm'),
    knee: find('Elbow'),
    ankle: wrist,
    // Ostatni człon palca jest mniej więcej tak długi jak połowa drogi do jego stawu.
    length: middle.length() * 1.4,
    toAxes: Quaternion.Inverse(axes).multiply(wrist.absoluteRotationQuaternion),
    fingers: names.map((name) => ({ base: find(`${name}_1`), tip: find(`${name}_2`) })),
  };
}

/** Kierunek wewnętrznej strony dłoni. Dłonie są lustrzane, stąd różne znaki. */
export function palmDirection(side: Side, fingers: Vector3, thumb: Vector3): Vector3 {
  return Vector3.Cross(fingers, thumb)
    .normalize()
    .scaleInPlace(side === 'left' ? 1 : -1);
}

function turnInWorld(node: TransformNode, axis: Vector3, angle: number): void {
  setWorldRotation(
    node,
    Quaternion.RotationAxis(axis, angle).multiply(node.absoluteRotationQuaternion),
  );
}

/** Obrót, który przenosi osie Y i Z na kierunek palców i kciuka. */
function axesToRotation(fingers: Vector3, thumb: Vector3): Quaternion {
  const y = fingers.normalizeToNew();
  const z = thumb.subtract(y.scale(Vector3.Dot(thumb, y))).normalize();
  const x = Vector3.Cross(y, z);
  return Quaternion.RotationQuaternionFromAxis(x, y, z);
}
