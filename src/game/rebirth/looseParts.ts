import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Part, PartName, PixParts } from '../animation/pixParts.js';
import type { Puppet } from '../animation/script.js';
import { facing } from '../home/gestures.js';

/** Jak część układa się na podłodze, gdy puści jej staw. Odległości w metrach. */
interface Looseness {
  /** Kiedy puszcza staw, w sekundach od pierwszego. */
  after: number;
  /** Obrót wokół osi leżącego ciała. Dodatni przewraca część na jego lewą stronę. */
  roll: number;
  /** Skręt na podłodze. */
  twist: number;
  /** Szpara w stawie: w lewo i w stronę stóp. */
  gap: { x: number; z: number };
  /** Szybkość kołysania. Ciężka głowa przewraca się wolniej. */
  pace: number;
}

/** Głowa toczy się po podłodze, więc przewracając się, odsuwa się też na bok. */
const HEAD_RADIUS = 0.3;
const HEAD: Looseness = {
  after: 0,
  roll: 1.2,
  twist: 0.12,
  gap: { x: 0.05, z: -0.07 },
  pace: 2.6,
};

/** Kończyny opadają tuż przy stawach, a stopy i dłonie przewracają się na zewnątrz. */
const LIMBS: Readonly<Record<Exclude<PartName, 'head'>, Looseness>> = {
  leftArm: {
    after: 0.45,
    roll: 0.5,
    twist: 0.16,
    gap: { x: 0.13, z: 0.02 },
    pace: 4,
  },
  rightArm: {
    after: 0.7,
    roll: -0.6,
    twist: -0.2,
    gap: { x: -0.13, z: 0.03 },
    pace: 4,
  },
  leftLeg: {
    after: 1,
    roll: 0.75,
    twist: 0.1,
    gap: { x: 0.06, z: 0.13 },
    pace: 3.6,
  },
  rightLeg: {
    after: 1.2,
    roll: -0.9,
    twist: -0.13,
    gap: { x: -0.06, z: 0.15 },
    pace: 3.6,
  },
};

/** Po tylu sekundach wszystkie części leżą nieruchomo. */
export const LOOSE_TIME = 2.9;
/** Łagodne opadanie na podłogę w m/s². */
const DROP = 4;

/**
 * Części, które odłączyły się od leżącego Pixa. Nic ich nie odpycha: staw puszcza, a część
 * opada pod własnym ciężarem i przewraca się na bok.
 */
export class LooseParts {
  readonly #falls: readonly ((time: number) => void)[];

  /** Zapamiętuje, jak części leżą jako całe ciało. */
  constructor(puppet: Puppet, parts: PixParts) {
    // Głowa przewraca się w stronę kamery, żeby było widać twarz.
    const left = facing(puppet, 1, 0, 0);
    const side = left.x + left.z >= 0 ? 1 : -1;
    const head = {
      ...HEAD,
      roll: HEAD.roll * side,
      twist: HEAD.twist * side,
      gap: { ...HEAD.gap, x: (HEAD.gap.x + HEAD_RADIUS * HEAD.roll) * side },
    };
    this.#falls = [
      createFall(puppet, parts.get('head'), head),
      ...Object.entries(LIMBS).map(([name, looseness]) =>
        createFall(puppet, parts.get(name as PartName), looseness),
      ),
    ];
  }

  /** Układa części tak, jak leżą po `time` sekundach od puszczenia pierwszego stawu. */
  show(time: number): void {
    for (const fall of this.#falls) {
      fall(time);
    }
  }
}

function createFall(
  puppet: Puppet,
  part: Part,
  { after, roll, twist, gap, pace }: Looseness,
): (time: number) => void {
  const { shape, natural, place } = part;
  const { center } = shape;
  const rotation = natural.rotation.clone();
  const start = natural.position.add(center.applyRotationQuaternion(rotation));
  const floor = puppet.walker.y;
  /** Ile część wisi nad podłogą. Ujemna wartość: trochę się w nią zagłębia. */
  const above = start.y + shape.lowest(rotation, center) - floor;
  const shift = facing(puppet, gap.x, 0, gap.z).scale(Math.hypot(gap.x, gap.z));
  // Obrót wokół osi od głowy do stóp o kąt ujemny kładzie część na lewy bok.
  const spine = facing(puppet, 0, 0, 1);
  return (time) => {
    const own = time - after;
    if (own <= 0) {
      part.apart = 0;
      return;
    }
    const share = settle(own * pace);
    const turned = Quaternion.RotationAxis(Vector3.Up(), twist * share)
      .multiply(Quaternion.RotationAxis(spine, -roll * share))
      .multiply(rotation);
    const height = above > 0 ? Math.max(0, above - (DROP * own * own) / 2) : above * (1 - share);
    const middle = start.add(shift.scale(share));
    middle.y = floor + height - shape.lowest(turned, center);
    place.position.copyFrom(middle.subtractInPlace(center.applyRotationQuaternion(turned)));
    place.rotation.copyFrom(turned);
    part.apart = 1;
  };
}

/** Rusza powoli, lekko przechyla się za daleko i wraca: tak kołysze się przewrócony przedmiot. */
function settle(time: number): number {
  return 1 - Math.exp(-time) * (Math.cos(time * 1.15) + Math.sin(time * 1.15) / 1.15);
}
