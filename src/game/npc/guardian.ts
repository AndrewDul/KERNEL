import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { GAME_SCALE } from '../gameScale.js';
import { Model, requireNode, type AtmosphereSource } from '../models.js';

/** Świecące materiały strażnika. W stanie wyłączonym wszystkie są czarne. */
const LIGHTS = new Set(['Eyes', 'Indicator', 'Chamber']);
/** Czas zapalania i gaszenia świateł w sekundach. */
const LIGHT_TIME = 1.4;

/** VAULT-07 porzucony na wzniesieniu. Siedzi wyłączony, a po podłączeniu Pixa budzi się na chwilę. */
export class Guardian {
  readonly meshes: AbstractMesh[];
  readonly model: Model;
  readonly #mixer: ClipMixer;
  /** Barwy świateł sprzed wyłączenia. */
  readonly #lights = new Map<PBRMaterial, Color3>();
  #isAwake = false;
  #power = 0;
  /** Po przejściu do końcowej pozy strażnik nie wymaga obliczeń. */
  #settling = 0;

  constructor(container: AssetContainer, scene: Scene, atmosphere: AtmosphereSource) {
    const clips = takeClips(container);
    this.model = new Model('Vault07', container, scene, atmosphere, GAME_SCALE.guardian);
    this.meshes = this.model.meshes;
    for (const material of container.materials) {
      if (material instanceof PBRMaterial && LIGHTS.has(material.name)) {
        this.#lights.set(material, material.emissiveColor.clone());
        material.emissiveColor = Color3.Black();
      }
    }
    this.#mixer = new ClipMixer(clips, this.model.nodes);
    this.#mixer.play('SEATED_OFF', { fade: 0 });
    this.#mixer.apply();
  }

  place(x: number, y: number, z: number, yaw: number): void {
    this.model.node.position.set(x, y, z);
    this.model.node.rotation.y = yaw;
  }

  /** Miejsce na przodzie, w które Pix wpina swój przewód. */
  get socket(): Vector3 {
    const node = requireNode(this.model.nodes, 'Body');
    node.computeWorldMatrix(true);
    return node.getAbsolutePosition();
  }

  get isAwake(): boolean {
    return this.#isAwake;
  }

  wake(): void {
    this.#isAwake = true;
    this.#mixer.play('POWER_ON', { loop: false, fade: 0.3 });
  }

  /** Gest wskazania podczas podawania cyfry kodu. */
  giveCode(): void {
    if (this.#isAwake) {
      this.#mixer.play('GIVE_CODE', { loop: false, fade: 0.25 });
    }
  }

  sleep(): void {
    this.#isAwake = false;
    this.#settling = 2;
    this.#mixer.play('SEATED_OFF', { fade: 1.2 });
  }

  update(dt: number): void {
    if (!this.#isAwake && this.#settling <= 0) {
      return;
    }
    this.#settling -= dt;
    const step = dt / LIGHT_TIME;
    this.#power = Math.max(0, Math.min(1, this.#power + (this.#isAwake ? step : -step)));
    for (const [material, color] of this.#lights) {
      // Przy włączaniu światło kilka razy przygasa, jak stara świetlówka.
      const flicker = this.#power < 1 && Math.sin(this.#power * 38) < -0.3 ? 0.35 : 1;
      material.emissiveColor = color.scale(this.#power * flicker);
    }
    if (this.#isAwake && this.#mixer.isFinished) {
      this.#mixer.play('SEATED_IDLE', { fade: 0.3 });
    }
    this.#mixer.advance(dt);
    this.#mixer.apply();
  }
}
