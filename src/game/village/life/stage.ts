import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Observer } from '@babylonjs/core/Misc/observable.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { createBodyPose, type BodyPose } from '../../animation/bodyPose.js';
import { Director } from '../../animation/director.js';
import type { Puppet, Script } from '../../animation/script.js';
import type { CameraRig, Orbit, Shot } from '../../cameraRig.js';
import type { Character } from '../../character.js';
import { PIX_BODY, type Actor } from '../../home/gestures.js';
import type { Obstacle, Vec2, Walker } from '../../movement.js';
import type { Navigator } from '../../navigator.js';
import type { Props } from './props.js';

/**
 * Scenki Pixa we wsi: siedzenie, picie, gry, łowienie. Jedna naraz. Gdy trwa, gracz nie steruje
 * krokami, a kamera słucha ujęcia. Po zakończeniu wszystko wraca do zwykłej gry.
 */
export class VillageStage {
  readonly puppet: Puppet;
  readonly actor: Actor;
  readonly director: Director;
  readonly rig: CameraRig;
  readonly pix: Character;
  readonly props: Props;
  /** Wysokość podłoża pod każdą stopą podczas wspinania. Zwykle liczy ją mapa. */
  footing: ((x: number, z: number) => number) | undefined;
  readonly #navigator: Navigator;
  /** Nazwa zajęcia, na przykład `siedzi`. Undefined oznacza zwykłą grę. */
  #activity: string | undefined;
  #height: number | undefined;
  #tick: ((dt: number) => void) | undefined;
  /** Pix siedzi albo stoi w miejscu i inni mają go omijać dalej niż zwykle. */
  readonly #frames = new Set<Observer<Scene>>();

  constructor(walker: Walker, pix: Character, rig: CameraRig, props: Props, navigator: Navigator) {
    this.pix = pix;
    this.rig = rig;
    this.props = props;
    this.#navigator = navigator;
    this.puppet = { walker, lift: 0, pose: pix.pose };
    this.actor = { who: 'pix', puppet: this.puppet, body: { ...PIX_BODY } };
    this.director = new Director(this.puppet);
  }

  get activity(): string | undefined {
    return this.#activity;
  }

  /** Pix robi coś, czego nie przerywa ruch gracza. */
  get isBusy(): boolean {
    return this.#activity !== undefined || this.director.isActive;
  }

  /** Zaczyna zajęcie. Zwraca false, gdy trwa inne. */
  begin(name: string, tick?: (dt: number) => void): boolean {
    if (this.isBusy) {
      return false;
    }
    this.#activity = name;
    this.#tick = tick;
    this.#navigator.cancel();
    // Bez tego Pix zatrzymany w pół kroku szedłby w miejscu, dopóki trwa wybór w panelu.
    this.puppet.walker.velocityX = 0;
    this.puppet.walker.velocityZ = 0;
    return true;
  }

  end(): void {
    this.#activity = undefined;
    this.#tick = undefined;
    this.puppet.lift = 0;
    this.footing = undefined;
    this.rig.orbit = undefined;
    this.rig.frame(undefined);
    resetPose(this.puppet.pose);
    this.pix.hasSilhouette = true;
  }

  /**
   * Odgrywa scenkę. Reżyser po każdej opuszcza Pixa na podłogę, a we wsi kilka scenek z rzędu dzieje się
   * na siedzisku, w łódce albo na podeście, więc wysokość z ostatniej klatki zostaje.
   */
  play(script: Script): Promise<void> {
    const { puppet } = this;
    return this.director.play(
      function* (this: VillageStage): Script {
        yield* script;
        this.#height = puppet.lift;
      }.bind(this)(),
    );
  }

  shot(shot: Shot | undefined): void {
    this.rig.frame(shot);
  }

  orbit(orbit: Orbit | undefined): void {
    this.rig.orbit = orbit;
  }

  update(dt: number): void {
    this.director.update(dt);
    if (this.#height !== undefined) {
      this.puppet.lift = this.#height;
      this.#height = undefined;
    }
    this.#tick?.(dt);
  }

  obstacle(radius: number): Obstacle {
    const { x, z } = this.puppet.walker;
    return { x, z, radius };
  }

  /** Miejsce węzła Pixa w świecie, na przykład ekranu twarzy. */
  at(name: string): Vector3 {
    return this.pix.find(name)?.getAbsolutePosition().clone() ?? new Vector3(this.puppet.walker.x, this.puppet.walker.y + 1.3, this.puppet.walker.z);
  }

  dispose(): void {
    this.#frames.clear();
  }
}

export function resetPose(pose: BodyPose): void {
  const fresh = createBodyPose();
  for (const key of ['sit', 'crouch', 'lean', 'headYaw', 'headPitch', 'tilt', 'push', 'twist', 'recline'] as const) {
    pose[key] = fresh[key];
  }
  pose.left.weight = 0;
  pose.right.weight = 0;
  pose.tail.weight = 0;
}

export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
