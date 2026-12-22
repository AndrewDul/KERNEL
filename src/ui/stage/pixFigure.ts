import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Miejsce Pixa na ekranie. Ułamki szerokości (x) i wysokości (foot, size) ekranu. */
export interface PixSpot {
  x: number;
  foot: number;
  size: number;
  /** Obrót ciała w spoczynku w radianach. */
  turn: number;
  /** Połowa szerokości podłogi, po której Pix chodzi za wskaźnikiem. Zero: stoi w miejscu. */
  room: number;
}

export interface Gaze {
  /** Wskaźnik w ułamkach ekranu, liczony od lewego górnego rogu. */
  x: number;
  y: number;
  /** Wskaźnik ruszał się niedawno. */
  isRecent: boolean;
}

const EASE = 9;
const HEAD_YAW = 0.48;
const HEAD_PITCH = 0.21;
/** Ciało obraca się o tę część kąta głowy. */
const BODY_SHARE = 0.28;
const EYE_SHIFT = 0.02;
const BLINK = { every: 4.6, at: 3.4, half: 0.085, closed: 0.92 };
/**
 * Odległości w wysokościach ekranu, prędkość w wysokościach Pixa na sekundę. Przy tym obrocie
 * i tempie krok z klipu Walk pokrywa się z przesunięciem Pixa. `half` to połowa jego szerokości
 * razem z wystającym przewodem.
 */
const WALK = { half: 0.33, threshold: 0.04, speed: 0.38, near: 0.003, rate: 1.2, turn: 1.05 };

const clamp = (value: number, limit: number): number =>
  Math.max(-limit, Math.min(limit, value));

/**
 * Pix w menu i ekwipunku. To osobna kopia modelu z gry, więc jej ruchy nie dotykają bohatera
 * w świecie. Klipy Idle i Walk pochodzą z modelu, a spojrzenie i mruganie są nakładane na nie.
 */
export class PixFigure {
  readonly meshes: AbstractMesh[];
  readonly #body: TransformNode;
  readonly #head: TransformNode;
  readonly #eyes: TransformNode[];
  readonly #idle: AnimationGroup;
  readonly #walk: AnimationGroup;
  readonly #look = new Quaternion();
  #yaw = 0;
  #pitch = 0;
  #time = 0;
  #mix = 0;
  #step = 0;
  #target = 0;
  #facing = 0;
  #isStill = false;

  constructor(container: AssetContainer, scene: Scene) {
    container.addAllToScene();
    this.#body = new TransformNode('UI Pix', scene);
    for (const root of container.rootNodes) {
      root.parent = this.#body;
    }
    this.meshes = container.meshes.filter((mesh) => mesh.getTotalVertices() > 0);
    for (const mesh of this.meshes) {
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
    }
    for (const material of container.materials) {
      if (material instanceof PBRMaterial && /eyes|beacon|core|signal|plug/i.test(material.name)) {
        material.emissiveIntensity = 1.25;
      }
    }
    const find = <Found>(list: readonly (Found & { name: string })[], name: string): Found => {
      const found = list.find((item) => item.name === name);
      if (found === undefined) {
        throw new Error(`Model Pix.glb nie ma elementu ${name}.`);
      }
      return found;
    };
    this.#head = find(container.transformNodes, 'Head');
    this.#eyes = ['Eye_L', 'Eye_R'].map((name) => find(container.transformNodes, name));
    this.#idle = find(container.animationGroups, 'Idle');
    this.#walk = find(container.animationGroups, 'Walk');
    for (const group of container.animationGroups) {
      group.stop();
    }
    this.#idle.start(true);
    this.#walk.start(true);
    this.#blend();
    scene.onAfterAnimationsObservable.add(() => {
      this.#lookAround();
    });
  }

  /** Wraca na środek po zmianie widoku. */
  reset(): void {
    this.#step = 0;
    this.#target = 0;
    this.#mix = 0;
    this.#facing = 0;
  }

  hide(): void {
    this.#body.setEnabled(false);
  }

  /** Ustawia Pixa i zwraca jego położenie w poziomie jako ułamek szerokości ekranu. */
  update(spot: PixSpot, gaze: Gaze, aspect: number, elapsed: number, isStill: boolean): number {
    this.#body.setEnabled(true);
    this.#isStill = isStill;
    const ease = isStill ? 1 : 1 - Math.exp(-EASE * elapsed);
    if (!isStill) {
      this.#time += elapsed;
    }
    const isWatching = gaze.isRecent && !isStill;
    const yaw = isWatching ? clamp((gaze.x - spot.x) * 1.3, HEAD_YAW) : 0;
    const pitch = isWatching
      ? clamp((gaze.y - spot.foot + spot.size * 0.7) * 0.5, HEAD_PITCH)
      : 0;
    this.#yaw += (yaw - this.#yaw) * ease;
    this.#pitch += (pitch - this.#pitch) * ease;

    if (spot.room > 0 && isWatching) {
      const reach = Math.max(0, spot.room * aspect - WALK.half * spot.size);
      const wanted = clamp((gaze.x - spot.x) * aspect, reach);
      if (Math.abs(wanted - this.#target) > WALK.threshold) {
        this.#target = wanted;
      }
    } else {
      this.#target = 0;
    }
    const distance = this.#target - this.#step;
    const isWalking = Math.abs(distance) > WALK.near && !isStill;
    if (isStill) {
      this.#step = 0;
    } else {
      this.#step += clamp(distance, elapsed * WALK.speed * spot.size);
    }
    this.#mix += (Number(isWalking) - this.#mix) * ease;
    // W marszu Pix odwraca się w stronę, w którą idzie, więc stopy nie ślizgają się bokiem.
    const facing = isWalking ? Math.sign(distance) * WALK.turn : 0;
    this.#facing += (facing - this.#facing) * ease;
    this.#blend();

    this.#body.position.set((spot.x - 0.5) * aspect + this.#step, 0.5 - spot.foot, 0);
    this.#body.scaling.setAll(spot.size);
    const turn = spot.turn * (1 - this.#mix) + this.#facing;
    this.#body.rotation.y = turn + this.#yaw * BODY_SHARE;
    return spot.x + this.#step / aspect;
  }

  #blend(): void {
    this.#idle.setWeightForAllAnimatables(1 - this.#mix);
    this.#walk.setWeightForAllAnimatables(this.#mix);
    this.#idle.speedRatio = this.#isStill ? 0 : 1;
    this.#walk.speedRatio = this.#isStill ? 0 : WALK.rate;
  }

  /** Klipy zapisują w każdej klatce świeżą pozę, dlatego obroty się nie sumują. */
  #lookAround(): void {
    if (this.#isStill || !this.#body.isEnabled()) {
      return;
    }
    // Oś Z kości Head obraca głowę na boki, a oś X w górę i w dół.
    Quaternion.RotationYawPitchRollToRef(0, this.#pitch, this.#yaw, this.#look);
    this.#head.rotationQuaternion?.multiplyInPlace(this.#look);
    const away = Math.abs((this.#time % BLINK.every) - BLINK.at) / BLINK.half;
    const open = 1 - BLINK.closed * Math.max(0, 1 - away);
    for (const eye of this.#eyes) {
      eye.position.x -= this.#yaw * EYE_SHIFT;
      eye.scaling.y *= open;
    }
  }
}
