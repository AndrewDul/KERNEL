import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { ClipLibrary } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { nodesByName, requireNode } from '../models.js';
import { MEDUSA } from '../population.config.js';
import type { Random } from '../random.js';
import { isInFrame, type ViewArea } from '../view.js';
import type { MedusaPatrol } from './medusaPatrol.js';
import type { ScanEffects } from './scanEffects.js';
import { castToSurface, surfaceNormal, type SurfaceHeight } from './scanRay.js';

const CLIP_FADE = 0.5;
/** Zapas wokół kadru obejmuje ramiona, cień i promienie. */
const VIEW_MARGIN = 5;
/** Czas zapalania i gaszenia promieni w sekundach. */
const BEAM_FADE = 0.7;

/** Najmniejsza średnica kopuły w pikselach dla dwóch dokładniejszych wariantów modelu. */
const LOD_PIXELS = [200, 75] as const;
/** Powrót do prostszego wariantu wymaga wyraźnie mniejszego obrazu, więc nic nie miga. */
const LOD_HYSTERESIS = 0.85;

interface BeamShape {
  /** Promień u źródła i przyrost promienia na metr. */
  start: number;
  spread: number;
  /** Zasięg w metrach i siła światła. */
  reach: number;
  strength: number;
  /** Promień plamy na podłożu. */
  spot: number;
  tint: Color3;
}

const RED = new Color3(1, 0.05, 0.03);
const AMBER = new Color3(1, 0.5, 0.1);

const BEAMS: readonly (readonly [anchor: string, shape: BeamShape])[] = [
  [
    'SCAN_FRONT',
    { start: 0.05, spread: 0.11, reach: 9, strength: 0.75, spot: 0.75, tint: RED },
  ],
  [
    'SCAN_BOTTOM',
    { start: 0.13, spread: 0.3, reach: 6, strength: 0.42, spot: 1.5, tint: AMBER },
  ],
  ...[1, 2, 3, 4, 5, 6].map(
    (arm) =>
      [
        `SCAN_ARM_0${String(arm)}`,
        { start: 0.022, spread: 0.07, reach: 5, strength: 0.6, spot: 0.3, tint: AMBER },
      ] as const,
  ),
];

export const BEAMS_PER_UNIT = BEAMS.length;

const DOWN = new Vector3(0, -1, 0);
const RIGHT = new Vector3(1, 0, 0);
/** Robocze wektory. Promienie liczą się co klatkę, więc nie tworzą nowych obiektów. */
const origin = new Vector3();
const direction = new Vector3();
const hit = new Vector3();
const normal = new Vector3();
const pitch = new Quaternion();

/** Widoczna część jednej MEDUSY: animacja, wariant modelu i promienie skanera. */
export class MedusaUnit {
  readonly patrol: MedusaPatrol;
  readonly node: TransformNode;
  readonly #mixer: ClipMixer;
  readonly #levels: readonly (readonly AbstractMesh[])[];
  readonly #emitters: { node: TransformNode; shape: BeamShape; phase: number }[];
  readonly #eye: TransformNode;
  readonly #tempo: number;
  #level = -1;
  #scan = 0;

  /** `levels` to siatki wariantów modelu od najdokładniejszego. */
  constructor(
    patrol: MedusaPatrol,
    random: Random,
    node: TransformNode,
    levels: readonly (readonly AbstractMesh[])[],
    clips: ClipLibrary,
  ) {
    this.patrol = patrol;
    this.node = node;
    this.#levels = levels;
    const nodes = nodesByName([node]);
    this.#tempo = 0.88 + random() * 0.26;
    this.#mixer = new ClipMixer(clips, nodes);
    this.#mixer.play(patrol.activity, { fade: 0, phase: random(), speed: this.#tempo });
    this.#eye = requireNode(nodes, 'Eye');
    this.#emitters = BEAMS.map(([anchor, shape]) => ({
      node: requireNode(nodes, anchor),
      shape,
      phase: random(),
    }));
  }

  /** Siła skanowania od 0 do 1. */
  get scan(): number {
    return this.#scan;
  }

  /** Zwraca true, gdy jednostka jest w kadrze. */
  update(dt: number, view: ViewArea, domePixels: number): boolean {
    const { patrol, node } = this;
    patrol.update(dt);
    if (this.#mixer.current !== patrol.activity) {
      this.#mixer.play(patrol.activity, { fade: CLIP_FADE, speed: this.#tempo });
    }
    this.#mixer.advance(dt);
    const change = dt / BEAM_FADE;
    this.#scan =
      patrol.activity === 'SCAN'
        ? Math.min(1, this.#scan + change)
        : Math.max(0, this.#scan - change);

    node.position.set(patrol.x, patrol.y, patrol.z);
    node.rotation.y = patrol.yaw;
    const isVisible = isInFrame(view, patrol, VIEW_MARGIN);
    node.setEnabled(isVisible);
    if (isVisible) {
      this.#chooseLevel(domePixels);
      this.#mixer.apply();
      this.#aimEye();
    }
    return isVisible;
  }

  /** Rysuje promienie z bieżących położeń punktów modelu. */
  castBeams(effects: ScanEffects, heightAt: SurfaceHeight): void {
    for (const { node, shape, phase } of this.#emitters) {
      // Punkty emisji są dziećmi animowanych kości i świecą wzdłuż lokalnej osi −Y.
      const world = node.computeWorldMatrix(true);
      world.getTranslationToRef(origin);
      Vector3.TransformNormalToRef(DOWN, world, direction);
      direction.normalize();
      const isHit = castToSurface(origin, direction, shape.reach, heightAt, hit);
      const endRadius = shape.start + Vector3.Distance(origin, hit) * shape.spread;
      effects.beam(
        origin,
        shape.start,
        hit,
        endRadius,
        shape.tint,
        shape.strength * this.#scan,
      );
      if (isHit) {
        surfaceNormal(hit.x, hit.z, heightAt, normal);
        effects.spot(hit, shape.spot, normal, phase, shape.tint, this.#scan * 0.7);
      }
    }
  }

  #chooseLevel(domePixels: number): void {
    const last = this.#levels.length - 1;
    // Na telefonie brakuje najdokładniejszych wariantów, więc progi liczy się od końca.
    const skipped = LOD_PIXELS.length - last;
    let wanted = 0;
    while (wanted < last) {
      const limit = LOD_PIXELS[wanted + skipped] ?? 0;
      const isCurrent = this.#level >= 0 && this.#level <= wanted;
      if (domePixels >= (isCurrent ? limit * LOD_HYSTERESIS : limit)) {
        break;
      }
      wanted++;
    }
    if (wanted === this.#level) {
      return;
    }
    this.#level = wanted;
    for (const [index, meshes] of this.#levels.entries()) {
      for (const mesh of meshes) {
        mesh.setEnabled(index === wanted);
      }
    }
  }

  /** Podczas skanu oko pochyla się ku ziemi. Klip dodaje do tego ruch na boki. */
  #aimEye(): void {
    const { rotationQuaternion } = this.#eye;
    if (this.#scan > 0 && rotationQuaternion !== null) {
      const eased = this.#scan * this.#scan * (3 - 2 * this.#scan);
      const angle = (MEDUSA.eyePitch * eased * Math.PI) / 180;
      Quaternion.RotationAxisToRef(RIGHT, angle, pitch);
      pitch.multiplyToRef(rotationQuaternion, rotationQuaternion);
    }
  }
}
