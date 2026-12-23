import type { ProfileName, Transition } from '../../game/quality.js';
import type { FrameMeter } from './frameMeter.js';
import { spreadOf, statisticsOf, type FrameStatistics, type Spread } from './statistics.js';
import { villageTools } from './villageTools.js';
import type { StudioSource } from './studio.js';

/** Co tyle sekund powstaje jeden wpis. */
const EVERY = 5;
/** Dwie godziny gry. */
const LIMIT = 1440;

/** Stan obrazu i wydajności z ostatnich kilku sekund. */
export interface Sample {
  /** Sekundy od otwarcia strony. */
  at: number;
  frame: FrameStatistics | undefined;
  /** Praca JavaScriptu w klatce, w milisekundach. */
  cpu: Spread | undefined;
  gpu: number | null;
  governor: { isOn: boolean; step: number; scale: number; detail: string; target: number };
  world: string;
  canvas: string;
  hardwareScaling: number;
  pixelRatio: number;
  samples: number;
  hasFxaa: boolean;
  hasOcclusion: boolean;
  sharpness: number;
  shadows: { size: number; casters: number } | undefined;
  reflections: string | undefined;
  activeMeshes: number;
  meshes: number;
  materials: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  texturesMB: number;
  heapMB: number | null;
  isSettled: boolean;
  sectors: number | undefined;
  plants: number | undefined;
  hour: number | undefined;
  /** Shadery skompilowane od początku. */
  shaders: number;
}

export interface Change extends Transition {
  /** Sekundy od otwarcia strony. */
  time: number;
  before: string;
  now: string;
}

export interface History {
  date: string;
  browser: string;
  renderer: string;
  profile: ProfileName;
  samples: readonly Sample[];
  changes: readonly Change[];
  events: readonly { at: number; text: string }[];
}

const seconds = (): number => Math.round(performance.now() / 100) / 10;

/**
 * Zapisuje w tle, jak zmienia się obraz i wydajność podczas gry. Jeden wpis na pięć sekund i każda
 * automatyczna zmiana jakości, więc zapis nie obciąża gry i mieści dwie godziny.
 */
export class Recorder {
  readonly #source: StudioSource;
  readonly #meter: FrameMeter;
  readonly #samples: Sample[] = [];
  readonly #changes: Change[] = [];
  readonly #events: { at: number; text: string }[] = [];
  readonly #frames: number[] = [];
  readonly #cpu: number[] = [];
  #seen: Transition | undefined;
  #size = '';
  #last = 0;
  #saved = 0;

  constructor(source: StudioSource, meter: FrameMeter) {
    this.#source = source;
    this.#meter = meter;
    document.addEventListener('visibilitychange', () => {
      this.note(document.hidden ? 'karta ukryta' : 'karta widoczna');
      this.#last = 0;
    });
    source.running.engine.onEndFrameObservable.add(() => {
      this.#update();
    });
  }

  note(text: string): void {
    this.#events.push({ at: seconds(), text });
    if (this.#events.length > LIMIT) {
      this.#events.shift();
    }
  }

  #update(): void {
    const now = performance.now();
    if (this.#last > 0) {
      this.#frames.push(now - this.#last);
      this.#cpu.push(this.#source.running.busy * 1000);
    }
    this.#last = now;
    const { width, height } = this.#source.game.inspect().postProcessing.state;
    const newest = this.#source.governor.history.at(-1);
    // Płynność po zmianie znana jest dopiero po następnym pomiarze, czasem razem z kolejną zmianą.
    const previous = this.#changes.at(-1);
    if (previous !== undefined && this.#seen?.after !== undefined) {
      previous.after ??= this.#seen.after;
    }
    // Nowy rozmiar obrazu powstaje dopiero w następnej klatce, więc zmiana czeka na niego.
    if (newest !== this.#seen && newest !== undefined) {
      this.#seen = newest;
      const change: Change = {
        ...newest,
        time: seconds(),
        before: this.#size,
        now: this.#size,
      };
      this.#changes.push(change);
    }
    const size = `${String(width)}×${String(height)}`;
    if (size !== this.#size) {
      if (this.#size !== '') {
        this.note(`obraz świata ${this.#size} → ${size}`);
      }
      this.#size = size;
      const change = this.#changes.at(-1);
      if (change !== undefined && seconds() - change.time < 1) {
        change.now = size;
      }
    }
    if (now - this.#saved > EVERY * 1000) {
      this.#saved = now;
      this.#save();
    }
  }

  #save(): void {
    const { running, governor, game } = this.#source;
    const { engine } = running;
    const { scene, postProcessing } = game.inspect();
    const { samples, hasFxaa, hasOcclusion, sharpness } = postProcessing.state;
    const { gpu, drawCalls } = this.#meter.live();
    const village = villageTools();
    this.#samples.push({
      at: seconds(),
      frame: statisticsOf(this.#frames),
      cpu: spreadOf(this.#cpu),
      gpu: gpu === null ? null : Math.round(gpu * 100) / 100,
      governor: {
        isOn: governor.isOn,
        step: governor.step,
        scale: governor.scale,
        detail: governor.detail,
        target: governor.targetFps,
      },
      world: this.#size,
      canvas: `${String(engine.getRenderWidth(true))}×${String(engine.getRenderHeight(true))}`,
      hardwareScaling: engine.getHardwareScalingLevel(),
      pixelRatio: window.devicePixelRatio,
      samples,
      hasFxaa,
      hasOcclusion,
      sharpness,
      shadows: village && {
        size: village.light.shadowSize,
        casters: village.light.casterCount,
      },
      reflections: village?.mirror?.isSeen === true ? village.mirror.size : undefined,
      activeMeshes: scene.getActiveMeshes().length,
      meshes: scene.meshes.length,
      materials: scene.materials.length,
      drawCalls,
      triangles: Math.round(scene.getActiveIndices() / 3),
      ...this.#meter.memory(),
      isSettled: village?.sectors.isSettled ?? true,
      sectors: village?.sectors.loaded.length,
      plants: village?.flora.count,
      hour: village && Math.round(village.climate.sky.localTime * 100) / 100,
      shaders: this.#meter.shaderCount,
    });
    if (this.#samples.length > LIMIT) {
      this.#samples.shift();
    }
    this.#frames.length = 0;
    this.#cpu.length = 0;
  }

  /** Cały zapis, gotowy do pliku. */
  read(): History {
    const { running, quality } = this.#source;
    return {
      date: new Date().toISOString(),
      browser: navigator.userAgent,
      renderer: running.engine.getGlInfo().renderer,
      profile: quality.profile,
      samples: this.#samples,
      changes: this.#changes,
      events: this.#events,
    };
  }

  /** Krótkie podsumowanie do panelu. */
  describe(): string {
    const { changes, samples } = this.read();
    const first = samples[0];
    const last = samples.at(-1);
    return [
      `Zapis z ${String(Math.round((last?.at ?? 0) / 60))} min, zmian jakości: ${String(changes.length)}`,
      `Obraz świata na początku ${first?.world ?? 'brak'}, teraz ${last?.world ?? 'brak'}`,
      ...changes
        .slice(-12)
        .map(
          ({ time, from, to, fps, after, reason, now }) =>
            `${time.toFixed(0)} s: stopień ${String(from)} → ${String(to)} (${reason}), ` +
            `${String(fps)} → ${String(after ?? '?')} kl./s, ${now}`,
        ),
    ].join('\n');
  }
}
