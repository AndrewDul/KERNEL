import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { cue } from '../audioEvents.js';
import type { Vec2 } from '../movement.js';
import type { MedusaSwarm } from '../npc/medusaSwarm.js';
import type { LooseItem } from '../salvage/library.js';

/** Hałas, który słyszą Medusy. Promienie w metrach, czasy w sekundach. Wartości robocze. */
export const NOISE = {
  run: { radius: 5.5, every: 1.3 },
  dash: { radius: 8, every: 1 },
  heavyDrop: 9,
  dig: 6,
  lure: { radius: 26, every: 3.5, time: 15, rest: 20 },
} as const;

const RINGS = 3;
const RING_TIME = 1.8;

/** Skąd Medusy wiedzą o Pixie poza wzrokiem: kroki, upadki i urządzenie włączone jako przynęta. */
export class Danger {
  readonly #swarm: MedusaSwarm;
  readonly #isSafe: (at: Vec2) => boolean;
  readonly #rings: Mesh[] = [];
  readonly #paint: StandardMaterial;
  #stepIn = 0;
  #time = 0;
  #lure: { uid: string; loose: LooseItem; at: Vector3; left: number; beat: number } | undefined;
  #restUntil = 0;

  constructor(scene: Scene, swarm: MedusaSwarm, isSafe: (at: Vec2) => boolean) {
    this.#swarm = swarm;
    this.#isSafe = isSafe;
    const paint = new StandardMaterial('lure ring', scene);
    paint.disableLighting = true;
    paint.emissiveColor = new Color3(1, 0.62, 0.15);
    paint.alpha = 0.5;
    paint.alphaMode = Constants.ALPHA_ADD;
    this.#paint = paint;
    for (let i = 0; i < RINGS; i++) {
      const ring = CreateTorus(`lure ring ${String(i)}`, { diameter: 1, thickness: 0.035, tessellation: 48 }, scene);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      ring.material = paint;
      ring.isPickable = false;
      ring.setEnabled(false);
      this.#rings.push(ring);
    }
    swarm.onEvent = (event, { patrol }) => {
      if (event !== 'recovered') {
        cue(`medusa.${event}`, { x: patrol.x, y: patrol.y, z: patrol.z });
      }
    };
  }

  /** W domu Patcha i w innych wnętrzach nikt Pixa nie usłyszy. */
  noise(at: Vec2, radius: number, most = 1): number {
    return this.#isSafe(at) ? 0 : this.#swarm.noise(at, radius, most);
  }

  /** Czy urządzenie może teraz posłużyć za przynętę. */
  canLure(uid: string): boolean {
    return this.#lure?.uid !== uid && this.#time >= this.#restUntil;
  }

  startLure(uid: string, loose: LooseItem): void {
    const { time, rest } = NOISE.lure;
    this.#lure = { uid, loose, at: loose.node.position.clone(), left: time, beat: 0 };
    this.#restUntil = this.#time + time + rest;
    cue('device.start', loose.node.position);
  }

  update(dt: number, pix: Vec2, pace: 'quiet' | 'run' | 'dash'): void {
    this.#time += dt;
    this.#stepIn -= dt;
    if (pace !== 'quiet' && this.#stepIn <= 0) {
      const { radius, every } = NOISE[pace];
      this.#stepIn = every;
      this.noise(pix, radius);
    }
    this.#updateLure(dt);
  }

  #updateLure(dt: number): void {
    const lure = this.#lure;
    for (const [index, ring] of this.#rings.entries()) {
      ring.setEnabled(lure !== undefined);
      if (lure !== undefined) {
        const share = (this.#time / RING_TIME + index / RINGS) % 1;
        ring.position.copyFrom(lure.at).addInPlaceFromFloats(0, lure.loose.half.y, 0);
        ring.scaling.setAll(0.5 + 3.4 * share);
        ring.visibility = (1 - share) * Math.min(1, lure.left);
      }
    }
    if (lure === undefined) {
      return;
    }
    lure.left -= dt;
    lure.beat -= dt;
    const { node } = lure.loose;
    // Rzecz mogła w tym czasie trafić do rąk Pixa. Wtedy przestaje hałasować.
    if (lure.left <= 0 || node.isDisposed() || Vector3.Distance(node.position, lure.at) > 0.2) {
      if (!node.isDisposed() && lure.left <= 0) {
        node.position.copyFrom(lure.at);
      }
      this.#lure = undefined;
      for (const ring of this.#rings) {
        ring.setEnabled(false);
      }
      return;
    }
    node.position.x = lure.at.x + 0.006 * Math.sin(this.#time * 61);
    if (lure.beat <= 0) {
      lure.beat = NOISE.lure.every;
      this.noise(lure.at, NOISE.lure.radius, 2);
    }
  }

  dispose(): void {
    for (const ring of this.#rings) {
      ring.dispose();
    }
    this.#paint.dispose();
  }
}
