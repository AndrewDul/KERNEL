import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.query.js';
import '@babylonjs/core/Engines/Extensions/engine.query.js';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import type { Engine } from '@babylonjs/core/Engines/engine.js';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation.js';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { spreadOf, statisticsOf, type FrameStatistics, type Spread } from './statistics.js';

/** Najdłuższe nagranie: dwie minuty przy 120 klatkach na sekundę. */
const LIMIT = 14_400;
const MEGA = 1024 * 1024;

export interface Recording {
  frame: FrameStatistics | undefined;
  /** Praca JavaScriptu w klatce. */
  cpu: Spread | undefined;
  /** Czas karty graficznej. `null`, gdy przeglądarka go nie mierzy, na przykład w iPhonie. */
  gpu: Spread | null;
  drawCalls: number;
  triangles: number;
  activeMeshes: number;
  /** Shadery, które powstały w czasie nagrania, i ich łączny czas. */
  shaders: number;
  shaderTime: number;
}

export interface Memory {
  textures: number;
  /** Szacunek z wymiarów i formatów. Sterownik nie podaje prawdziwego zużycia. */
  texturesMB: number;
  /** Stos JavaScriptu, tylko w Chromie. */
  heapMB: number | null;
}

/**
 * Mierzy klatki bez zatrzymywania karty graficznej. Czas GPU przychodzi z opóźnieniem kilku
 * klatek, więc niczego nie blokuje. Wyłączony pomiar kosztuje jedno porównanie na klatkę.
 */
export class FrameMeter {
  readonly #engine: Engine;
  readonly #tools: EngineInstrumentation;
  readonly hasGpuTimer: boolean;
  #scene: { scene: Scene; tools: SceneInstrumentation } | undefined;
  readonly #frames: number[] = [];
  readonly #cpu: number[] = [];
  readonly #gpu: number[] = [];
  readonly #draws: number[] = [];
  readonly #recent: number[] = [];
  #started = 0;
  #last = 0;
  #shaders = { count: 0, time: 0 };
  isRecording = false;
  /** Długie klatki podczas nagrania: chwila od początku i czas. */
  readonly spikes: { at: number; time: number }[] = [];

  constructor(engine: Engine) {
    this.#engine = engine;
    this.#tools = new EngineInstrumentation(engine);
    this.hasGpuTimer = engine.getCaps().timerQuery !== undefined;
    engine.onBeginFrameObservable.add(() => {
      this.#begin();
    });
    engine.onEndFrameObservable.add(() => {
      this.#end();
    });
  }

  /** Pomiar GPU i shaderów działa tylko przy otwartym studiu. */
  set isOn(isOn: boolean) {
    this.#tools.captureGPUFrameTime = isOn && this.hasGpuTimer;
    this.#tools.captureShaderCompilationTime = isOn;
  }

  watch(scene: Scene): void {
    if (this.#scene?.scene !== scene) {
      this.#scene?.tools.dispose();
      this.#scene = { scene, tools: new SceneInstrumentation(scene) };
    }
  }

  #begin(): void {
    const now = performance.now();
    const time = now - this.#last;
    this.#last = now;
    this.#started = now;
    if (time > 2000) {
      return;
    }
    this.#recent.push(time);
    if (this.#recent.length > 240) {
      this.#recent.shift();
    }
    if (this.isRecording && this.#frames.length < LIMIT) {
      this.#frames.push(time);
      if (time > 50) {
        const at = this.#frames.reduce((sum, value) => sum + value, 0) - time;
        this.spikes.push({ at: Math.round(at), time: Math.round(time) });
      }
    }
  }

  #end(): void {
    if (!this.isRecording) {
      return;
    }
    this.#cpu.push(performance.now() - this.#started);
    this.#draws.push(this.#scene?.tools.drawCallsCounter.current ?? 0);
    const gpu = this.#tools.gpuFrameTimeCounter.current / 1e6;
    if (gpu > 0 && gpu < 1000) {
      this.#gpu.push(gpu);
    }
  }

  start(): void {
    for (const list of [this.#frames, this.#cpu, this.#gpu, this.#draws, this.spikes]) {
      list.length = 0;
    }
    const { count, total } = this.#tools.shaderCompilationTimeCounter;
    this.#shaders = { count, time: total };
    this.isRecording = true;
  }

  stop(): Recording {
    this.isRecording = false;
    // Pierwsza klatka mierzy jeszcze czas sprzed startu.
    this.#frames.shift();
    const scene = this.#scene?.scene;
    const { count, total } = this.#tools.shaderCompilationTimeCounter;
    return {
      frame: statisticsOf(this.#frames),
      cpu: spreadOf(this.#cpu),
      gpu: spreadOf(this.#gpu) ?? null,
      drawCalls: spreadOf(this.#draws)?.median ?? 0,
      triangles: Math.round((scene?.getActiveIndices() ?? 0) / 3),
      activeMeshes: scene?.getActiveMeshes().length ?? 0,
      shaders: count - this.#shaders.count,
      shaderTime: Math.round(total - this.#shaders.time),
    };
  }

  /** Shadery skompilowane od włączenia pomiaru. */
  get shaderCount(): number {
    return this.#tools.shaderCompilationTimeCounter.count;
  }

  /** Ostatnie dwie sekundy, do podglądu na żywo. */
  live(): { frame: FrameStatistics | undefined; gpu: number | null; drawCalls: number } {
    return {
      frame: statisticsOf(this.#recent),
      gpu: this.hasGpuTimer
        ? this.#tools.gpuFrameTimeCounter.lastSecAverage / 1e6
        : null,
      drawCalls: this.#scene?.tools.drawCallsCounter.current ?? 0,
    };
  }

  memory(): Memory {
    const textures = this.#engine.getLoadedTexturesCache();
    let bytes = 0;
    for (const texture of textures) {
      const { width, height, depth, isCube, generateMipMaps, samples } = texture;
      const pixels = width * height * Math.max(1, depth) * (isCube ? 6 : 1);
      const mips = generateMipMaps ? 4 / 3 : 1;
      bytes += pixels * pixelBytes(texture) * (mips + (samples > 1 ? samples : 0));
    }
    const { memory } = performance as { memory?: { usedJSHeapSize: number } };
    return {
      textures: textures.length,
      texturesMB: Math.round(bytes / MEGA),
      heapMB: memory === undefined ? null : Math.round(memory.usedJSHeapSize / MEGA),
    };
  }
}

function pixelBytes({ type, format }: { type: number; format: number }): number {
  const channels =
    format === Constants.TEXTUREFORMAT_R
      ? 1
      : format === Constants.TEXTUREFORMAT_RG
        ? 2
        : 4;
  const size =
    type === Constants.TEXTURETYPE_FLOAT
      ? 4
      : type === Constants.TEXTURETYPE_HALF_FLOAT
        ? 2
        : 1;
  return channels * size;
}
