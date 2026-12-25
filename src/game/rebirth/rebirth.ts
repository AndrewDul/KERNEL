import type { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Director } from '../animation/director.js';
import type { PixParts } from '../animation/pixParts.js';
import { during, type Script } from '../animation/script.js';
import type { Shot } from '../cameraRig.js';
import type { Actor } from '../home/gestures.js';
import type { Vec2 } from '../movement.js';
import type { Mol } from '../npc/mol.js';
import {
  assemblePix,
  MOL_START,
  onStage,
  scatterParts,
  type AssemblyEvents,
} from './molScene.js';
import { FADE_TIME, fallDown, getUp, waitForParts } from './pixScenes.js';
import { Sparks } from './sparks.js';

/** Wolna podłoga w pokoju A u Patcha. Pix leży bokiem do kamery, a Patch pracuje za nim. */
export const WORKPLACE = { x: -45.6, z: -53.7, yaw: -Math.PI / 4 } as const;
/** Po wstaniu Pix patrzy w stronę kamery. */
const AWAKE_YAW = Math.PI / 4;
const FALL_SIZE = 5.5;
const WORK_SIZE = 6.4;

export interface RebirthWorld {
  scene: Scene;
  director: Director;
  parts: PixParts;
  mol: Mol;
  frame: (shot?: Shot) => void;
  /** Kierunek, w którym za plecami Pixa jest miejsce na upadek. */
  fallYaw: () => number;
  setBlackout: (isOn: boolean) => void;
  /** Przenosi Pixa razem z tym, co za nim idzie. */
  move: (place: Vec2 & { yaw: number }) => void;
  /** Kończy bieżące zajęcie Patcha, gdy ekran jest ciemny. */
  freeMol: () => void;
}

/** Śmierć Pixa i jego powrót: upadek, składanie z części u Patcha i wstawanie. */
export class Rebirth {
  readonly #world: RebirthWorld;
  readonly #sparks: Sparks;
  #fallen: Promise<void> | undefined;
  #isLying = false;

  constructor(world: RebirthWorld) {
    this.#world = world;
    this.#sparks = new Sparks(world.scene);
  }

  /** Trwa scena, w której części Pixa leżą osobno. */
  isWorking = false;

  update(dt: number): void {
    this.#sparks.update(dt);
  }

  /** Pix pada i zostaje na podłodze. Obietnica spełnia się, gdy już leży. */
  fall(): Promise<void> {
    const { director, parts, frame, fallYaw } = this.#world;
    const { walker } = director.puppet;
    frame({ center: new Vector3(walker.x, walker.y + 0.6, walker.z), size: FALL_SIZE });
    this.#isLying = true;
    return new Promise((resolve) => {
      this.#fallen = director.play(
        fallDown(director.puppet, parts, fallYaw(), resolve, () => !this.#isLying),
      );
    });
  }

  /** Patch składa Pixa u siebie w domu, a Pix wstaje. */
  async rise(onWhole: () => void): Promise<void> {
    const { director, parts, mol, frame, setBlackout, move, freeMol } = this.#world;
    const { puppet } = director;
    setBlackout(true);
    this.#isLying = false;
    // Po wczytaniu zapisu Pix nie leży, więc wystarczy poczekać na ciemność.
    await (this.#fallen ?? director.play(during(FADE_TIME)));
    this.#fallen = undefined;
    this.isWorking = true;
    let isWhole = false;
    let headShare = 0;
    try {
      move(WORKPLACE);
      freeMol();
      frame({
        center: new Vector3(puppet.walker.x, puppet.walker.y + 1, puppet.walker.z),
        size: WORK_SIZE,
      });
      const start = onStage(puppet, MOL_START);
      Object.assign(puppet.pose, { headYaw: 0, twist: 0, crouch: 0, lean: 0 });
      const waking = function* (): Script {
        yield* waitForParts(
          puppet,
          parts,
          () => headShare,
          () => isWhole,
        );
        onWhole();
        yield* getUp(puppet, parts, AWAKE_YAW);
      };
      const events: AssemblyEvents = {
        onJoined: (points) => {
          this.#sparks.burst(points);
        },
        onHead: (share) => {
          headShare = share;
        },
        onWhole: () => {
          isWhole = true;
        },
      };
      const working = function* (actor: Actor): Script {
        // Części rozsypują się względem ciała, które już leży na miejscu.
        yield* during(0.15);
        scatterParts(puppet, parts);
        // Kamera dojeżdża jeszcze w ciemności.
        yield* during(1);
        setBlackout(false);
        yield* during(0.5);
        yield* assemblePix(actor, puppet, parts, events);
      };
      const woken = director.play(waking());
      mol.act({ ...start, yaw: WORKPLACE.yaw + Math.PI }, working);
      await woken;
    } finally {
      parts.eyes = 1;
      this.isWorking = false;
      setBlackout(false);
    }
  }
}
