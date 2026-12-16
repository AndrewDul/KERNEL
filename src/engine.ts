import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import type { EngineReport } from './status.js';

export interface EngineCallbacks {
  /** Wywoływane po pierwszej narysowanej klatce i po każdej zmianie rozmiaru. */
  onReport: (report: EngineReport) => void;
  onError: (error: unknown) => void;
}

const BACKGROUND = new Color4(0.063, 0.075, 0.102, 1);

/** Uruchamia Babylon.js na płótnie. Zwraca funkcję zwalniającą zasoby. */
export function startEngine(canvas: HTMLCanvasElement, callbacks: EngineCallbacks): () => void {
  const engine = new Engine(canvas, true, {}, true);

  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new Error('Przeglądarka nie udostępnia WebGL 2.');
  }

  let resizeNeeded = false;
  let reportNeeded = true;

  const observer = new ResizeObserver(() => {
    resizeNeeded = true;
  });
  observer.observe(canvas);

  const dispose = (): void => {
    observer.disconnect();
    engine.dispose();
  };

  engine.onContextLostObservable.add(() => {
    callbacks.onError(new Error('Utracono kontekst WebGL.'));
  });
  engine.onContextRestoredObservable.add(() => {
    reportNeeded = true;
  });

  engine.runRenderLoop(() => {
    try {
      // Zmiana rozmiaru w tej samej klatce co rysowanie zapobiega migotaniu.
      if (resizeNeeded) {
        resizeNeeded = false;
        engine.resize();
        reportNeeded = true;
      }
      engine.clear(BACKGROUND, true, true);

      if (reportNeeded) {
        reportNeeded = false;
        callbacks.onReport({
          babylonVersion: Engine.Version,
          webGLVersion: engine.webGLVersion,
          gpu: engine.getGlInfo().renderer,
          renderWidth: engine.getRenderWidth(),
          renderHeight: engine.getRenderHeight(),
          cssWidth: canvas.clientWidth,
          cssHeight: canvas.clientHeight,
        });
      }
    } catch (error) {
      dispose();
      callbacks.onError(error);
    }
  });

  return dispose;
}
