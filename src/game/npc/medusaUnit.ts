import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { ClipLibrary } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { nodesByName, requireNode } from '../models.js';
import { GAME_SCALE } from '../gameScale.js';
import { MEDUSA } from '../population.config.js';
import type { Random } from '../random.js';
import { LodSwitch } from '../sharedBody.js';
import { isInFrame, type ViewArea } from '../view.js';
import { isInSight, MedusaBrain, type Sighting } from './medusaBrain.js';
import { MedusaHunter } from './medusaHunter.js';
import type { MedusaPatrol } from './medusaPatrol.js';
import { BORDER, type ScanEffects } from './scanEffects.js';
import { castToSurface, surfaceNormal, type SurfaceHeight } from './scanRay.js';

const CLIP_FADE = 0.5;
/** Zapas wokół kadru obejmuje ramiona, cień i promienie. */
const VIEW_MARGIN = 5 * GAME_SCALE.medusas;
/** Czas zapalania i gaszenia promieni w sekundach. */
const BEAM_FADE = 0.7;

/** Najmniejsza średnica kopuły w pikselach dla dwóch dokładniejszych wariantów modelu. */
const LOD_PIXELS = [200, 75] as const;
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

/** Do promieni skanera dochodzi laser, a do plam zasięg na podłożu. */
export const BEAMS_PER_UNIT = BEAMS.length + 1;
/** Promienie wychodzą z punktów modelu, więc ich grubość, zasięg i plamy rosną razem z nim. */
const BEAM_SCALE = GAME_SCALE.medusas;

/** Laser: grubość celownika i strzału w metrach oraz czas widocznego strzału. */
const LASER = { aim: 0.06, shot: 0.24, time: 0.45 } as const;
/** Tyle metrów przed Pixem kończy się sprawdzanie osłon, bo sam stoi już przy podłodze. */
const COVER_MARGIN = 0.7;
/** Skan musi się rozświetlić, zanim zacznie wykrywać. */
const DETECTING = 0.6;

const DOWN = new Vector3(0, -1, 0);
const RIGHT = new Vector3(1, 0, 0);
const TOWARDS_CAMERA = new Vector3(1, 1, 1).normalize();
/** Robocze wektory. Promienie liczą się co klatkę, więc nie tworzą nowych obiektów. */
const origin = new Vector3();
const direction = new Vector3();
const hit = new Vector3();
const normal = new Vector3();
const pitch = new Quaternion();

/** Widoczna część jednej MEDUSY: animacja, wariant modelu i promienie skanera. */
export class MedusaUnit {
  readonly patrol: MedusaPatrol;
  readonly brain: MedusaBrain;
  readonly node: TransformNode;
  readonly #mixer: ClipMixer;
  readonly #lod: LodSwitch;
  readonly #emitters: { node: TransformNode; shape: BeamShape; phase: number }[];
  readonly #eye: TransformNode;
  readonly #tempo: number;
  readonly #hunter = new MedusaHunter(MEDUSA.laser);
  readonly #muzzle: TransformNode;
  /** Punkt, w który celuje albo przed chwilą trafił laser. */
  readonly #aim = new Vector3();
  #flash = 0;
  #range: number = MEDUSA.laser.detectRange;
  #scan = 0;
  #shock = 0;

  /** `levels` to siatki wariantów modelu od najdokładniejszego. */
  constructor(
    patrol: MedusaPatrol,
    random: Random,
    node: TransformNode,
    levels: readonly (readonly AbstractMesh[])[],
    clips: ClipLibrary,
  ) {
    this.patrol = patrol;
    this.brain = new MedusaBrain(random);
    this.node = node;
    this.#lod = new LodSwitch(levels, LOD_PIXELS);
    const nodes = nodesByName([node]);
    this.#tempo = 0.88 + random() * 0.26;
    this.#mixer = new ClipMixer(clips, nodes);
    this.#mixer.play(patrol.activity, { fade: 0, phase: random(), speed: this.#tempo });
    this.#eye = requireNode(nodes, 'Eye');
    this.#muzzle = requireNode(nodes, 'SCAN_FRONT');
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

  /**
   * Szuka Pixa i celuje do niego. `prey` to jego tułów albo undefined, gdy nie można go
   * teraz atakować. Zwraca true w chwili trafienia.
   */
  hunt(
    dt: number,
    prey: Vector3 | undefined,
    heightAt: SurfaceHeight,
    velocity: { x: number; z: number } = { x: 0, z: 0 },
    decoy?: { at: Vector3; hit: () => void },
  ): boolean {
    const { patrol, brain } = this;
    this.#flash = Math.max(0, this.#flash - dt / LASER.time);
    let distance: number | undefined;
    let seen: Sighting | undefined;
    const isScanning = this.#scan >= DETECTING;
    if (prey !== undefined && !brain.isStunned) {
      const flat = Math.hypot(prey.x - patrol.x, prey.z - patrol.z);
      const isNear = flat <= MEDUSA.laser.escapeRange;
      const isLooking = isInSight(patrol, prey, brain.mode, isScanning, MEDUSA.laser.detectRange);
      const isVisible = (isNear || isLooking) && this.#sees(prey, heightAt);
      distance = !isNear || isVisible ? flat : undefined;
      if (isVisible && isLooking) {
        seen = { x: prey.x, z: prey.z, vx: velocity.x, vz: velocity.z, distance: flat };
      }
    }
    patrol.order = brain.update(dt, {
      x: patrol.x,
      z: patrol.z,
      seen,
      hasArrived: patrol.hasArrived && patrol.isAway,
    });
    if (brain.mode === 'lured' && decoy !== undefined) {
      this.#attack(dt, decoy);
      return false;
    }
    if (!patrol.isAway) {
      brain.settle();
    }
    patrol.isStunned = brain.isStunned;
    if (brain.isStunned) {
      this.#hunter.reset();
      patrol.prey = undefined;
      return false;
    }
    // W pościgu laser namierza też bez skanu, ale nadal tylko w swoim zasięgu.
    const isShot = this.#hunter.update(
      dt,
      distance,
      isScanning || brain.isHunting,
      brain.isHunting ? MEDUSA.laser.escapeRange - 0.6 : MEDUSA.laser.detectRange,
    );
    const { isLocked } = this.#hunter;
    patrol.prey = isLocked ? prey : undefined;
    if (prey !== undefined && isLocked) {
      this.#aim.copyFrom(prey);
    }
    if (isShot) {
      this.#flash = 1;
    }
    const range = isLocked ? MEDUSA.laser.escapeRange : MEDUSA.laser.detectRange;
    this.#range += (range - this.#range) * (1 - Math.exp(-8 * dt));
    return isShot;
  }

  /** Strzela do grającego radia, gdy ma je w zasięgu. */
  #attack(dt: number, { at, hit: strike }: { at: Vector3; hit: () => void }): void {
    const { patrol } = this;
    const flat = Math.hypot(at.x - patrol.x, at.z - patrol.z);
    const isShot = this.#hunter.update(dt, flat, true, MEDUSA.laser.detectRange);
    const { isLocked } = this.#hunter;
    patrol.prey = isLocked ? at : undefined;
    if (isLocked) {
      this.#aim.copyFrom(at);
    }
    this.#range += (MEDUSA.laser.detectRange - this.#range) * (1 - Math.exp(-8 * dt));
    if (isShot) {
      this.#flash = 1;
      strike();
    }
  }

  /** Czy sterta, ściana albo dach nie zasłania Pixa. */
  #sees(prey: Vector3, heightAt: SurfaceHeight): boolean {
    origin.set(this.patrol.x, this.patrol.y, this.patrol.z);
    prey.subtractToRef(origin, direction);
    const reach = direction.length() - COVER_MARGIN;
    direction.normalize();
    return !castToSurface(origin, direction, reach, heightAt, hit);
  }

  /** Zwraca true, gdy jednostka jest w kadrze. */
  update(dt: number, view: ViewArea, domePixels: number): boolean {
    const { patrol, node } = this;
    patrol.update(dt);
    if (this.#mixer.current !== patrol.activity) {
      this.#mixer.play(patrol.activity, { fade: CLIP_FADE, speed: this.#tempo });
    }
    // Ogłuszona jednostka zastyga w pół ruchu i tylko lekko się kiwa.
    this.#mixer.advance(dt * (1 - patrol.limp));
    const change = dt / BEAM_FADE;
    this.#scan =
      patrol.activity === 'SCAN'
        ? Math.min(1, this.#scan + change)
        : Math.max(0, this.#scan - change);

    node.position.set(patrol.x, patrol.y, patrol.z);
    node.rotation.y = patrol.yaw;
    this.#shock += dt;
    node.rotation.x = patrol.limp * (0.42 + 0.05 * Math.sin(this.#shock * 1.7));
    node.rotation.z = patrol.limp * (0.16 + 0.04 * Math.sin(this.#shock * 2.3));
    const isVisible = isInFrame(view, patrol, VIEW_MARGIN);
    node.setEnabled(isVisible);
    if (isVisible) {
      this.#lod.update(domePixels);
      this.#mixer.apply();
      this.#aimEye();
    }
    return isVisible;
  }

  /** Rysuje promienie z bieżących położeń punktów modelu. */
  castBeams(effects: ScanEffects, heightAt: SurfaceHeight): void {
    for (const { node, shape, phase } of this.#emitters) {
      // Po namierzeniu Pixa czerwony promień oka zastępuje celownik lasera.
      if (node === this.#muzzle && this.#hunter.isLocked) {
        continue;
      }
      // Punkty emisji są dziećmi animowanych kości i świecą wzdłuż lokalnej osi −Y.
      const world = node.computeWorldMatrix(true);
      world.getTranslationToRef(origin);
      Vector3.TransformNormalToRef(DOWN, world, direction);
      direction.normalize();
      const isHit = castToSurface(origin, direction, shape.reach * BEAM_SCALE, heightAt, hit);
      const start = shape.start * BEAM_SCALE;
      const endRadius = start + Vector3.Distance(origin, hit) * shape.spread;
      effects.beam(origin, start, hit, endRadius, shape.tint, shape.strength * this.#scan);
      if (isHit) {
        surfaceNormal(hit.x, hit.z, heightAt, normal);
        effects.spot(hit, shape.spot * BEAM_SCALE, normal, phase, shape.tint, this.#scan * 0.7);
      }
    }
  }

  /** Rysuje na podłożu zasięg, z którego Pix ma uciec, a nad nim celownik i strzał. */
  castLaser(effects: ScanEffects, heightAt: SurfaceHeight, floorAt: SurfaceHeight): void {
    const { patrol } = this;
    const { charge, isLocked } = this.#hunter;
    hit.set(patrol.x, floorAt(patrol.x, patrol.z), patrol.z);
    surfaceNormal(hit.x, hit.z, heightAt, normal);
    effects.spot(hit, this.#range, normal, BORDER, RED, this.#scan * (isLocked ? 1.2 : 0.55));
    if (!isLocked && this.#flash === 0) {
      return;
    }
    this.#muzzle.computeWorldMatrix(true).getTranslationToRef(origin);
    const width = LASER.aim + (LASER.shot - LASER.aim) * this.#flash;
    const strength = Math.max(0.5 + charge, 5 * this.#flash);
    effects.beam(origin, width, this.#aim, width, RED, strength);
    if (this.#flash > 0) {
      effects.spot(this.#aim, 0.9, TOWARDS_CAMERA, 0, RED, 3 * this.#flash);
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
