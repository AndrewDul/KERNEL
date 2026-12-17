import { toLocal, toWorld, type BoxFootprint, type Structure } from '../structures.js';
import collision from './restore/Collision.json';

/** Ułożenie kontenera na mapie. */
export interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Etapy otwierania ważne dla kolizji. */
export type ContainerStage = 'closed' | 'opening' | 'open';

interface CollisionBox {
  id: string;
  space: string;
  center: number[];
  size: number[];
  mode: string;
}

/** Wysokości nad podłogą, w których bryła zatrzymuje Pixa. */
const BODY_BOTTOM = 0.3;
const BODY_TOP = 1.05;

const FLOOR = collision.floorY;
/** Połowa szerokości i długości podłogi oraz zasięg najazdu z pliku Collision.json. */
const HALF_WIDTH = collision.nominalSize[0] === undefined ? 1.5 : collision.nominalSize[0] / 2;
const HALF_LENGTH = collision.nominalSize[2] === undefined ? 3 : collision.nominalSize[2] / 2;
const RAMP_HALF_WIDTH = 1.305;
const RAMP_END = 4;
/** Boki najazdu łagodnie schodzą do podłoża, żeby Pix nie podskakiwał na krawędzi. */
const RAMP_EDGE = 0.3;

/** Zawiasy i kąt pełnego otwarcia z pliku Interaction.json. */
const HINGES = {
  Door_L: { x: -1.33, z: 2.94, openYaw: (-110 * Math.PI) / 180 },
  Door_R: { x: 1.33, z: 2.94, openYaw: (110 * Math.PI) / 180 },
} as const;

function isDoor(space: string): space is keyof typeof HINGES {
  return space in HINGES;
}

function blocksBody({ center, size }: CollisionBox): boolean {
  const middle = center[1] ?? 0;
  const half = (size[1] ?? 0) / 2;
  return middle + half > BODY_BOTTOM && middle - half < BODY_TOP;
}

/** Kolizje, podłoga i strefy kontenera w układzie mapy. */
export class ContainerShape {
  readonly structure: Structure;
  readonly #place: Placement;

  constructor(place: Placement) {
    this.#place = place;
    this.structure = {
      x: place.x,
      z: place.z,
      radius: 5.2,
      solids: [],
      floorAt: (x, z) => this.#floorAt(x, z),
    };
    this.setStage('closed');
  }

  /** Podmienia bryły: drzwi zamknięte, w ruchu (cały ich zasięg) albo rozchylone. */
  setStage(stage: ContainerStage): void {
    const solids: BoxFootprint[] = [];
    for (const box of collision.boxes as CollisionBox[]) {
      if (!blocksBody(box) || (box.mode === 'until_OPEN' && stage === 'open')) {
        continue;
      }
      solids.push(this.#footprint(box, stage === 'open'));
    }
    if (stage === 'opening') {
      solids.push(this.#triggerBox('Door_Clearance'));
    }
    this.structure.solids = solids;
  }

  /** Czy punkt należy do bryły kontenera. `margin` ją powiększa. */
  contains(x: number, z: number, margin = 0): boolean {
    const local = toLocal(this.#place, x, z);
    return (
      Math.abs(local.x) <= HALF_WIDTH + margin && Math.abs(local.z) <= HALF_LENGTH + margin
    );
  }

  /** Strefa, w której dach i zasłaniające ściany znikają. */
  isInterior(x: number, z: number, margin: number): boolean {
    return this.#isInTrigger('Interior_Trigger', x, z, margin);
  }

  /** Zasięg ruchu skrzydeł. Pix nie może tu stać podczas otwierania. */
  isInDoorway(x: number, z: number, margin: number): boolean {
    return this.#isInTrigger('Door_Clearance', x, z, margin);
  }

  #isInTrigger(name: string, x: number, z: number, margin: number): boolean {
    const box = this.#triggerBox(name);
    const local = toLocal(box, x, z);
    return Math.abs(local.x) <= box.halfX + margin && Math.abs(local.z) <= box.halfZ + margin;
  }

  #triggerBox(name: string): BoxFootprint {
    const trigger = collision.triggers.find(({ node }) => node === name);
    if (trigger === undefined) {
      throw new Error(`Collision.json nie opisuje strefy ${name}.`);
    }
    const [x = 0, , z = 0] = trigger.center;
    const [width = 0, , length = 0] = trigger.size;
    return {
      ...toWorld(this.#place, x, z),
      yaw: this.#place.yaw,
      halfX: width / 2,
      halfZ: length / 2,
    };
  }

  #footprint(box: CollisionBox, isOpen: boolean): BoxFootprint {
    const [x = 0, , z = 0] = box.center;
    const [width = 0, , length = 0] = box.size;
    const size = { halfX: width / 2, halfZ: length / 2 };
    if (!isDoor(box.space)) {
      return { ...toWorld(this.#place, x, z), yaw: this.#place.yaw, ...size };
    }
    const hinge = HINGES[box.space];
    const turn = isOpen ? hinge.openYaw : 0;
    const inRoot = toWorld({ x: hinge.x, z: hinge.z, yaw: turn }, x, z);
    return {
      ...toWorld(this.#place, inRoot.x, inRoot.z),
      yaw: this.#place.yaw + turn,
      ...size,
    };
  }

  #floorAt(x: number, z: number): number | undefined {
    const local = toLocal(this.#place, x, z);
    const side = Math.abs(local.x);
    if (side <= HALF_WIDTH && Math.abs(local.z) <= HALF_LENGTH) {
      return this.#place.y + FLOOR;
    }
    if (local.z > HALF_LENGTH && local.z < RAMP_END && side < RAMP_HALF_WIDTH + RAMP_EDGE) {
      const slope = (RAMP_END - local.z) / (RAMP_END - HALF_LENGTH);
      const edge = Math.min(1, (RAMP_HALF_WIDTH + RAMP_EDGE - side) / RAMP_EDGE);
      return this.#place.y + FLOOR * slope * edge;
    }
    return undefined;
  }
}
