import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { isNearFrame, type ViewArea } from '../view.js';
import type { Climate } from './climate.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import { sagging, Strand } from './strand.js';
import { buildPart, loadModel } from './villageGlb.js';
import type { BoatPlan, Spot } from './world.js';

const FAR_ZOOM = 26;
const ROPE = { layer: 'rope', tint: [1, 0.86, 0.66] as Spot, radius: 0.028 } as const;
const ROPE_SEGMENTS = 14;

/** Łódka Móla przy pomoście. Kołysze się na falach, a cumy poruszają się razem z nią. */
export class Boat {
  readonly plan: BoatPlan;
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #firstLod: number;
  #node: TransformNode | undefined;
  #levels: Mesh[][] = [];
  #ropes: { strand: Strand; hook: Vector3; post: Spot }[] = [];
  #shown: Mesh[] = [];

  constructor(scene: Scene, plan: BoatPlan, materials: VillageMaterials, firstLod: number) {
    this.#scene = scene;
    this.plan = plan;
    this.#materials = materials;
    this.#firstLod = firstLod;
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    if (sector !== '2_1') {
      return undefined;
    }
    const models = await Promise.all(
      [0, 1].map((level) => loadModel(`lodka_LOD${String(Math.max(level, this.#firstLod))}`)),
    );
    const node = new TransformNode(this.plan.id, this.#scene);
    node.rotation.y = (this.plan.yaw * Math.PI) / 180;
    this.#levels = models.map((model) =>
      model.parts.map((part) => {
        const mesh = buildPart(
          `${this.plan.id}/${part.name}`,
          part,
          this.#scene,
          this.#materials.solid,
        );
        mesh.parent = node;
        mesh.position.fromArray(part.pivot);
        return mesh;
      }),
    );
    this.#ropes = this.plan.cumy.map(([hook, post], index) => ({
      hook: Vector3.FromArray(hook),
      post,
      strand: new Strand(
        `${this.plan.id}/cuma ${String(index)}`,
        this.#scene,
        this.#materials.solid,
        ROPE,
        sagging([this.plan.x, 0, this.plan.z], post, 0.2, ROPE_SEGMENTS),
        true,
      ),
    }));
    this.#node = node;
    return {
      dispose: () => {
        node.dispose();
        for (const { strand } of this.#ropes) {
          strand.mesh.dispose();
        }
        this.#node = undefined;
        this.#shown = [];
        this.#ropes = [];
      },
    };
  };

  readonly casters = (): readonly AbstractMesh[] => this.#shown;

  update(climate: Climate, view: ViewArea): void {
    const { time, boat } = climate;
    const node = this.#node;
    if (node === undefined) {
      return;
    }
    const { x, y, z } = this.plan;
    const isVisible = isNearFrame(view, { x, y, z }, 5);
    node.setEnabled(isVisible);
    for (const { strand } of this.#ropes) {
      strand.mesh.setEnabled(isVisible);
    }
    const level = view.halfHeight * 2 > FAR_ZOOM ? 1 : 0;
    for (const [index, meshes] of this.#levels.entries()) {
      for (const mesh of meshes) {
        mesh.setEnabled(index === level);
      }
    }
    this.#shown = isVisible ? (this.#levels[level] ?? []) : [];
    if (!isVisible) {
      return;
    }
    // Trzy niezależne rytmy fal, więc ruch się nie powtarza.
    const sway = Math.sin(time * 0.53) * 0.09;
    node.position.set(
      x + Math.sin(time * 0.41 + 1) * 0.07,
      y + Math.sin(time * 1.07) * 0.028 + Math.sin(time * 1.73 + 2) * 0.014,
      z + sway * 0.8,
    );
    node.rotation.y = (this.plan.yaw * Math.PI) / 180 + Math.sin(time * 0.37) * 0.018;
    node.rotation.x = Math.sin(time * 0.93 + 0.6) * 0.014;
    node.rotation.z = Math.sin(time * 1.21) * 0.03;
    boat[0] = node.position.x;
    boat[1] = node.position.z;
    boat[2] = Math.cos(node.rotation.y);
    boat[3] = Math.sin(node.rotation.y);
    const matrix = node.computeWorldMatrix(true);
    for (const { strand, hook, post } of this.#ropes) {
      const at = Vector3.TransformCoordinates(hook, matrix);
      const slack = 0.24 - sway * 0.8 + Math.sin(time * 0.9) * 0.02;
      strand.move(sagging([at.x, at.y, at.z], post, slack, ROPE_SEGMENTS));
    }
  }
}
