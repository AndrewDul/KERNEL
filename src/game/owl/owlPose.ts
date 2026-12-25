import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

/** Układ kości sowy. Kąty skrzydeł są te same co w tools/hero/owl.py, bo tam powstał stan złożony. */
export interface OwlPose {
  /** 0 to skrzydła rozłożone, 1 złożone. */
  fold: number;
  /** Uniesienie skrzydeł w radianach i to samo z opóźnieniem na końcówkach. */
  flap: number;
  flapTip: number;
  /** Pochylenie ciała do lotu i przechył w skręcie. */
  pitch: number;
  bank: number;
  headYaw: number;
  headPitch: number;
  /** 0 to nogi pod ciałem, 1 podkulone w locie. */
  tuck: number;
}

export const PERCHED: OwlPose = {
  fold: 1,
  flap: 0,
  flapTip: 0,
  pitch: 0,
  bank: 0,
  headYaw: 0,
  headPitch: 0,
  tuck: 0,
};

const RAD = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Kąt na zewnątrz (0) i do tyłu (90): rozłożone i złożone. */
const ARM = { Wing: [16, 35], Fore: [-24, -112], Hand: [10, 8] } as const;
const COVER = [80, 14] as const;
const PRIMARIES = 8;
const SECONDARIES = 7;
const primary = (i: number): readonly [number, number] => [6 + 7.6 * i, 3 + 1.1 * i];
const secondary = (i: number): readonly [number, number] => [68 + 3.2 * i, 4 + 2 * i];
/** Pierwsze lotki drugiego rzędu wyrastają z przedramienia, a pozostałe z ramienia. */
const ON_FOREARM = 4;

/** Obrót złożonego lewego skrzydła: jego oś idzie w dół i do tyłu, a wierzch patrzy na zewnątrz. */
const FOLDED = ((): Quaternion => {
  const along = new Vector3(-0.085, -0.95, -0.24).normalize();
  const out = new Vector3(1, 0.02, 0.02);
  out.subtractInPlace(along.scale(Vector3.Dot(out, along))).normalize();
  const across = Vector3.Cross(along, out);
  const matrix = Matrix.FromValues(
    along.x, along.y, along.z, 0,
    out.x, out.y, out.z, 0,
    across.x, across.y, across.z, 0,
    0, 0, 0, 1,
  );
  return Quaternion.FromRotationMatrix(matrix);
})();

export interface BoneTurn {
  bone: string;
  turn: Quaternion;
}

/** Obroty wszystkich kości dla podanego ułożenia. Czysty rachunek, bez sceny. */
export function owlTurns(pose: OwlPose): BoneTurn[] {
  const { fold, flap, flapTip, pitch, bank, headYaw, headPitch, tuck } = pose;
  const turns: BoneTurn[] = [];
  const add = (bone: string, turn: Quaternion): void => {
    turns.push({ bone, turn });
  };
  const change = ([open, closed]: readonly [number, number]): number => (closed - open) * fold * RAD;
  add('Body', Quaternion.RotationAxis(Z, bank).multiply(Quaternion.RotationAxis(X, pitch)));
  // Głowa zostaje poziomo, niezależnie od pochylenia ciała.
  add(
    'Head',
    Quaternion.RotationAxis(X, -pitch * 0.92)
      .multiply(Quaternion.RotationAxis(Y, headYaw))
      .multiply(Quaternion.RotationAxis(X, headPitch)),
  );
  add('Tail', Quaternion.RotationAxis(X, -0.12 * tuck));
  for (const [side, k] of [
    [1, 'L'],
    [-1, 'R'],
  ] as const) {
    const about = (angle: number): Quaternion => Quaternion.RotationAxis(Y, angle * side);
    const lift = (angle: number): Quaternion => Quaternion.RotationAxis(Z, angle * side);
    const [wing, fore, hand] = [change(ARM.Wing), change(ARM.Fore), change(ARM.Hand)];
    const { x, y, z, w } = FOLDED;
    // Prawe skrzydło jest lustrzanym odbiciem lewego.
    const closed = side > 0 ? FOLDED : new Quaternion(x, -y, -z, w);
    const open = Quaternion.RotationAxis(X, -pitch * 0.86).multiply(lift(flap));
    add(`Wing_${k}`, Quaternion.Slerp(open, closed, fold).multiply(about(wing)));
    add(`Fore_${k}`, lift(flapTip * 0.45 * (1 - fold)).multiply(about(fore - wing)));
    add(`Hand_${k}`, lift(flapTip * 0.7 * (1 - fold)).multiply(about(hand - fore)));
    for (let i = 0; i < PRIMARIES; i++) {
      add(`P${String(i)}_${k}`, about(change(primary(i)) - hand));
    }
    for (let i = 0; i < SECONDARIES; i++) {
      add(`S${String(i)}_${k}`, about(change(secondary(i)) - (i < ON_FOREARM ? fore : wing)));
    }
    const cover = change(COVER);
    add(`CovW_${k}`, about(cover - wing));
    add(`CovF_${k}`, about(cover - fore));
    add(`CovH_${k}`, about(cover - hand));
    add(`Leg_${k}`, Quaternion.RotationAxis(X, -pitch * (1 - tuck) + 0.55 * tuck));
    add(`Shank_${k}`, Quaternion.RotationAxis(X, 0.5 * tuck));
    add(`Foot_${k}`, Quaternion.RotationAxis(X, 0.75 * tuck));
  }
  return turns;
}
