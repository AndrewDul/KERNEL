import { halt, type Puppet, type Script } from './script.js';

/** Odgrywa scenki Pixa. W ich trakcie gracz nie steruje jego ruchem. */
export class Director {
  readonly puppet: Puppet;
  #script: Script | undefined;
  #finish: (() => void) | undefined;

  constructor(puppet: Puppet) {
    this.puppet = puppet;
  }

  get isActive(): boolean {
    return this.#script !== undefined;
  }

  /** Rozpoczyna scenkę. Obietnica spełnia się po jej ostatniej klatce. */
  play(script: Script): Promise<void> {
    if (this.#script !== undefined) {
      throw new Error('Poprzednia scenka Pixa jeszcze trwa.');
    }
    this.#script = script;
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }

  update(dt: number): void {
    if (this.#script?.next(dt).done === true) {
      this.#script = undefined;
      this.puppet.lift = 0;
      halt(this.puppet.walker);
      const finish = this.#finish;
      this.#finish = undefined;
      finish?.();
    }
  }
}
