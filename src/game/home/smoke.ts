import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

const PUFFS = 9;
const LIFE = 1.5;
const RISE = 0.24;
const SIZE = 32;

interface Puff {
  mesh: Mesh;
  age: number;
  from: Vector3;
  drift: number;
}

/** Cienka smużka dymu znad grotu lutownicy. Bez lutowania nic nie rysuje. */
export class SolderSmoke {
  /** Miejsce, z którego leci dym. Undefined nie tworzy nowych kłębków. */
  source: Vector3 | undefined;
  readonly #puffs: Puff[];
  #next = 0;
  #untilPuff = 0;

  constructor(scene: Scene) {
    const texture = softCircle(scene);
    const parent = new TransformNode('Solder smoke', scene);
    this.#puffs = Array.from({ length: PUFFS }, (_, index) => {
      const mesh = CreatePlane(`Smoke ${String(index)}`, { size: 1 }, scene);
      const material = new StandardMaterial(`Smoke ${String(index)}`, scene);
      material.emissiveColor = new Color3(0.5, 0.5, 0.56);
      material.disableLighting = true;
      material.opacityTexture = texture;
      material.disableDepthWrite = true;
      // Reguła nie rozpoznaje StandardMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      mesh.material = material;
      mesh.billboardMode = TransformNode.BILLBOARDMODE_ALL;
      mesh.isPickable = false;
      mesh.parent = parent;
      mesh.setEnabled(false);
      return { mesh, age: LIFE, from: new Vector3(), drift: 0 };
    });
  }

  update(dt: number): void {
    this.#untilPuff -= dt;
    if (this.source !== undefined && this.#untilPuff <= 0) {
      this.#untilPuff = LIFE / PUFFS;
      const puff = this.#puffs[this.#next];
      this.#next = (this.#next + 1) % PUFFS;
      if (puff !== undefined) {
        puff.age = 0;
        puff.from.copyFrom(this.source);
        puff.drift = Math.sin(this.#next * 2.4) * 0.035;
      }
    }
    for (const { mesh, age, from, drift } of this.#puffs) {
      const isShown = age < LIFE;
      mesh.setEnabled(isShown);
      if (isShown) {
        const share = age / LIFE;
        mesh.position.set(
          from.x + drift * share,
          from.y + RISE * share + 0.01,
          from.z - drift * share,
        );
        mesh.scaling.setAll(0.025 + 0.11 * share);
        mesh.visibility = 0.34 * Math.sin(Math.PI * Math.min(1, share * 1.1 + 0.06));
      }
    }
    for (const puff of this.#puffs) {
      puff.age += dt;
    }
  }
}

function softCircle(scene: Scene): RawTexture {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const distance = Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) / (SIZE / 2);
      const level = Math.max(0, 1 - distance) ** 1.6;
      pixels.set([255, 255, 255, Math.round(level * 255)], (y * SIZE + x) * 4);
    }
  }
  const texture = new RawTexture(
    pixels,
    SIZE,
    SIZE,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
  );
  texture.hasAlpha = true;
  return texture;
}
