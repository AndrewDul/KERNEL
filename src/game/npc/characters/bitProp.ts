import type { Scene } from '@babylonjs/core/scene.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { parseModel, type ModelFile } from '../../files.js';
import { Model, type AtmosphereSource } from '../../models.js';

export const BIT_FILE: ModelFile = 'characters/Bit.glb';

/** Chip między palcami jest mniejszy od leżącego na ziemi, który powiększono dla czytelności. */
const SIZE = 0.42;

/** Chip z gry do dłoni handlarki. To sam wygląd: nie dodaje ani nie zabiera bitów. */
export async function createBit(
  bytes: ArrayBuffer,
  scene: Scene,
  atmosphere: AtmosphereSource,
): Promise<TransformNode> {
  const container = await parseModel(new Uint8Array(bytes), scene);
  const { node } = new Model('Bit w dłoni', container, scene, atmosphere, SIZE);
  return node;
}
