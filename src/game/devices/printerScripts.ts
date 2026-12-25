import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import {
  before,
  blendStance,
  facing,
  fitHands,
  reach,
  readStance,
  release,
  walkUp,
  type Actor,
  type Grip,
} from '../home/gestures.js';
import type { LooseItem } from '../salvage/library.js';
import { PAPER, PRINTER_AT, type PrinterPaper } from './printerPaper.js';
import { alongPath, smoothPath } from './softSheet.js';

/** Pix staje na wprost drukarki, tak blisko, żeby dłonie dosięgły jej wierzchu. */
const SPOT = { feed: 0.98, lift: 1.16 } as const;

function* comeUp(actor: Actor, paper: PrinterPaper, distance: number): Script {
  const spot = paper.at(new Vector3(0, 0, distance));
  const front = paper.direction(0, 0, -1);
  yield* walkUp(actor, { x: spot.x, z: spot.z }, Math.atan2(front.x, front.z));
}

/** Dłoń trzyma boczny brzeg kartki kciukiem od góry. */
function edgeGrip({ puppet }: Actor, point: Vector3, side: 'left' | 'right'): Grip {
  const sign = side === 'left' ? 1 : -1;
  return {
    point,
    fingers: facing(puppet, -sign * 0.55, -0.15, 0.85),
    thumb: facing(puppet, -sign * 0.3, 0.9, 0.2),
    curl: 0.35,
  };
}

function hold(actor: Actor, grips: { left: Grip; right: Grip }, weight: number): void {
  const { pose } = actor.puppet;
  for (const side of ['left', 'right'] as const) {
    const { point, fingers, thumb, curl } = grips[side];
    Object.assign(pose[side], { weight, curl });
    pose[side].point.copyFrom(point);
    pose[side].fingers.copyFrom(fingers);
    pose[side].thumb.copyFrom(thumb);
  }
  if (weight > 0.5) {
    blendStance(pose, readStance(pose), fitHands(actor, grips), 0.12);
  }
}

/** Trzy kartki po kolei wchodzą pod wałek. Papier ugina się na wierzchu drukarki i znika w szczelinie. */
export function* feedPaper(actor: Actor, paper: PrinterPaper, count: number): Script {
  yield* comeUp(actor, paper, SPOT.feed);
  const path = smoothPath(
    [
      [0.84, 0.66],
      [0.94, 0.5],
      [0.88, 0.28],
      [0.82, 0.04],
      [0.68, -0.12],
      [0.5, -0.17],
    ].map(([y = 0, z = 0]) => paper.at(new Vector3(0, y, z))),
  );
  const total = path.reduce((sum, point, index) => sum + (index === 0 ? 0 : Vector3.Distance(point, path[index - 1] ?? point)), 0);
  const right = paper.direction(1, 0, 0);
  const place = (index: number, moved: number): void => {
    const rise = new Vector3(0, (count - index) * 0.004, 0);
    paper.sheets[index]?.lay(
      (share) => alongPath(path, PAPER.length * (1 - share) + moved).addInPlace(rise),
      right,
    );
  };
  const grips = (moved: number): { left: Grip; right: Grip } => {
    const at = alongPath(path, 0.1 + moved);
    const half = right.scale(PAPER.width * 0.48);
    return { left: edgeGrip(actor, at.subtract(half), 'left'), right: edgeGrip(actor, at.add(half), 'right') };
  };
  // Stos wychodzi zza pleców na wysokość piersi.
  yield* during(0.7, (share) => {
    const part = ease(share);
    const back = before(actor.puppet, 0, 0.95, 0.16);
    for (let index = 0; index < count; index++) {
      paper.sheets[index]?.lay((at) => {
        const goal = alongPath(path, PAPER.length * (1 - at)).addInPlaceFromFloats(0, (count - index) * 0.004, 0);
        return Vector3.Lerp(back.add(new Vector3(0, -0.2 * at, 0)), goal, part);
      }, right);
    }
    hold(actor, grips(0), part);
  });
  for (let index = 0; index < count; index++) {
    cue('printer.feed', path[0] ?? Vector3.Zero());
    yield* during(1.05, (share) => {
      const moved = (total - 0.02) * ease(share);
      place(index, moved);
      // Dłonie popychają kartkę do szczeliny, a potem wracają po następną.
      const push = Math.min(0.34, moved) * (share < 0.6 ? 1 : 1 - ease((share - 0.6) / 0.4));
      hold(actor, grips(push), 1);
    });
    paper.sheets[index]?.hide();
  }
  yield* release(actor, 0.4);
}

/** Klapka się otwiera, nowy wkład wchodzi na miejsce starego, a Pix dociska go i zamyka klapkę. */
export function* insertInk(actor: Actor, paper: PrinterPaper, { node, half }: LooseItem): Script {
  yield* comeUp(actor, paper, SPOT.feed);
  const slot = paper.at(PRINTER_AT.ink);
  const lid = (): Grip => ({
    point: paper.at(PRINTER_AT.ink.add(new Vector3(0, 0.03, 0.09))),
    fingers: facing(actor.puppet, 0.1, -0.6, 0.8),
    thumb: facing(actor.puppet, 0.8, 0.4, 0),
    curl: 0.4,
  });
  node.setEnabled(false);
  yield* reach(actor, 'right', 0.5, lid);
  yield* during(0.45, (share) => {
    paper.lid = ease(share);
  });
  cue('step.latch', slot);
  const turn = Quaternion.RotationAxis(Vector3.Up(), Math.atan2(paper.direction(1, 0, 0).x, paper.direction(1, 0, 0).z));
  const show = (at: Vector3): void => {
    node.setEnabled(true);
    node.position.copyFrom(at);
    node.rotationQuaternion = turn;
    const { right } = actor.puppet.pose;
    right.weight = 1;
    right.point.copyFrom(at).addInPlaceFromFloats(0, half.y * 2 - 0.01, 0);
    right.fingers.copyFrom(facing(actor.puppet, 0.15, -0.75, 0.6));
    right.thumb.copyFrom(facing(actor.puppet, 0.9, 0.2, 0));
    right.curl = 0.55;
  };
  const back = before(actor.puppet, -0.26, 0.72, 0.12);
  const high = slot.add(new Vector3(0, 0.2, 0));
  yield* during(0.3, (share) => {
    actor.puppet.pose.right.point.copyFrom(Vector3.Lerp(lid().point, back, ease(share)));
  });
  yield* during(0.75, (share) => {
    const at = Vector3.Lerp(back, high, ease(share));
    at.y += 0.12 * Math.sin(Math.PI * share);
    show(at);
  });
  const deep = slot.add(new Vector3(0, -half.y * 1.45, 0));
  yield* during(0.45, (share) => {
    show(Vector3.Lerp(high, deep, ease(share)));
  });
  cue('step.part', slot);
  yield* during(0.15);
  yield* reach(actor, 'right', 0.3, lid);
  yield* during(0.4, (share) => {
    paper.lid = 1 - ease(share);
  });
  node.setEnabled(false);
  cue('step.cover', slot);
  yield* release(actor, 0.4);
}

/** Położenie kartki przed oczami Pixa, zadrukowaną stroną do niego. */
function atEyes({ puppet }: Actor, share: number): Vector3 {
  return before(puppet, 0, 1.36 - PAPER.length * 0.92 * share, 0.5 - 0.14 * share + 0.05 * Math.sin(share * Math.PI));
}

/** Pix schyla się po oderwany wydruk i podnosi go przed oczy. */
export function* liftPrint(actor: Actor, paper: PrinterPaper): Script {
  const print = paper.sheets[3];
  if (print === undefined) {
    return;
  }
  const lying = (share: number): Vector3 =>
    paper.at(new Vector3(0, 0.3 - 0.27 * Math.min(1, share * 1.5) ** 0.8, 0.44 + 0.42 * share));
  const right = paper.direction(1, 0, 0);
  print.lay(lying, right);
  yield* comeUp(actor, paper, SPOT.lift);
  const grips = (along: (share: number) => Vector3): { left: Grip; right: Grip } => {
    const at = along(0.62);
    const half = right.scale(PAPER.width * 0.48);
    return { left: edgeGrip(actor, at.subtract(half), 'left'), right: edgeGrip(actor, at.add(half), 'right') };
  };
  const low = grips(lying);
  yield* reach(actor, 'left', 0.5, () => low.left, { other: () => low.right });
  yield* reach(actor, 'right', 0.3, () => low.right, { other: () => low.left });
  cue('printer.tear', lying(0.5));
  yield* during(0.95, (share) => {
    const part = ease(share);
    const along = (at: number): Vector3 => Vector3.Lerp(lying(at), atEyes(actor, at), part);
    print.lay(along, right);
    hold(actor, grips(along), 1);
    actor.puppet.pose.headPitch *= 0.95;
  });
  yield* during(0.35, () => {
    hold(actor, grips((at) => atEyes(actor, at)), 1);
  });
}

/** Składa obejrzany wydruk i chowa go do plecaka. */
export function* pocketPrint(actor: Actor, paper: PrinterPaper): Script {
  const print = paper.sheets[3];
  if (print === undefined) {
    return;
  }
  const right = paper.direction(1, 0, 0);
  yield* during(0.85, (share) => {
    const part = ease(share);
    const goal = before(actor.puppet, -0.24, 0.92, -0.16);
    const along = (at: number): Vector3 => {
      const folded = Math.min(at, 1 - at) * 2 * part + at * (1 - part);
      const point = Vector3.Lerp(atEyes(actor, folded), goal.add(new Vector3(0, -0.2 * folded, 0)), part);
      point.y += 0.16 * Math.sin(Math.PI * part);
      return point;
    };
    print.lay(along, right);
    const at = along(0.6);
    hold(actor, { left: edgeGrip(actor, at.subtract(right.scale(0.2)), 'left'), right: edgeGrip(actor, at.add(right.scale(0.1)), 'right') }, 1);
    actor.puppet.pose.left.weight = 1 - part;
  });
  print.hide();
  yield* release(actor, 0.35);
}
