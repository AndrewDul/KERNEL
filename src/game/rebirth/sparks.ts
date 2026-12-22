import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { CHARACTER_GROUP } from '../character.js';

const COUNT = 16;
const LIFETIME = 0.55;
const GRAVITY = 5;
const SIZE = 0.05;

interface Spark {
  mesh: Mesh;
  velocity: Vector3;
}

/** Iskry w miejscu, w którym część wskakuje do stawu. */
export class Sparks {
  readonly #sparks: Spark[];
  readonly #material: PBRMaterial;
  #left = 0;

  constructor(scene: Scene) {
    this.#material = new PBRMaterial('Sparks', scene);
    this.#material.unlit = true;
    this.#material.albedoColor = new Color3(0.5, 2.2, 2.6);
    this.#sparks = Array.from({ length: COUNT }, (_, index) => {
      const mesh = CreateSphere(`spark ${String(index)}`, { diameter: SIZE, segments: 4 }, scene);
      // Babylon składa klasy materiałów z mixinów, więc reguła nie rozpoznaje dziedziczenia.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      mesh.material = this.#material;
      mesh.isPickable = false;
      mesh.renderingGroupId = CHARACTER_GROUP;
      mesh.setEnabled(false);
      return { mesh, velocity: new Vector3() };
    });
  }

  burst(points: readonly Vector3[]): void {
    this.#left = LIFETIME;
    for (const [index, { mesh, velocity }] of this.#sparks.entries()) {
      const from = points[index % points.length];
      if (from === undefined) {
        return;
      }
      const angle = index * 2.4;
      const speed = 0.7 + ((index * 7) % 5) * 0.22;
      velocity.set(Math.sin(angle) * speed, 1 + ((index * 3) % 4) * 0.3, Math.cos(angle) * speed);
      mesh.position.copyFrom(from);
      mesh.setEnabled(true);
    }
  }

  update(dt: number): void {
    if (this.#left <= 0) {
      return;
    }
    this.#left -= dt;
    for (const { mesh, velocity } of this.#sparks) {
      velocity.y -= GRAVITY * dt;
      mesh.position.addInPlace(velocity.scale(dt));
      mesh.scaling.setAll(Math.max(0.01, this.#left / LIFETIME));
      mesh.setEnabled(this.#left > 0);
    }
  }

  dispose(): void {
    for (const { mesh } of this.#sparks) {
      mesh.dispose();
    }
    this.#material.dispose();
  }
}
