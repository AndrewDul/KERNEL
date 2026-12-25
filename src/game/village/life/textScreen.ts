import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

const DENSITY = 1250;

/** Mały ekran z aktualnym tekstem, na przykład w laptopie. Istnieje tylko podczas używania. */
export class TextScreen {
  readonly mesh: Mesh;
  readonly #texture: DynamicTexture;
  readonly #size: { width: number; height: number };

  constructor(scene: Scene, width: number, height: number) {
    this.#size = { width: Math.round(width * DENSITY), height: Math.round(height * DENSITY) };
    this.#texture = new DynamicTexture('ekran', this.#size, scene, true);
    const material = new PBRMaterial('ekran', scene);
    material.unlit = true;
    material.albedoTexture = this.#texture;
    material.backFaceCulling = false;
    this.mesh = CreatePlane('ekran', { width, height }, scene);
    // Płaszczyzna silnika patrzy w stronę −Z, a ekran laptopa w stronę +Z.
    this.mesh.rotation.y = Math.PI;
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.draw([], false);
  }

  draw(lines: readonly string[], hasCursor: boolean): void {
    const { width, height } = this.#size;
    const context = this.#texture.getContext() as CanvasRenderingContext2D;
    context.fillStyle = '#04171c';
    context.fillRect(0, 0, width, height);
    context.textBaseline = 'top';
    const row = height / 6;
    lines.forEach((line, index) => {
      context.fillStyle = index === 0 ? '#ffc061' : '#7ff0ff';
      context.font = `600 ${String(Math.round(row * 0.62))}px "Space Grotesk", sans-serif`;
      context.fillText(line, width * 0.05, height * 0.08 + row * index * 1.2, width * 0.9);
    });
    if (hasCursor) {
      const last = Math.max(0, lines.filter((line) => line !== '').length - 1);
      context.fillStyle = '#7ff0ff';
      context.fillRect(width * 0.05 + context.measureText(lines[last] ?? '').width + 6, height * 0.08 + row * last * 1.2, row * 0.32, row * 0.7);
    }
    this.#texture.update();
  }

  dispose(): void {
    this.mesh.dispose(false, true);
    this.#texture.dispose();
  }
}
