import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Side } from '../animation/bodyPose.js';
import { standDrop, SWIVEL, TOP, type BenchSet } from '../home/benchScripts.js';
import type { Furniture } from '../home/furniture.js';
import { PIX_BODY, type ItemPose } from '../home/gestures.js';
import type { Tool } from './graphs.js';
import type { LooseItem } from './library.js';

/** Narzędzie, które da się wziąć, prowadzić i odłożyć. */
export interface HandTool {
  piece: Pick<Furniture, 'node' | 'hold' | 'homePose' | 'putBack'>;
  side: Side;
}

/**
 * Miejsce pracy Pixa: stół Patcha, otwarty terminal albo podłoga przy krześle. Pix jest po stronie
 * +Z i patrzy w stronę −Z, a +X to jego prawa ręka. Wszystkie wymiary są w metrach.
 */
export interface WorkPlace {
  readonly position: Vector3;
  readonly yaw: number;
  /** Wysokość powierzchni, na której leżą narzędzia i tacka. */
  readonly top: number;
  /** Bliższa Pixowi krawędź tej powierzchni. */
  readonly edge: number;
  /** Urządzenie stoi na stałe w tym położeniu. Bez niego leży na obrotowej podstawce. */
  readonly fixed?: ItemPose;
  /** Miejsce tacki i pierwszego narzędzia, gdy nie wynika z szerokości urządzenia. */
  readonly tray?: { x: number; z: number };
  readonly toolsAt?: { x: number; z: number };
  readonly cover?: { x: number; z: number };
  /** Skrzynki, na których leży tacka i narzędzia, gdy obok nie ma blatu. Środki w układzie miejsca. */
  readonly tables?: readonly { x: number; z: number; yaw?: number }[];
  /** Najmniejszy przysiad podczas pracy, w metrach modelu. */
  readonly squat?: number;
  /** Położenie ciała w bok i granice, w których Pix może się przesunąć. */
  readonly body: {
    readonly x: number;
    low: number;
    high: number;
    slide: (x: number, dt: number) => void;
    /** Podnosi siedzisko, żeby barki znalazły się nad wyższym sprzętem. `top` to wysokość pracy nad blatem. */
    raise?: (top: number, dt: number) => void;
  };
}

/** Punkt z układu miejsca pracy w świecie. */
export function placeAt({ position, yaw }: Pick<WorkPlace, 'position' | 'yaw'>, x: number, y: number, z: number): Vector3 {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return new Vector3(position.x + x * cos + z * sin, position.y + y, position.z - x * sin + z * cos);
}

/** Punkt świata w układzie miejsca pracy. */
export function toPlace({ position, yaw }: Pick<WorkPlace, 'position' | 'yaw'>, point: Vector3): Vector3 {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const dx = point.x - position.x;
  const dz = point.z - position.z;
  return new Vector3(dx * cos - dz * sin, point.y - position.y, dx * sin + dz * cos);
}

/** Wysokość wieka skrzynki, na której Pix rozkłada narzędzia. */
export const CRATE_TOP = 0.392;

/** Wysokość siedziska ponad zwykłą dla pracy na danej wysokości nad blatem. */
export const seatRaise = (height: number): number => 0.48 + 0.9 * Math.max(0, Math.min(0.24, height - 0.18));

/** Taboret przy stole Patcha podjeżdża na kółkach tam, gdzie pracuje dłoń. */
export function benchPlace(set: BenchSet): WorkPlace {
  const { bench, stool } = set;
  const carriage = stool.find('Carriage');
  const position = bench.node.getAbsolutePosition().clone();
  return {
    position,
    yaw: bench.yaw,
    top: TOP,
    edge: 0.67,
    body: {
      get x() {
        return carriage.position.x;
      },
      low: -0.95,
      high: 0.5,
      slide: (x) => {
        stool.shift('Carriage', 'x', x);
      },
      raise: (height, dt) => {
        const goal = SWIVEL + seatRaise(height) - standDrop(set, PIX_BODY);
        const { y } = stool.find('Swivel').position;
        if (Math.abs(goal - y) > 1e-3) {
          stool.shift('Swivel', 'y', y + Math.sign(goal - y) * Math.min(Math.abs(goal - y), 0.45 * dt));
        }
      },
    },
  };
}

/** Zwykły model w roli narzędzia. */
export class PropTool implements HandTool {
  readonly side = 'right';
  readonly piece: HandTool['piece'];

  constructor({ node }: LooseItem, home: () => ItemPose) {
    const hold = (position: Vector3, rotation: Quaternion): void => {
      node.position.copyFrom(position);
      node.rotationQuaternion ??= new Quaternion();
      node.rotationQuaternion.copyFrom(rotation);
      node.computeWorldMatrix(true);
    };
    this.piece = {
      node,
      hold,
      homePose: home,
      putBack: () => {
        const { position, rotation } = home();
        hold(position, rotation);
      },
    };
  }
}

/** Przestawione na czas pracy narzędzie Patcha. Po niej wraca na swoje miejsce. */
export function movedTool(piece: Furniture, home: () => ItemPose): HandTool {
  return {
    side: 'right',
    piece: {
      node: piece.node,
      hold: (position, rotation) => {
        piece.hold(position, rotation);
      },
      homePose: home,
      putBack: () => {
        const { position, rotation } = home();
        piece.hold(position, rotation);
      },
    },
  };
}

export type StageTools = Readonly<Partial<Record<Exclude<Tool, 'hand'>, HandTool>>>;
