import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Scene } from '@babylonjs/core/scene.js';

const PUFFS = 6;
const LIFE = 1.5;

/** Para znad kawy i jedzenia: kilka miękkich kłębów, które unoszą się i rzedną. */
export class Steam {
  readonly #puffs: { mesh: Mesh; age: number }[];
  #left = 0;
  readonly #at: Vector3;

  constructor(scene: Scene, at: Vector3) {
    this.#at = at.clone();
    const size = 32;
    const bytes = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const x = ((i % size) + 0.5) / size - 0.5;
      const y = (Math.floor(i / size) + 0.5) / size - 0.5;
      const soft = Math.max(0, 1 - Math.hypot(x, y) * 2) ** 2;
      bytes.set([255 * soft, 255 * soft, 255 * soft, 255], i * 4);
    }
    const material = new PBRMaterial('para', scene);
    material.unlit = true;
    material.albedoTexture = RawTexture.CreateRGBATexture(bytes, size, size, scene, false);
    material.albedoColor = new Color3(0.5, 0.5, 0.48);
    material.alpha = 0.99;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    const base = CreatePlane('para', { size: 1 }, scene);
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    base.material = material;
    base.billboardMode = Mesh.BILLBOARDMODE_ALL;
    base.isPickable = false;
    base.setEnabled(false);
    this.#puffs = Array.from({ length: PUFFS }, (_, index) => ({
      mesh: index === 0 ? base : base.clone(`para ${String(index)}`),
      age: (index / PUFFS) * LIFE,
    }));
  }

  /** Para leci przez podany czas z tego miejsca. */
  blow(at: Vector3, seconds: number): void {
    this.#at.copyFrom(at);
    this.#left = seconds;
  }

  update(dt: number, isSeen: boolean): void {
    this.#left -= dt;
    for (const puff of this.#puffs) {
      puff.age += dt;
      if (puff.age > LIFE && this.#left > 0) {
        puff.age %= LIFE;
      }
      const share = puff.age / LIFE;
      const isOn = isSeen && share < 1 && this.#left > -LIFE;
      puff.mesh.setEnabled(isOn);
      if (isOn) {
        const phase = PUFFS * share + this.#puffs.indexOf(puff) * 2.4;
        puff.mesh.position.set(this.#at.x + Math.sin(phase) * 0.03, this.#at.y + share * 0.42, this.#at.z + Math.cos(phase * 1.3) * 0.03);
        puff.mesh.scaling.setAll(0.07 + 0.16 * share);
        puff.mesh.visibility = Math.sin(Math.PI * share) * 0.5;
      }
    }
  }
}
