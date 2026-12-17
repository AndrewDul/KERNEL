import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { bendLimb, setWorldRotation, updateMatrices, type Limb } from '../legs.js';
import { requireNode } from '../models.js';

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
  left: HandPose;
  right: HandPose;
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
    left: restingHand(),
    right: restingHand(),
  };
}

export function isNeutral(pose: BodyPose): boolean {
  return (
    pose.sit === 0 &&
    pose.crouch === 0 &&
    pose.lean === 0 &&
    pose.headYaw === 0 &&
    pose.headPitch === 0 &&
    pose.left.weight === 0 &&
    pose.right.weight === 0
  );
}

const DOWN = new Vector3(0, -1, 0);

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
 * Nakłada `BodyPose` na szkielet Pixa albo Móla. Oba mają te same nazwy kości. Paczka mebli
 * nie zawiera ruchów postaci, więc dłonie trafiają w klawisze, uchwyty i kubek dzięki
 * obliczaniu zgięcia rąk, a nie dzięki klipom.
 */
export class BodyPoser {
  readonly #root: TransformNode;
  readonly #torso: TransformNode;
  readonly #head: TransformNode;
  readonly #arms: Readonly<Record<Side, Arm>>;
  readonly #legs: readonly LegBones[];
  readonly #lower: (metres: number) => void;
  readonly #rest = new Map<TransformNode, Quaternion>();

  /** `lower` obniża w tej klatce całe ciało poza stopami. */
  constructor(
    root: TransformNode,
    nodes: ReadonlyMap<string, TransformNode>,
    lower: (metres: number) => void,
  ) {
    this.#root = root;
    this.#lower = lower;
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
      const knee = limb.knee.getAbsolutePosition();
      return {
        ...limb,
        thighLength: Vector3.Distance(limb.thigh.getAbsolutePosition(), knee),
        shin: Vector3.Distance(knee, limb.ankle.getAbsolutePosition()),
      };
    });
    for (const { base, tip } of [...this.#arms.left.fingers, ...this.#arms.right.fingers]) {
      this.#keep(base);
      this.#keep(tip);
    }
    this.#keep(this.#torso);
    this.#keep(this.#head);
  }

  /** Cofa poprzednią pozę kości, których klipy mogą nie poruszać. Wywoływać przed klipami. */
  restore(): void {
    for (const [node, rotation] of this.#rest) {
      node.rotationQuaternion?.copyFrom(rotation);
    }
  }

  /** Wywoływać po obliczeniu klipu i ustawieniu stóp, a przed rysowaniem. */
  apply(pose: BodyPose): void {
    const forward = this.#root.getDirection(new Vector3(0, 0, 1));
    const across = this.#root.getDirection(new Vector3(1, 0, 0));
    const feet = this.#legs.map(({ ankle }) => ({
      position: ankle.getAbsolutePosition().clone(),
      rotation: ankle.absoluteRotationQuaternion.clone(),
    }));
    if (pose.crouch !== 0) {
      this.#lower(pose.crouch);
      updateMatrices(this.#root);
    }
    this.#poseLegs(pose, feet, forward, across);
    if (pose.lean !== 0) {
      turnInWorld(this.#torso, across, pose.lean);
    }
    if (pose.lean !== 0 || pose.headPitch !== 0) {
      turnInWorld(this.#head, across, pose.headPitch - pose.lean * 0.85);
    }
    if (pose.headYaw !== 0) {
      turnInWorld(this.#head, Vector3.Up(), pose.headYaw);
    }
    for (const side of SIDES) {
      if (pose[side].weight > 0) {
        this.#poseArm(side, pose[side], side === 'left' ? across : across.negate());
      }
    }
  }

  #poseLegs(
    pose: BodyPose,
    feet: readonly { position: Vector3; rotation: Quaternion }[],
    forward: Vector3,
    across: Vector3,
  ): void {
    if (pose.sit === 0 && pose.crouch === 0) {
      return;
    }
    for (const [index, leg] of this.#legs.entries()) {
      const foot = feet[index];
      if (foot === undefined) {
        continue;
      }
      const hip = leg.thigh.getAbsolutePosition();
      // Uda leżą na siedzisku, łydki zwisają lekko do przodu.
      const seated = hip
        .add(forward.scale(leg.thighLength * 0.96 + leg.shin * 0.2))
        .addInPlace(DOWN.scale(leg.thighLength * 0.2 + leg.shin * 0.94));
      const target = Vector3.Lerp(foot.position, seated, pose.sit);
      const turn = Quaternion.RotationAxis(across, 0.16 * pose.sit);
      bendLimb(leg, target, turn.multiply(foot.rotation), forward.add(DOWN.scale(-0.3)));
    }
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
  // Mól ma dwa palce i kciuk, a Pix trzy palce i kciuk.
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
