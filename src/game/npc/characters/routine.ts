import { shortestAngle, type Vec2 } from '../../movement.js';
import type { StoryCharacter } from './storyCharacter.js';

/** Zasięg w metrach, w którym postać zauważa Pixa, i większy, po którym o nim zapomina. */
const NOTICE = { near: 4.2, far: 6.5 } as const;
/** Najkrótszy czas między powitaniami w sekundach. */
const GREET_GAP = 45;
/** Kąt, od którego sama głowa nie wystarcza i postać obraca się krokiem. */
const TURN_FROM = 1.15;
/** Tyle sekund Pix musi stać z boku, zanim postać się do niego obróci. */
const TURN_AFTER = 0.9;

/**
 * Zachowanie stojącej postaci: spoczynek z przypadkowymi przerywnikami, powitanie Pixa
 * i obracanie się w jego stronę. Nie zawiera rozmów ani zadań.
 */
export class Routine {
  readonly #actor: StoryCharacter;
  readonly #random: () => number;
  readonly #canTurn: boolean;
  #wait: number;
  #greetIn = 0;
  #isNoticed = false;
  #beside = 0;
  #last = '';

  constructor(
    actor: StoryCharacter,
    canTurn: boolean,
    random: () => number = Math.random,
  ) {
    this.#actor = actor;
    this.#canTurn = canTurn;
    this.#random = random;
    this.#wait = this.#pause();
  }

  get isNoticed(): boolean {
    return this.#isNoticed;
  }

  #clip(name: string): string {
    return `${this.#actor.member.model}_${name}`;
  }

  /** Gra pojedynczy ruch, a po nim postać wraca do spoczynku. */
  act(name: string): void {
    this.#actor.play(this.#clip(name));
    this.#wait = this.#pause();
  }

  update(dt: number, pix: Vec2): void {
    const actor = this.#actor;
    const { position, rotation } = actor.node;
    const distance = Math.hypot(pix.x - position.x, pix.z - position.z);
    const before = this.#isNoticed;
    this.#isNoticed = distance < (before ? NOTICE.far : NOTICE.near);
    this.#greetIn -= dt;
    const idle = this.#clip('Idle');
    if (actor.current !== idle) {
      if (actor.isFinished) {
        actor.play(idle);
      }
      return;
    }
    const angle = shortestAngle(
      rotation.y,
      Math.atan2(pix.x - position.x, pix.z - position.z),
    );
    const isBeside = this.#isNoticed && Math.abs(angle) > TURN_FROM;
    this.#beside = isBeside && this.#canTurn ? this.#beside + dt : 0;
    if (this.#beside > TURN_AFTER) {
      this.#beside = 0;
      this.act(angle > 0 ? 'TurnLeft' : 'TurnRight');
      return;
    }
    if (this.#isNoticed && !before && this.#greetIn <= 0 && !isBeside) {
      this.#greetIn = GREET_GAP;
      this.act('Greet');
      return;
    }
    this.#wait -= dt;
    if (this.#wait <= 0) {
      this.#playVariant();
    }
  }

  /** Losuje przerywnik inny niż poprzedni. */
  #playVariant(): void {
    const { idles, near } = this.#actor.member;
    const all = this.#isNoticed ? [...idles, ...near] : idles;
    const others = all.filter((name) => name !== this.#last);
    const next = others[Math.floor(this.#random() * others.length)];
    this.#wait = this.#pause();
    if (next !== undefined) {
      this.#last = next;
      this.#actor.play(next);
    }
  }

  #pause(): number {
    const [from, to] = this.#actor.member.pause;
    return from + (to - from) * this.#random();
  }
}
