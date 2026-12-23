import { runJob, type Job, type JobResults } from './villageJobs.js';
import type { JobReply, JobRequest } from './villageWorker.js';

interface Waiting {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
}

/** Wątek, który liczy modele i sektory. Powstaje przy pierwszym zadaniu, a znika z wsią. */
class JobRunner {
  #worker: Worker | undefined;
  #isBroken = typeof Worker === 'undefined';
  #next = 0;
  readonly #waiting = new Map<number, Waiting>();

  #start(): Worker | undefined {
    if (this.#isBroken) {
      return undefined;
    }
    if (this.#worker !== undefined) {
      return this.#worker;
    }
    const worker = new Worker(new URL('./villageWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', ({ data }: MessageEvent<JobReply>) => {
      const waiting = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if ('error' in data) {
        waiting?.reject(new Error(data.error));
      } else {
        waiting?.resolve(data.result as never);
      }
    });
    worker.addEventListener('error', () => {
      // Bez wątku gra działa dalej, tylko liczy to samo między klatkami.
      this.#isBroken = true;
      const lost = [...this.#waiting.values()];
      this.stop();
      for (const { reject } of lost) {
        reject(new Error('Wątek wczytywania nie działa.'));
      }
    });
    this.#worker = worker;
    return worker;
  }

  async run<K extends Job['kind']>(job: Extract<Job, { kind: K }>): Promise<JobResults[K]> {
    const worker = this.#start();
    if (worker !== undefined) {
      try {
        const id = this.#next++;
        return await new Promise<JobResults[K]>((resolve, reject) => {
          this.#waiting.set(id, { resolve, reject });
          worker.postMessage({ id, job } satisfies JobRequest);
        });
      } catch (error) {
        if (!this.#isBroken) {
          throw error;
        }
      }
    }
    return runJob(job) as Promise<JobResults[K]>;
  }

  /** Porzuca zadania. Świata, który na nie czekał, już nie ma. */
  stop(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#waiting.clear();
  }
}

export const jobs = new JobRunner();

/** Ile milisekund klatki mogą zająć siatki i bufory powstające w czasie gry. */
const FRAME_BUDGET = 3;

/**
 * Kolejka drobnych prac na głównym wątku. Podczas ekranu wczytywania wykonują się od razu,
 * a w grze po kilka milisekund na klatkę, więc wejście do nowego sektora nie przycina obrazu.
 */
export class FrameQueue {
  readonly #work: (() => void)[] = [];
  /** Przed pierwszą klatką nie ma czego przycinać. */
  isPaced = false;

  get length(): number {
    return this.#work.length;
  }

  run<T>(make: () => T): Promise<T> {
    return new Promise((resolve, reject) => {
      const work = (): void => {
        try {
          resolve(make());
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      if (this.isPaced) {
        this.#work.push(work);
      } else {
        work();
      }
    });
  }

  /** Kończy zaległe prace i dalsze robi od razu. Dla narzędzi, które zatrzymują pętlę gry. */
  rush(): void {
    this.isPaced = false;
    for (const work of this.#work.splice(0)) {
      work();
    }
  }

  /** Wywoływać raz na klatkę. Wykonuje co najmniej jedną pracę, żeby kolejka zawsze malała. */
  update(): void {
    const end = performance.now() + FRAME_BUDGET;
    let work = this.#work.shift();
    while (work !== undefined) {
      work();
      work = performance.now() < end ? this.#work.shift() : undefined;
    }
  }

  clear(): void {
    this.#work.length = 0;
    this.isPaced = false;
  }
}

export const frameQueue = new FrameQueue();
