import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { AtmosphereSource } from '../models.js';
import { mergePieces } from '../scrap/mergePieces.js';
import { SurfacePlugin } from '../surfaceMaterial.js';
import { atlasOf, createMaterial, visibleMeshes, type TheBinModels } from '../theBinModels.js';

/** Grubość chipu w metrach w skali 1. */
export const CHIP_THICKNESS = 0.036;

/** Położenie jednego chipu względem środka garści. */
export interface ChipPose {
  position: Vector3;
  rotation: Quaternion;
}

export interface ChipHeap {
  node: TransformNode;
  meshes: readonly Mesh[];
}

/** Skleja chipy z modelu Chip w garście. Każda garść to najwyżej dwa polecenia rysowania. */
export class ChipHeaps {
  readonly #models: TheBinModels;
  readonly #scene: Scene;
  readonly #core: PBRMaterial;

  constructor(models: TheBinModels, scene: Scene, atmosphere: AtmosphereSource) {
    this.#models = models;
    this.#scene = scene;
    const core = this.#sources.find(({ material }) => material?.name === 'Core')?.material;
    if (core === null || core === undefined) {
      throw new Error('Model Chip nie ma rdzenia.');
    }
    this.#core = createMaterial('Bit core', core, models.shells[atlasOf('Chip')]);
    // Rdzeń świeci równym kolorem, bez rysunku z atlasu.
    this.#core.emissiveTexture = null;
    new SurfacePlugin(this.#core, 'scrap', atmosphere);
  }

  get #sources(): ReturnType<typeof visibleMeshes> {
    const levels = this.#models.shapes.get('Chip') ?? [];
    // Chip jest mały na ekranie, więc wystarcza średni wariant.
    const container = levels[Math.min(1, levels.length - 1)];
    return container === undefined ? [] : visibleMeshes(container);
  }

  /** Wspólna jasność rdzeni od 0 do 1. */
  glow(level: number): void {
    this.#core.emissiveColor.set(0.08 * level, level, 0.42 * level);
  }

  create(name: string, poses: readonly ChipPose[]): ChipHeap {
    const node = new TransformNode(name, this.#scene);
    const meshes = this.#sources.map((mesh) => {
      const world = mesh.computeWorldMatrix(true);
      const pieces = poses.map(({ position, rotation }) => ({
        mesh,
        matrix: world.multiply(Matrix.Compose(Vector3.One(), rotation, position)),
      }));
      const material =
        mesh.material?.name === 'Core' ? this.#core : this.#models.shells[atlasOf('Chip')];
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      const merged = mergePieces(`${name} ${mesh.material?.name ?? ''}`, pieces, material, this.#scene);
      merged.parent = node;
      merged.alwaysSelectAsActiveMesh = true;
      return merged;
    });
    return { node, meshes };
  }
}
