import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Area } from '../layout.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import { isNearFrame, type ViewArea } from '../view.js';
import type { BinWorld } from '../world.js';
import { HALL, HALL_CAVE, ROOM, ROOM_CAVE, WING_TOP } from './wing.js';

/** Korytarz i ściany gabinetu z własnych modeli. Wyposażenie i badanie są w officeRoom.ts. */
export class OfficeWing {
  readonly #parts: { item: LooseItem; center: Vector3; radius: number; cover: string | undefined }[] = [];

  /** Bryły dachu dla deszczu, kliknięć i strzałów. Powstają od razu, zanim wczytają się modele. */
  static shade(world: BinWorld, scene: Scene): void {
    for (const [cave, area] of [
      [HALL_CAVE, HALL],
      [ROOM_CAVE, ROOM],
    ] as const) {
      const box = CreateBox('wing shade', { width: area.maxX - area.minX + 0.5, height: 0.2, depth: area.maxZ - area.minZ }, scene);
      box.position.set((area.minX + area.maxX) / 2, WING_TOP + 0.1, (area.minZ + area.maxZ) / 2);
      world.addCaveSurface(cave, box);
      box.dispose();
    }
  }

  static async create(
    library: SalvageLibrary,
    world: BinWorld,
    register: (meshes: readonly AbstractMesh[]) => void,
  ): Promise<OfficeWing> {
    const wing = new OfficeWing();
    await Promise.all(
      (
        [
          ['wingHall', HALL, undefined],
          ['wingHallRoof', HALL, HALL_CAVE],
          ['wingRoom', ROOM, undefined],
          ['wingRoomRoof', ROOM, ROOM_CAVE],
        ] as const
      ).map(async ([model, area, cover]) => {
        const item = await library.prop(model);
        item.node.position.set(area.minX, 0, area.minZ);
        item.node.rotationQuaternion = Quaternion.Identity();
        item.mesh.receiveShadows = true;
        register([item.mesh]);
        if (cover !== undefined) {
          world.addCover(cover, item.mesh);
        }
        wing.#parts.push({ item, cover, ...sphereOf(area) });
      }),
    );
    return wing;
  }

  update(view: ViewArea): void {
    for (const { item, center, radius } of this.#parts) {
      item.node.setEnabled(isNearFrame(view, center, radius));
    }
  }
}

function sphereOf(area: Area): { center: Vector3; radius: number } {
  const [width, depth] = [area.maxX - area.minX, area.maxZ - area.minZ];
  return {
    center: new Vector3((area.minX + area.maxX) / 2, 1.5, (area.minZ + area.maxZ) / 2),
    radius: Math.hypot(width, depth, 3) / 2,
  };
}
