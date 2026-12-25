import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, moveTo, type Script } from '../animation/script.js';
import { release, walkUp, type Actor, type ItemPose } from '../home/gestures.js';
import { placeAt, type WorkPlace } from '../salvage/workPlace.js';

export interface StandingOptions extends Pick<WorkPlace, 'tray' | 'toolsAt' | 'tables' | 'cover' | 'squat' | 'top'> {
  actor: () => Actor;
  /** Urządzenie i kierunek, w którym patrzy jego otwierana strona (+Z). */
  fixed: ItemPose;
  floor: number;
  /** Odległość Pixa od środka urządzenia. */
  reach: number;
  /** Kierunek, z którego pracuje Pix, gdy nie jest to przód urządzenia. */
  yaw?: number;
  /** O tyle Pix może się przesunąć w bok, nie zmieniając miejsca. */
  slide?: number;
}

/** Miejsce pracy na nogach albo w przysiadzie, przed urządzeniem stojącym na stałe. */
export interface StandingPlace extends WorkPlace {
  enter: () => Script;
  leave: () => Script;
}

/** Prędkość drobnych kroków w bok. */
const SIDE_STEP = 0.7;

export function standingPlace(options: StandingOptions): StandingPlace {
  const { actor, fixed, floor, reach, slide = 0.16, squat = 0, ...rest } = options;
  const forward = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(fixed.rotation);
  const yaw = options.yaw ?? Math.atan2(forward.x, forward.z);
  const position = new Vector3(fixed.position.x, floor, fixed.position.z);
  const at = (x: number, z: number): { x: number; z: number } => {
    const point = placeAt({ position, yaw }, x, 0, z);
    return { x: point.x, z: point.z };
  };
  let shift = 0;
  let isActive = false;
  return {
    ...rest,
    position,
    yaw,
    edge: reach,
    fixed,
    squat,
    body: {
      get x() {
        return shift;
      },
      low: -slide,
      high: slide,
      slide: (x, dt) => {
        if (!isActive) {
          return;
        }
        const { walker } = actor().puppet;
        const step = Math.max(-SIDE_STEP * dt, Math.min(SIDE_STEP * dt, x - shift));
        shift += step;
        const spot = at(shift, reach);
        moveTo(walker, spot.x, spot.z, dt);
        if (Math.abs(x - shift) < 1e-3) {
          walker.velocityX = 0;
          walker.velocityZ = 0;
        }
      },
    },
    *enter(): Script {
      const pix = actor();
      shift = 0;
      yield* walkUp(pix, at(0, reach), yaw + Math.PI);
      isActive = true;
      const { pose } = pix.puppet;
      yield* during(0.45, (share) => {
        pose.crouch = squat * ease(share);
        pose.lean = 0.12 * ease(share);
        pose.headPitch = 0.18 * ease(share);
      });
    },
    *leave(): Script {
      const pix = actor();
      isActive = false;
      yield* release(pix, 0.5);
      yield* walkUp(pix, at(0, reach + 0.35), yaw + Math.PI);
    },
  };
}
