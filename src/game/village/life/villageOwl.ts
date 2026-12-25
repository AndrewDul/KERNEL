import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { during, ease, stepTo, type Script } from '../../animation/script.js';
import { facing, reach, release, type Grip } from '../../home/gestures.js';
import type { Interactable } from '../../interactions.js';
import type { AtmosphereSource } from '../../models.js';
import { Owl } from '../../owl/owl.js';
import { OwlFlight, type PixState } from '../../owl/owlFlight.js';
import { PERCHED } from '../../owl/owlPose.js';
import { SalvageLibrary } from '../../salvage/library.js';
import type { ViewArea } from '../../view.js';
import { WATER_LEVEL } from '../climate.js';
import type { Sailing } from './sailing.js';
import type { LifeWorld } from './world.js';

/** Dach i korony, nad którymi sowa przelatuje. */
const ROOF = 7.5;

/** Obudzona sowa leci z Pixem także przez wieś, siada obok niego i na dziobie łódki. */
export class VillageOwl {
  readonly #world: LifeWorld;
  readonly #sailing: Sailing;
  readonly flight: OwlFlight;
  readonly #isSmall: boolean;
  readonly #atmosphere: AtmosphereSource;
  readonly #item: Interactable;
  #owl: Owl | undefined;
  #isLoading = false;
  #glow = 1;
  #isPetted = false;
  readonly #trail: { x: number; z: number }[] = [];

  constructor(world: LifeWorld, sailing: Sailing, atmosphere: AtmosphereSource, isSmall: boolean, isInHouse: (x: number, z: number) => boolean) {
    this.#world = world;
    this.#sailing = sailing;
    this.#atmosphere = atmosphere;
    this.#isSmall = isSmall;
    const { grid, stage } = world;
    const floorAt = (x: number, z: number): number => Math.max(WATER_LEVEL, grid.floorHeight(x, z) ?? 0);
    this.flight = new OwlFlight({
      floorAt,
      surfaceAt: (x, z) => floorAt(x, z) + (isInHouse(x, z) ? ROOF : 0),
      isIndoors: isInHouse,
      behindPix: (distance) => this.#trail.find(({ x, z }) => Math.hypot(x - stage.puppet.walker.x, z - stage.puppet.walker.z) >= distance) ?? stage.puppet.walker,
      landing: ({ x, z }) => {
        for (let radius = 0; radius < 2.6; radius += 0.4) {
          for (let k = 0; k < 10; k++) {
            const spot = { x: x + Math.sin(k * 0.628) * radius, z: z + Math.cos(k * 0.628) * radius };
            const { walker } = stage.puppet;
            if (grid.clearance(spot.x, spot.z) > 0.4 && (grid.floorHeight(spot.x, spot.z) ?? -9) > WATER_LEVEL + 0.05 && Math.hypot(spot.x - walker.x, spot.z - walker.z) > 0.9) {
              return spot;
            }
          }
        }
        return undefined;
      },
    });
    this.#item = {
      id: 'sowa', kind: 'other', subject: { id: 'owl', name: 'hud.owl' }, x: 0, y: 0, z: 0, pickRadius: 0.7, reach: 1.6,
      label: () => (stage.isBusy || this.#owl === undefined || this.flight.mode !== 'perch' ? undefined : 'prompt.petOwl'),
      perform: () => void this.#pet(),
    };
    world.interactions.add(this.#item);
  }

  /** Sowa leci z Pixem tylko wtedy, gdy ją naprawił, obudził i zabrał ze sobą. */
  get isHere(): boolean {
    const { owl } = this.#world.state.bin;
    return owl.stage === 'awake' && owl.isActive;
  }

  get meshes(): readonly AbstractMesh[] {
    return this.#owl?.node.isEnabled() === true ? this.#owl.meshes.filter((mesh) => mesh.isEnabled()) : [];
  }

  async #load(): Promise<void> {
    if (this.#isLoading) {
      return;
    }
    this.#isLoading = true;
    try {
      const { scene, materials } = this.#world;
      this.#owl = await Owl.load(new SalvageLibrary(scene, materials.room, this.#atmosphere, this.#isSmall), scene, this.#isSmall);
    } catch (error) {
      // Bez modelu sowy wieś działa dalej.
      console.error('Nie udało się wczytać sowy.', error);
    }
  }

  /** Powolne głaskanie po głowie. Sowa przymyka oczy i podstawia czubek. */
  async #pet(): Promise<void> {
    const { stage } = this.#world;
    const { flight } = this;
    if (!stage.begin('sowa')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor, puppet } = stage;
    const { walker, pose } = puppet;
    const yaw = Math.atan2(flight.x - walker.x, flight.z - walker.z);
    this.#isPetted = true;
    const set = (glow: number): void => {
      this.#glow = glow;
    };
    await stage.play((function* (): Script {
      yield* stepTo(puppet, { x: flight.x - Math.sin(yaw) * 0.72, z: flight.z - Math.cos(yaw) * 0.72 }, yaw, actor.body.walkSpeed);
      const start = flight.yaw;
      yield* during(0.4, (share) => {
        flight.yaw = start + Math.atan2(Math.sin(yaw + Math.PI - start), Math.cos(yaw + Math.PI - start)) * ease(share);
      });
      let back = 0;
      const grip = (): Grip => ({
        point: new Vector3(flight.x + Math.sin(yaw) * (0.02 + 0.13 * back), flight.y + 0.66 - 0.05 * back, flight.z + Math.cos(yaw) * (0.02 + 0.13 * back)),
        fingers: facing(puppet, 0.15, -0.35, 1), thumb: facing(puppet, 0.9, 0.1, 0), curl: 0.25,
      });
      yield* reach(actor, 'right', 0.8, grip);
      for (let k = 0; k < 3; k++) {
        yield* during(0.9, (share) => {
          back = ease(share);
          pose.right.point.copyFrom(grip().point);
          flight.pose.headPitch = -0.2 + 0.32 * back;
          flight.pose.headYaw = 0.12 * Math.sin(share * 3 + k);
          set(0.35);
        });
        yield* during(0.4, (share) => {
          back = 1 - ease(share);
          const { point } = grip();
          pose.right.point.copyFrom(point);
          pose.right.point.y += 0.07 * Math.sin(Math.PI * share);
        });
      }
      set(1);
      yield* release(actor, 0.6);
    })());
    this.#isPetted = false;
    stage.end();
  }

  update(dt: number, view: ViewArea, pixelsHigh: number): void {
    const { stage } = this.#world;
    const { walker } = stage.puppet;
    const last = this.#trail[0];
    if (last === undefined || Math.hypot(last.x - walker.x, last.z - walker.z) > 0.4) {
      this.#trail.unshift({ x: walker.x, z: walker.z });
      this.#trail.length = Math.min(this.#trail.length, 40);
    }
    if (!this.isHere) {
      this.#owl?.hide();
      return;
    }
    if (this.#owl === undefined) {
      void this.#load();
      return;
    }
    const { flight } = this;
    const pix: PixState = { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw, speed: Math.hypot(walker.velocityX, walker.velocityZ) };
    if (flight.mode === 'home') {
      flight.call(pix);
    }
    if (this.#sailing.isAboard) {
      this.#ride(dt);
    } else if (!this.#isPetted) {
      flight.update(dt, pix);
    }
    Object.assign(this.#item, { x: flight.x, y: flight.y + 0.4, z: flight.z });
    this.#owl.light(this.#glow, false, dt);
    this.#owl.show(flight, flight.pose, view, pixelsHigh);
  }

  /** Miejsce sowy to dziób łódki. Siada tam po kilku machnięciach i kołysze się razem z kadłubem. */
  #ride(dt: number): void {
    const { flight } = this;
    const bow = this.#sailing.point(0, 0.86, 2.35);
    const far = Math.hypot(bow.x - flight.x, bow.y - flight.y, bow.z - flight.z);
    const share = far < 0.12 ? 1 : 1 - Math.exp(-(far < 1.2 ? 7 : 2.6) * dt);
    flight.x += (bow.x - flight.x) * share;
    flight.y += (bow.y - flight.y) * share;
    flight.z += (bow.z - flight.z) * share;
    const isSitting = far < 0.35;
    const yaw = this.#sailing.motion.yaw;
    flight.yaw += Math.atan2(Math.sin(yaw - flight.yaw), Math.cos(yaw - flight.yaw)) * Math.min(1, dt * 4);
    const time = this.#world.climate.time;
    const { pose } = flight;
    const rate = 1 - Math.exp(-6 * dt);
    pose.fold += ((isSitting ? 1 : 0) - pose.fold) * rate;
    pose.flap = isSitting ? pose.flap * (1 - rate) : 0.7 * Math.sin(time * 14);
    pose.flapTip = isSitting ? pose.flapTip * (1 - rate) : 0.7 * Math.sin(time * 14 - 1);
    pose.pitch += ((isSitting ? PERCHED.pitch : 0.5) - pose.pitch) * rate;
    pose.bank *= 1 - rate;
    pose.headYaw = isSitting ? 0.8 * Math.sin(time * 0.6) : 0;
    pose.tuck += ((isSitting ? 0 : 0.6) - pose.tuck) * rate;
    flight.mode = 'follow';
  }
}
