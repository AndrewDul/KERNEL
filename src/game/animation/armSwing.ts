import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { setWorldRotation, updateMatrices } from '../legs.js';
import { requireNode } from '../models.js';
import { mix } from './script.js';

/** Ruch rąk w jednym chodzie. Kąty w radianach. */
interface Swing {
  /** Wychylenie ramienia w przód i w tył. */
  reach: number;
  /** Ramię w biegu pracuje bardziej z tyłu niż z przodu. */
  back: number;
  /** Stałe zgięcie łokcia i dodatkowe zgięcie, gdy ręka idzie do przodu. */
  elbow: number;
  pump: number;
}

/** W marszu ręce kołyszą się delikatnie, a w biegu zgięte łokcie mocno pracują. */
const WALK: Swing = { reach: 0.3, back: 0, elbow: 0.14, pump: 0.14 };
const RUN: Swing = { reach: 0.88, back: 0.12, elbow: 1.25, pump: 0.35 };

interface Arm {
  upper: TransformNode;
  elbow: TransformNode;
  rest: { upper: Quaternion; elbow: Quaternion };
  /** Ręka idzie przeciwnie do nogi po tej samej stronie. */
  side: 1 | -1;
}

/** Wymachy rąk Pixa zgodne z krokami. Zastępują ruch rąk z klipu Walk. */
export class ArmSwing {
  readonly #arms: readonly Arm[];

  /** Tworzyć przed uruchomieniem klipów, bo zapamiętuje spoczynkowe ułożenie rąk. */
  constructor(nodes: ReadonlyMap<string, TransformNode>) {
    this.#arms = (['L', 'R'] as const).map((side) => {
      const upper = requireNode(nodes, `UpperArm_${side}`);
      const elbow = requireNode(nodes, `Elbow_${side}`);
      return {
        upper,
        elbow,
        rest: { upper: restOf(upper), elbow: restOf(elbow) },
        side: side === 'L' ? 1 : -1,
      };
    });
  }

  /**
   * `phase` to faza kroku od 0 do 1, a `across` oś ciała w jego lewo. Udziały chodu i biegu są
   * od 0 do 1. Klipy zapisują obie kości w każdej klatce, więc obroty się nie sumują.
   */
  apply(phase: number, walk: number, run: number, across: Vector3): void {
    if (walk < 0.01) {
      return;
    }
    const part = (key: keyof Swing): number => mix(WALK[key], RUN[key], run);
    for (const { upper, elbow, rest, side } of this.#arms) {
      const swing = Math.cos(phase * 2 * Math.PI) * side;
      blend(upper, rest.upper, walk);
      blend(elbow, rest.elbow, walk);
      updateMatrices(upper);
      turn(upper, across, (swing * part('reach') + part('back')) * walk);
      const forward = Math.max(0, -swing);
      turn(elbow, across, -(part('elbow') + part('pump') * forward) * walk);
    }
  }
}

function restOf(node: TransformNode): Quaternion {
  return node.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(node.rotation);
}

function blend(node: TransformNode, rest: Quaternion, share: number): void {
  if (node.rotationQuaternion !== null) {
    Quaternion.SlerpToRef(node.rotationQuaternion, rest, share, node.rotationQuaternion);
  }
}

/** Dodatni kąt odchyla kończynę do tyłu, a ujemny do przodu. */
function turn(node: TransformNode, across: Vector3, angle: number): void {
  setWorldRotation(
    node,
    Quaternion.RotationAxis(across, angle).multiply(node.absoluteRotationQuaternion),
  );
}
