import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { rotateTowards, setWorldRotation } from '../legs.js';

/** Dokąd sięga wtyczka na końcu przewodu Pixa. Wektory są w układzie świata. */
export interface TailPose {
  /** Udział tej pozy: 0 zostawia przewód w ruchu z klipu, 1 w pełni go przejmuje. */
  weight: number;
  /** Miejsce kości wtyczki i jej obrót. Bolce wskazują lokalną oś +Y. */
  point: Vector3;
  rotation: Quaternion;
  /** Kierunek, w którym przewód wychodzi z pleców. */
  leave: Vector3;
  /** Przewód nie schodzi niżej, na przykład pod podłogę albo w materac. */
  floor: number;
}

export function restingTail(): TailPose {
  return {
    weight: 0,
    point: new Vector3(),
    rotation: Quaternion.Identity(),
    leave: new Vector3(0, 0, -1),
    floor: 0,
  };
}

/** Walec wokół tułowia, przez który przewód nie przechodzi. */
export interface TailObstacle {
  x: number;
  z: number;
  radius: number;
}

/** Zapas długości: prawie prosty przewód szarpałby przy każdym oddechu. */
const LONGEST = 0.985;
const SAMPLES = 48;
const ROUNDS = 14;
/** Najwięcej rund i dopuszczalna odległość końca przewodu od celu w metrach. */
const MOST_ROUNDS = 90;
const PRECISION = 0.0002;

/** Czy przewód o takich odcinkach sięga od `base` do `tip`. */
export function canReach(base: Vector3, tip: Vector3, lengths: readonly number[]): boolean {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return Vector3.Distance(base, tip) <= total * LONGEST;
}

/**
 * Układa przewód z odcinków o stałej długości między plecami a wtyczką. Najpierw szuka łuku
 * o długości całego przewodu, a potem poprawia stawy tak, żeby żaden odcinek się nie
 * rozciągnął. Zwraca punkty kolejnych stawów razem z końcowym.
 */
export function layTail(
  base: Vector3,
  leave: Vector3,
  tip: Vector3,
  arrive: Vector3,
  lengths: readonly number[],
  floor: number,
  obstacle?: TailObstacle,
): Vector3[] {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let low = 0;
  let high = total * 2;
  for (let i = 0; i < 18; i++) {
    const handle = (low + high) / 2;
    if (measure(arc(base, leave, tip, arrive, handle)) < total) {
      low = handle;
    } else {
      high = handle;
    }
  }
  const curve = arc(base, leave, tip, arrive, low);
  const points = spread(curve, lengths, total);
  tighten(points, lengths, base, tip, floor, obstacle);
  return points;
}

function arc(from: Vector3, leave: Vector3, to: Vector3, arrive: Vector3, handle: number) {
  const a = from.add(leave.scale(handle));
  const b = to.subtract(arrive.scale(handle));
  return Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const t = index / SAMPLES;
    const s = 1 - t;
    return from
      .scale(s * s * s)
      .addInPlace(a.scale(3 * s * s * t))
      .addInPlace(b.scale(3 * s * t * t))
      .addInPlace(to.scale(t * t * t));
  });
}

function measure(points: readonly Vector3[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Vector3.Distance(points[i - 1] ?? Vector3.Zero(), points[i] ?? Vector3.Zero());
  }
  return length;
}

/** Rozstawia stawy wzdłuż krzywej proporcjonalnie do długości odcinków. */
function spread(
  curve: readonly Vector3[],
  lengths: readonly number[],
  total: number,
): Vector3[] {
  const full = measure(curve);
  const points: Vector3[] = [];
  let walked = 0;
  let index = 1;
  let wanted = 0;
  for (const length of [...lengths, 0]) {
    const goal = (wanted / total) * full;
    for (;;) {
      const from = curve[index - 1] ?? Vector3.Zero();
      const to = curve[index] ?? from;
      const step = Vector3.Distance(from, to);
      if (walked + step >= goal || index >= curve.length - 1) {
        const share = step < 1e-9 ? 0 : Math.min(1, (goal - walked) / step);
        points.push(Vector3.Lerp(from, to, share));
        break;
      }
      walked += step;
      index++;
    }
    wanted += length;
  }
  return points;
}

/** Przywraca odcinkom ich długości, trzymając oba końce w miejscu (metoda FABRIK). */
export function tighten(
  points: Vector3[],
  lengths: readonly number[],
  base: Vector3,
  tip: Vector3,
  floor: number,
  obstacle?: TailObstacle,
): void {
  const last = points.length - 1;
  const pull = (from: number, to: number, length: number): void => {
    const anchor = points[from];
    const point = points[to];
    if (anchor === undefined || point === undefined) {
      return;
    }
    const offset = point.subtract(anchor);
    const distance = offset.length();
    point.copyFrom(anchor).addInPlace(offset.scaleInPlace(length / Math.max(distance, 1e-9)));
  };
  for (let round = 0; round < MOST_ROUNDS; round++) {
    // Wtyczka w gnieździe musi trafić co do ułamka milimetra, więc bliski koniec to za mało.
    const miss = Vector3.Distance(points[last] ?? tip, tip);
    if (round >= ROUNDS && miss < PRECISION) {
      return;
    }
    // Ostatnia runda już niczego nie odpycha, więc kończy z dokładnymi długościami.
    if (round < ROUNDS - 5) {
      for (const [index, point] of points.entries()) {
        if (index > 1 && index < last) {
          point.y = Math.max(point.y, floor);
          avoid(point, obstacle);
        }
      }
    }
    points[last]?.copyFrom(tip);
    for (let i = last - 1; i >= 0; i--) {
      pull(i + 1, i, lengths[i] ?? 0);
    }
    points[0]?.copyFrom(base);
    for (let i = 1; i <= last; i++) {
      pull(i - 1, i, lengths[i - 1] ?? 0);
    }
  }
}

function avoid(point: Vector3, obstacle: TailObstacle | undefined): void {
  if (obstacle === undefined) {
    return;
  }
  const dx = point.x - obstacle.x;
  const dz = point.z - obstacle.z;
  const distance = Math.hypot(dx, dz);
  if (distance < obstacle.radius && distance > 1e-6) {
    point.x = obstacle.x + (dx / distance) * obstacle.radius;
    point.z = obstacle.z + (dz / distance) * obstacle.radius;
  }
}

/** Nakłada `TailPose` na szesnaście segmentów przewodu i wtyczkę. */
export class Tail {
  readonly #joints: readonly TransformNode[];
  readonly #plug: TransformNode;
  readonly #lengths: readonly number[];

  constructor(joints: readonly TransformNode[], plug: TransformNode) {
    this.#joints = joints;
    this.#plug = plug;
    const chain = [...joints, plug].map((node) => node.getAbsolutePosition().clone());
    this.#lengths = joints.map((_, index) =>
      Vector3.Distance(chain[index] ?? Vector3.Zero(), chain[index + 1] ?? Vector3.Zero()),
    );
  }

  /** Kości, które trzeba przywrócić przed następnym klipem. */
  get nodes(): readonly TransformNode[] {
    return [...this.#joints, this.#plug];
  }

  get lengths(): readonly number[] {
    return this.#lengths;
  }

  get base(): Vector3 {
    return this.#joints[0]?.getAbsolutePosition().clone() ?? new Vector3();
  }

  apply(pose: TailPose, obstacle: TailObstacle | undefined): void {
    const weight = Math.min(1, pose.weight);
    const nodes = this.nodes;
    const natural = nodes.map((node) => node.getAbsolutePosition().clone());
    const base = natural[0] ?? new Vector3();
    const arrive = new Vector3(0, 1, 0).applyRotationQuaternionInPlace(pose.rotation);
    const laid = layTail(
      base,
      pose.leave,
      pose.point,
      arrive,
      this.#lengths,
      pose.floor,
      obstacle,
    );
    const points = laid.map((point, index) =>
      Vector3.Lerp(natural[index] ?? point, point, weight),
    );
    if (weight < 1) {
      const tip = points.at(-1)?.clone() ?? base;
      tighten(points, this.#lengths, base, tip, pose.floor);
    }
    for (const [index, node] of this.#joints.entries()) {
      const next = nodes[index + 1];
      const goal = points[index + 1];
      if (next !== undefined && goal !== undefined) {
        const here = node.getAbsolutePosition().clone();
        rotateTowards(node, next.getAbsolutePosition().subtract(here), goal.subtract(here));
      }
    }
    setWorldRotation(
      this.#plug,
      Quaternion.Slerp(this.#plug.absoluteRotationQuaternion.clone(), pose.rotation, weight),
    );
  }
}
