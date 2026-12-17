import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips, type ClipLibrary } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { Model, type AtmosphereSource } from '../models.js';

/** Świecące materiały strażnika. W stanie wyłączonym wszystkie są czarne. */
const LIGHTS = new Set(['Eyes', 'Indicator', 'Chamber']);

/** VAULT-07 porzucony na wzniesieniu: siedzi nieruchomo, bez świateł, z zamkniętym sejfem. */
export class Guardian {
  readonly meshes: AbstractMesh[];
  readonly model: Model;
  /** Pełny zestaw ruchów z paczki, zachowany do późniejszego uruchomienia strażnika. */
  readonly clips: ClipLibrary;
  /** Barwy świateł sprzed wyłączenia, potrzebne do późniejszego włączenia. */
  readonly lights = new Map<PBRMaterial, Color3>();

  constructor(container: AssetContainer, scene: Scene, atmosphere: AtmosphereSource) {
    this.clips = takeClips(container);
    this.model = new Model('Vault07', container, scene, atmosphere);
    this.meshes = this.model.meshes;
    for (const material of container.materials) {
      if (material instanceof PBRMaterial && LIGHTS.has(material.name)) {
        this.lights.set(material, material.emissiveColor.clone());
        material.emissiveColor = Color3.Black();
      }
    }
    // Poza SEATED_OFF jest stała, więc wystarczy ustawić ją raz.
    const mixer = new ClipMixer(this.clips, this.model.nodes);
    mixer.play('SEATED_OFF', { fade: 0 });
    mixer.apply();
  }

  place(x: number, y: number, z: number, yaw: number): void {
    this.model.node.position.set(x, y, z);
    this.model.node.rotation.y = yaw;
  }
}
