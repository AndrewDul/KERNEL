import type { CatConfig } from '../population.config.js';
import type { Vec2 } from '../movement.js';
import { between, type Random } from '../random.js';
import type { Stroller } from './stroller.js';

export type CatActivity =
  'idle' | 'walk' | 'run' | 'sitDown' | 'sit' | 'standUp' | 'lieDown' | 'sleep' | 'wakeUp';

/** Ruchy jednorazowe: kot przechodzi dalej dopiero po ich zakończeniu. */
const FOLLOWED_BY: Partial<Record<CatActivity, CatActivity>> = {
  sitDown: 'sit',
  standUp: 'idle',
  lieDown: 'sleep',
  wakeUp: 'idle',
};

/** Od tylu metrów droga nadaje się na krótki bieg. */
const RUN_DISTANCE = 2.2;
const SHORTEST_WALK = 1;

/**
 * Wybiera kolejne zajęcia kota. Pilnuje naturalnej kolejności: siada i kładzie się tylko
 * ze stania, a przed ruszeniem zawsze najpierw wstaje.
 */
export class CatBehaviour {
  readonly #config: CatConfig;
  readonly #random: Random;
  readonly #stroller: Stroller;
  #activity: CatActivity = 'idle';
  #timer: number;
  #lastRest: CatActivity | undefined;

  constructor(config: CatConfig, random: Random, stroller: Stroller) {
    this.#config = config;
    this.#random = random;
    this.#stroller = stroller;
    this.#timer = between(random, config.idleTime);
  }

  get activity(): CatActivity {
    return this.#activity;
  }

  /** `isClipDone` mówi, czy skończył się ruch jednorazowy odpowiadający zajęciu. */
  update(dt: number, isClipDone: boolean): void {
    const next = FOLLOWED_BY[this.#activity];
    if (next !== undefined) {
      if (isClipDone) {
        this.#start(next);
      }
      return;
    }
    if (this.#activity === 'walk' || this.#activity === 'run') {
      if (!this.#stroller.isMoving) {
        this.#start('idle');
      }
      return;
    }
    this.#timer -= dt;
    if (this.#timer > 0) {
      return;
    }
    if (this.#activity === 'sit') {
      this.#start('standUp');
    } else if (this.#activity === 'sleep') {
      this.#start('wakeUp');
    } else {
      this.#chooseNext();
    }
  }

  #chooseNext(): void {
    const roll = this.#random();
    // Dwa razy z rzędu tak samo nie odpoczywa, więc między odpoczynkami zawsze się przejdzie.
    if (roll < 0.2 && this.#lastRest === undefined) {
      this.#lastRest = 'sit';
      this.#start('sitDown');
    } else if (roll < 0.36 && this.#lastRest === undefined) {
      this.#lastRest = 'sleep';
      this.#start('lieDown');
    } else {
      this.#goSomewhere(roll > 0.8);
    }
  }

  #goSomewhere(wantsToRun: boolean): void {
    const { walker, gait } = this.#stroller;
    for (let attempt = 0; attempt < 12; attempt++) {
      const target = this.#randomSpot();
      const distance = Math.hypot(target.x - walker.x, target.z - walker.z);
      const isFarEnough = distance > (wantsToRun ? RUN_DISTANCE : SHORTEST_WALK);
      if (isFarEnough && this.#stroller.goTo(target)) {
        gait.speed = wantsToRun ? this.#config.runSpeed : this.#config.walkSpeed;
        this.#lastRest = undefined;
        this.#start(wantsToRun ? 'run' : 'walk');
        return;
      }
    }
    this.#start('idle');
  }

  #randomSpot(): Vec2 {
    const { x, z, radius } = this.#config.home;
    const angle = this.#random() * 2 * Math.PI;
    // Pierwiastek rozkłada punkty równomiernie po całym kole.
    const reach = Math.sqrt(this.#random()) * radius;
    return { x: x + Math.cos(angle) * reach, z: z + Math.sin(angle) * reach };
  }

  #start(activity: CatActivity): void {
    this.#activity = activity;
    if (activity === 'idle') {
      this.#timer = between(this.#random, this.#config.idleTime);
    } else if (activity === 'sit') {
      this.#timer = between(this.#random, this.#config.sitTime);
    } else if (activity === 'sleep') {
      this.#timer = between(this.#random, this.#config.sleepTime);
    }
  }
}
