import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
import { WATER_LEVEL, type Climate } from '../climate.js';
import { HULL_GLSL } from '../waterMaterial.js';

const COUNT = 26;

/** Kręgi nie wchodzą na pokład łódki, tak samo jak woda. */
class DryDeck extends MaterialPluginBase {
  readonly #climate: Climate;

  constructor(material: PBRMaterial, climate: Climate) {
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    super(material, 'KernelDryDeck', 210, {}, false, false, true);
    this.#climate = climate;
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }

  override getClassName(): string {
    return 'DryDeck';
  }

  override isCompatible(): boolean {
    return true;
  }

  override getUniforms(): { externalUniforms: string[] } {
    return { externalUniforms: ['wDeck'] };
  }

  override bindForSubMesh(_buffer: unknown, _scene: unknown, _engine: unknown, { effect }: SubMesh): void {
    effect?.setFloat4('wDeck', ...this.#climate.boat);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType === 'vertex' ? null : {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform vec4 wDeck;${HULL_GLSL}`,
      CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (isInHull(vPositionW.xz, wDeck, 1.0)) { discard; }',
    };
  }
}

/** Rozchodzące się kręgi na wodzie: smuga łodzi, spławik, kaczki i żaby. Wspólna pula bez nowych siatek. */
export class Ripples {
  readonly #rings: { mesh: Mesh; age: number; life: number; size: number; power: number }[];
  #next = 0;

  constructor(scene: Scene, climate: Climate) {
    const size = 64;
    const bytes = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const x = ((i % size) + 0.5) / size - 0.5;
      const y = (Math.floor(i / size) + 0.5) / size - 0.5;
      const r = Math.hypot(x, y) * 2;
      const ring = Math.max(0, 1 - Math.abs(r - 0.82) / 0.13) ** 2 + 0.4 * Math.max(0, 1 - Math.abs(r - 0.55) / 0.12) ** 2;
      bytes.set([255 * Math.min(1, ring), 255 * Math.min(1, ring), 255 * Math.min(1, ring), 255], i * 4);
    }
    const material = new PBRMaterial('kręgi', scene);
    material.unlit = true;
    material.albedoTexture = RawTexture.CreateRGBATexture(bytes, size, size, scene, true);
    material.albedoColor = new Color3(0.32, 0.42, 0.45);
    material.alpha = 0.99;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    new DryDeck(material, climate);
    const base = CreateGround('krąg', { width: 1, height: 1 }, scene);
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    base.material = material;
    base.isPickable = false;
    base.setEnabled(false);
    this.#rings = Array.from({ length: COUNT }, (_, k) => ({ mesh: k === 0 ? base : base.clone(`krąg ${String(k)}`), age: 1, life: 1, size: 1, power: 0 }));
  }

  add(x: number, z: number, size: number, life = 1.6, power = 0.8): void {
    const ring = this.#rings[this.#next];
    this.#next = (this.#next + 1) % COUNT;
    if (ring !== undefined) {
      Object.assign(ring, { age: 0, life, size, power });
      ring.mesh.position.set(x, WATER_LEVEL + 0.03, z);
      ring.mesh.setEnabled(true);
    }
  }

  update(dt: number): void {
    for (const ring of this.#rings) {
      if (ring.age >= ring.life) {
        continue;
      }
      ring.age += dt;
      const share = Math.min(1, ring.age / ring.life);
      ring.mesh.setEnabled(share < 1);
      ring.mesh.scaling.setAll(ring.size * (0.2 + 0.8 * Math.sqrt(share)));
      ring.mesh.visibility = ring.power * (1 - share) ** 1.5;
    }
  }
}
