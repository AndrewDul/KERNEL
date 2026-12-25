import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CameraRig, Orbit } from '../../cameraRig.js';

/** Punkt poziomej płaszczyzny o wysokości `height` widoczny w miejscu ekranu od −1 do 1. */
export function onPlane(rig: CameraRig, { yaw, pitch }: Pick<Orbit, 'yaw' | 'pitch'>, x: number, y: number, height: number): Vector3 {
  const { halfWidth, halfHeight } = rig.view;
  const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new Vector3(-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch));
  const at = rig.focus.add(right.scale(x * halfWidth)).addInPlace(up.scale(y * halfHeight));
  const look = new Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  return at.addInPlace(look.scale((height - at.y) / look.y));
}

/** Świetlna listwa: linia celowania, podświetlone pole albo żyłka. Dodaje światło i nie rzuca cienia. */
export class Glow {
  readonly mesh: Mesh;

  constructor(scene: Scene, colour: readonly [number, number, number], alpha = 0.85) {
    const material = new PBRMaterial('światło', scene);
    material.unlit = true;
    material.albedoColor = new Color3(...colour);
    material.alpha = alpha;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    this.mesh = CreateBox('światło', { size: 1 }, scene);
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.setEnabled(false);
  }

  line(from: Vector3, to: Vector3, width: number, height = 0.003): void {
    const span = to.subtract(from);
    const length = span.length();
    this.mesh.setEnabled(length > 1e-4);
    this.mesh.position.copyFrom(from).addInPlace(to).scaleInPlace(0.5);
    this.mesh.scaling.set(width, height, length);
    this.mesh.rotation.set(-Math.asin(Math.max(-1, Math.min(1, span.y / Math.max(1e-6, length)))), Math.atan2(span.x, span.z), 0);
  }

  square(at: Vector3, size: number, yaw: number): void {
    this.mesh.setEnabled(true);
    this.mesh.position.copyFrom(at);
    this.mesh.scaling.set(size, 0.003, size);
    this.mesh.rotation.set(0, yaw, 0);
  }

  hide(): void {
    this.mesh.setEnabled(false);
  }

  dispose(): void {
    this.mesh.dispose(false, true);
  }
}
