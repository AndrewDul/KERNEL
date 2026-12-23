import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.query.js';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { RunningEngine } from '../engine.js';
import type { Inspection } from '../game/game.js';
import type { Detail, ResolutionGovernor } from '../game/quality.js';

const KEY = 'F9';
const REFRESH = 500;

/** Porównanie z planu: A automat, B stała rozdzielczość, C stała z pełnym wygładzaniem i okluzją. */
type Variant = 'A' | 'B' | 'C';

/** Panel diagnostyczny obrazu. Istnieje tylko w trybie deweloperskim, otwiera go F9. */
export class RenderPanel {
  readonly #root = document.createElement('div');
  readonly #text = document.createElement('pre');
  readonly #running: RunningEngine;
  readonly #governor: ResolutionGovernor;
  readonly #inspect: () => Inspection | undefined;
  readonly #setDetail: (detail: Detail) => void;
  #counters: { scene: Scene; tools: SceneInstrumentation } | undefined;
  #samples = 4;
  #hasFxaa = true;
  #frames = 0;
  #worst = 0;
  #since = performance.now();
  #last = performance.now();

  constructor(
    running: RunningEngine,
    governor: ResolutionGovernor,
    inspect: () => Inspection | undefined,
    setDetail: (detail: Detail) => void,
  ) {
    this.#running = running;
    this.#governor = governor;
    this.#inspect = inspect;
    this.#setDetail = setDetail;
    this.#root.style.cssText =
      'position:fixed;left:8px;top:8px;z-index:99;padding:8px 10px;font:12px/1.45 Consolas,monospace;' +
      'color:#d9f7ff;background:#07131ce0;border:1px solid #2b6f85;border-radius:6px';
    this.#root.hidden = true;
    this.#text.style.margin = '0 0 6px';
    this.#root.append(this.#text);
    for (const variant of ['A', 'B', 'C'] as const) {
      this.#button(variant, () => {
        this.choose(variant);
      });
    }
    for (const samples of [1, 2, 4, 8]) {
      this.#button(`MSAA ${String(samples)}`, () => {
        this.antialias(samples, this.#hasFxaa);
      });
    }
    this.#button('FXAA', () => {
      this.antialias(this.#samples, !this.#hasFxaa);
    });
    document.body.append(this.#root);
    window.addEventListener('keydown', (event) => {
      if (event.key === KEY) {
        event.preventDefault();
        this.#root.hidden = !this.#root.hidden;
      }
    });
    running.engine.onEndFrameObservable.add(() => {
      this.#frame();
    });
  }

  choose(variant: Variant): void {
    this.#governor.isOn = variant === 'A';
    this.#running.setResolution(variant === 'A' ? this.#governor.scale : 1);
    this.#setDetail(
      variant === 'A' ? this.#governor.detail : variant === 'B' ? 'light' : 'full',
    );
  }

  antialias(samples: number, hasFxaa: boolean): void {
    this.#samples = samples;
    this.#hasFxaa = hasFxaa;
    this.#inspect()?.postProcessing.setAntialiasing(samples, hasFxaa);
  }

  /** Te same liczby co w panelu, dla skryptów pomiarowych. */
  read(): Record<string, string | number | boolean> {
    const { engine } = this.#running;
    const now = performance.now();
    const time = (now - this.#since) / Math.max(1, this.#frames);
    const worst = this.#worst;
    this.#since = now;
    this.#frames = 0;
    this.#worst = 0;
    const view = this.#inspect();
    const canvas = engine.getRenderingCanvas();
    const facts: Record<string, string | number | boolean> = {
      FPS: Math.round(1000 / time),
      'klatka ms': Number(time.toFixed(2)),
      'najdłuższa ms': Number(worst.toFixed(1)),
      'obraz gry': `${String(engine.getRenderWidth())}×${String(engine.getRenderHeight())}`,
      płótno: `${String(canvas?.clientWidth ?? 0)}×${String(canvas?.clientHeight ?? 0)} ×${String(window.devicePixelRatio)}`,
      skala: Number((1 / engine.getHardwareScalingLevel()).toFixed(3)),
      strażnik: this.#governor.isOn
        ? `${String(this.#governor.step)} (${String(this.#governor.scale)}, ${this.#governor.detail})`
        : 'wyłączony',
    };
    if (view !== undefined) {
      const { scene, postProcessing, lod } = view;
      if (this.#counters?.scene !== scene) {
        this.#counters = { scene, tools: new SceneInstrumentation(scene) };
      }
      const { samples, hasFxaa, hasOcclusion } = postProcessing.state;
      facts['MSAA próbek'] = samples;
      facts['FXAA'] = hasFxaa;
      facts['SSAO'] = hasOcclusion;
      facts['wywołania'] = this.#counters.tools.drawCallsCounter.current;
      facts['trójkąty'] = Math.round(scene.getActiveIndices() / 3);
      facts['LOD'] = lod();
    }
    return facts;
  }

  #frame(): void {
    const now = performance.now();
    this.#frames += 1;
    this.#worst = Math.max(this.#worst, now - this.#last);
    this.#last = now;
    if (!this.#root.hidden && now - this.#since > REFRESH) {
      this.#text.textContent = Object.entries(this.read())
        .map(([name, value]) => `${name.padEnd(14)}${String(value)}`)
        .join('\n');
    }
  }

  #button(label: string, onClick: () => void): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'margin-right:4px;font:inherit';
    button.addEventListener('click', () => {
      onClick();
      button.blur();
    });
    this.#root.append(button);
  }
}
