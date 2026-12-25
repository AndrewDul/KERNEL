import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ease } from '../animation/script.js';
import type { LocalLight } from '../layout.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import type { BoxFootprint, Structure } from '../structures.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { HALL, ROOM } from './wing.js';

/** Ustawienie wyposażenia w metrach mapy. Kąt 0 to przód w stronę +Z. */
export const OFFICE = {
  chair: { x: 51.1, z: 51, yaw: Math.PI / 4 },
  desk: { x: 50.6, z: 45.62, yaw: 0 },
  rack: { x: 55.9, z: 45.55, yaw: 0 },
  drawers: { x: 45.05, z: 52.6, yaw: Math.PI / 2 },
  lamp: { x: 44.7, y: 2.75, z: 50.2, yaw: 1.25 },
  arms: [
    { x: 49.25, z: 51.1, yaw: 1.5 },
    { x: 51.2, z: 49.2, yaw: 0.1 },
  ],
  ink: { x: 48.1, z: 48.35, yaw: 0.7 },
} as const;

/** Panel serwisowy leży w pochyłym blacie konsoli, przodem do góry i do Pixa. */
export const TERMINAL = { x: 49.88, y: 0.42, z: 45.86, yaw: 0, tilt: -1.08 } as const;

const at = (place: { x: number; z: number; yaw: number }, halfX: number, halfZ: number, x = 0, z = 0): BoxFootprint => ({
  x: place.x + x * Math.cos(place.yaw) + z * Math.sin(place.yaw),
  z: place.z - x * Math.sin(place.yaw) + z * Math.cos(place.yaw),
  yaw: place.yaw,
  halfX,
  halfZ,
});

export function officeStructure(): Structure {
  return {
    x: (ROOM.minX + ROOM.maxX) / 2,
    z: (ROOM.minZ + ROOM.maxZ) / 2,
    radius: 9,
    solids: [
      at(OFFICE.desk, 1.62, 0.42),
      at(OFFICE.rack, 0.52, 0.34),
      at(OFFICE.drawers, 0.68, 0.36),
      at(OFFICE.chair, 0.5, 0.5),
      at(OFFICE.chair, 0.09, 1.05, 0.92, 0.1),
      at(OFFICE.chair, 0.09, 1.05, -0.92, 0.1),
      ...OFFICE.arms.map((arm) => at(arm, 0.26, 0.26)),
    ],
    floorAt: () => undefined,
  };
}

/** Ściana korytarza od strony Kosza. Bez niej wycięta hałda otwierałaby drugie, niewidoczne wejście. */
export function hallStructure(): Structure {
  const length = ROOM.minZ + 0.6 - (HALL.minZ + 0.2);
  const z = HALL.minZ + 0.2 + length / 2;
  return {
    x: HALL.minX,
    z,
    radius: length / 2 + 0.5,
    solids: [{ x: HALL.minX, z, yaw: 0, halfX: 0.16, halfZ: length / 2 }],
    floorAt: () => undefined,
  };
}

/** Kąty ramienia: obrót podstawy, uniesienie, zgięcie i pochylenie czujnika, w radianach. */
export interface ArmPose {
  turn: number;
  lift: number;
  fold: number;
  head: number;
}

const HANGING: ArmPose = { turn: 0.5, lift: -0.75, fold: 1.35, head: 0.5 };
export const ARM_READY: ArmPose = { turn: 0, lift: -0.35, fold: 0.7, head: 0.35 };

interface Arm {
  joints: { turn: TransformNode; lift: TransformNode; fold: TransformNode; head: TransformNode };
  now: ArmPose;
  goal: ArmPose;
}

/** Co pokazują trzy ekrany gabinetu. */
export interface OfficeImage {
  title: string;
  lines: readonly string[];
  /** Pasek postępu od 0 do 1. */
  progress?: number;
  /** Miejsce linii skanera na sylwetce od 0 (głowa) do 1 (stopy). */
  scan?: number;
}

const SCREEN = { width: 512, height: 300 } as const;

/** Fotel, ramiona, skaner, konsola i ekrany. Trzy wyglądy: zgaszony, naprawiany i uruchomiony. */
export class OfficeRoom {
  readonly meshes: AbstractMesh[] = [];
  readonly #scene: Scene;
  readonly #items: LooseItem[] = [];
  readonly #arms: Arm[] = [];
  readonly #screens: { texture: DynamicTexture; material: StandardMaterial; level: number; wait: number }[] = [];
  #bar: TransformNode | undefined;
  /** Miejsce łuku skanera na szynach od 0 (za głową) do 1 (przed stopami). */
  bar = 0;
  #barNow = 0;
  #isOn = false;
  #time = 0;
  readonly light: LocalLight = {
    x: OFFICE.chair.x + 0.6,
    y: 2.6,
    z: OFFICE.chair.z + 0.4,
    rgb: [0.72, 0.9, 1],
    range: 9,
    isEnclosed: true,
    strength: 1.1,
  };

  private constructor(scene: Scene) {
    this.#scene = scene;
  }

  static async create(library: SalvageLibrary, scene: Scene): Promise<OfficeRoom> {
    const room = new OfficeRoom(scene);
    const put = (item: LooseItem, place: { x: number; y?: number; z: number; yaw: number }, pitch = 0): void => {
      item.node.position.set(place.x, place.y ?? 0, place.z);
      item.node.rotationQuaternion = Quaternion.RotationYawPitchRoll(place.yaw, pitch, 0);
      room.#items.push(item);
      room.meshes.push(item.mesh);
    };
    const [chair, gantry, desk, rack, drawers, lamp, big, ...small] = await Promise.all([
      library.prop('scanChair'),
      library.jointed('scanGantry', ['bar']),
      library.prop('officeDesk'),
      library.prop('officeRack'),
      library.prop('officeDrawers'),
      library.prop('officeLamp'),
      library.prop('officeScreen'),
      library.prop('officeScreenSmall'),
      library.prop('officeScreenSmall'),
    ]);
    put(chair, OFFICE.chair);
    put(desk, OFFICE.desk);
    put(rack, OFFICE.rack);
    put(drawers, OFFICE.drawers);
    put(lamp, OFFICE.lamp);
    gantry.root.position.set(OFFICE.chair.x, 0, OFFICE.chair.z);
    gantry.root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), OFFICE.chair.yaw);
    room.#bar = gantry.joints.get('bar');
    room.meshes.push(...gantry.meshes);
    for (const place of OFFICE.arms) {
      const arm = await library.jointed('scanArm', ['turn', 'lift', 'fold', 'head']);
      arm.root.position.set(place.x, 0, place.z);
      arm.root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), place.yaw);
      const joint = (name: string): TransformNode => arm.joints.get(name) ?? arm.root;
      room.#arms.push({
        joints: { turn: joint('turn'), lift: joint('lift'), fold: joint('fold'), head: joint('head') },
        now: { ...HANGING },
        goal: { ...HANGING },
      });
      room.meshes.push(...arm.meshes);
    }
    const { x, z } = OFFICE.desk;
    put(big, { x: x + 0.55, y: 1.92, z: z - 0.32, yaw: 0 }, 0.08);
    room.#addScreen(big, 1.7, 1);
    for (const [index, item] of small.entries()) {
      const isLeft = index === 0;
      put(item, { x: x + (isLeft ? -0.98 : 2.0), y: isLeft ? 1.72 : 1.6, z: z - 0.05, yaw: isLeft ? 0.42 : -0.42 }, 0.1);
      room.#addScreen(item, 0.82, 0.6);
    }
    return room;
  }

  /** Obraz to osobna płaszczyzna przed ramą monitora, z własną teksturą. */
  #addScreen({ node }: LooseItem, width: number, height: number): void {
    const name = `Office screen ${String(this.#screens.length + 1)}`;
    const texture = new DynamicTexture(name, SCREEN, this.#scene, true);
    texture.anisotropicFilteringLevel = 8;
    const material = new StandardMaterial(name, this.#scene);
    material.disableLighting = true;
    material.emissiveTexture = texture;
    material.emissiveColor = Color3.Black();
    material.backFaceCulling = false;
    const plane = CreatePlane(name, { width, height }, this.#scene);
    plane.parent = node;
    plane.position.set(0, 0, 0.06);
    plane.isPickable = false;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    (plane as { material: Material | null }).material = material;
    texture.update();
    this.meshes.push(plane);
    this.#screens.push({ texture, material, level: 0, wait: 0 });
  }

  get isOn(): boolean {
    return this.#isOn;
  }

  /** `isGradual` zapala ekrany po kolei i kalibruje ramiona. Bez tego pokój od razu działa. */
  power(isOn: boolean, isGradual = false): void {
    this.#isOn = isOn;
    for (const [index, screen] of this.#screens.entries()) {
      screen.wait = isGradual ? 0.5 + index * 0.9 : 0;
      if (!isGradual) {
        screen.level = isOn ? 1 : 0;
      }
    }
    for (const arm of this.#arms) {
      arm.goal = { ...(isOn ? ARM_READY : HANGING) };
      if (!isGradual) {
        arm.now = { ...arm.goal };
      }
    }
  }

  aimArm(index: number, pose: ArmPose): void {
    const arm = this.#arms[index];
    if (arm !== undefined) {
      arm.goal = { ...pose };
    }
  }

  draw(index: number, image: OfficeImage): void {
    const screen = this.#screens[index];
    if (screen === undefined) {
      return;
    }
    const { texture } = screen;
    const paint = texture.getContext() as CanvasRenderingContext2D;
    const { width, height } = SCREEN;
    paint.fillStyle = '#04141c';
    paint.fillRect(0, 0, width, height);
    paint.strokeStyle = '#155066';
    paint.lineWidth = 3;
    paint.strokeRect(8, 8, width - 16, height - 16);
    paint.fillStyle = '#8ff4ff';
    paint.textBaseline = 'middle';
    paint.font = '700 34px Consolas, monospace';
    paint.fillText(image.title, 28, 44, width - 56);
    paint.font = '600 27px Consolas, monospace';
    paint.fillStyle = '#d5fbff';
    const isWide = image.scan === undefined;
    for (const [row, text] of image.lines.slice(0, 5).entries()) {
      paint.fillText(text, 28, 96 + row * 36, isWide ? width - 56 : width - 210);
    }
    if (image.scan !== undefined) {
      figure(paint, width - 96, 60, 1.25, image.scan);
    }
    if (image.progress !== undefined) {
      paint.fillStyle = '#123c4a';
      paint.fillRect(28, height - 38, width - 56, 14);
      paint.fillStyle = '#4fe3c0';
      paint.fillRect(28, height - 38, (width - 56) * image.progress, 14);
    }
    texture.update(true);
  }

  update(dt: number, view: ViewArea): void {
    this.#time += dt;
    for (const { node } of this.#items) {
      node.setEnabled(isNearFrame(view, node.position, 2.5));
    }
    for (const screen of this.#screens) {
      screen.wait -= dt;
      const goal = this.#isOn && screen.wait <= 0 ? 1 : 0;
      screen.level += Math.sign(goal - screen.level) * Math.min(Math.abs(goal - screen.level), dt * 1.6);
      const flicker = screen.level < 1 ? 0.7 + 0.3 * Math.sin(this.#time * 40) : 1;
      const level = screen.level * flicker * 0.95;
      screen.texture.level = level;
    }
    const share = 1 - Math.exp(-2.6 * dt);
    for (const { joints, now, goal } of this.#arms) {
      for (const key of ['turn', 'lift', 'fold', 'head'] as const) {
        now[key] += (goal[key] - now[key]) * share;
      }
      joints.turn.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), now.turn);
      for (const key of ['lift', 'fold', 'head'] as const) {
        joints[key].rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), now[key]);
      }
    }
    this.#barNow += (this.bar - this.#barNow) * (1 - Math.exp(-3.4 * dt));
    if (this.#bar !== undefined) {
      this.#bar.position.z = -0.8 + 1.8 * ease(Math.max(0, Math.min(1, this.#barNow)));
    }
  }
}

/** Prosta sylwetka robota z linią skanera. */
function figure(paint: CanvasRenderingContext2D, x: number, y: number, size: number, scan: number): void {
  paint.save();
  paint.translate(x, y);
  paint.scale(size, size);
  paint.strokeStyle = '#4fd9ef';
  paint.lineWidth = 3;
  paint.strokeRect(-30, 0, 60, 44);
  paint.strokeRect(-20, 50, 40, 46);
  paint.strokeRect(-18, 100, 13, 42);
  paint.strokeRect(5, 100, 13, 42);
  paint.fillStyle = '#ffe28a';
  paint.fillRect(-42, 142 * scan - 1, 84, 4);
  paint.restore();
}
