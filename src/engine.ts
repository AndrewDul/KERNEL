import { Engine } from '@babylonjs/core/Engines/engine.js';

export interface RunningEngine {
  engine: Engine;
  /** Uruchamia pętlę. `frame` dostaje czas od poprzedniej klatki w sekundach. */
  run: (frame: (elapsed: number) => void) => void;
  /** Ułamek pełnej rozdzielczości obrazu. */
  setResolution: (scale: number) => void;
  dispose: () => void;
}

/** Uruchamia Babylon.js na płótnie. `maxPixelRatio` ogranicza gęstość pikseli obrazu. */
export function startEngine(
  canvas: HTMLCanvasElement,
  maxPixelRatio: number,
  onError: (error: unknown) => void,
): RunningEngine {
  // Wygładzaniem krawędzi zajmuje się obróbka obrazu, więc płótno go nie potrzebuje.
  const engine = new Engine(canvas, false, {
    alpha: false,
    powerPreference: 'high-performance',
    stencil: true,
  });

  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new Error('Przeglądarka nie udostępnia WebGL 2.');
  }

  // Przeglądarka rozpakowuje obrazy w osobnych wątkach. Zwykłe <img> robi to dopiero przy
  // wysyłaniu na kartę graficzną i zatrzymuje stronę na kilka sekund.
  engine._features.forceBitmapOverHTMLImageElement = true;

  let resolution = 1;
  const resize = (): void => {
    const ratio = Math.min(maxPixelRatio, window.devicePixelRatio) * resolution;
    engine.setHardwareScalingLevel(1 / ratio);
    engine.resize();
  };
  resize();

  let resizeNeeded = false;
  const observer = new ResizeObserver(() => {
    resizeNeeded = true;
  });
  observer.observe(canvas);

  const dispose = (): void => {
    observer.disconnect();
    engine.dispose();
  };

  return {
    engine,
    dispose,
    setResolution: (scale) => {
      resolution = scale;
      resizeNeeded = true;
    },
    run: (frame) => {
      engine.runRenderLoop(() => {
        try {
          // Zmiana rozmiaru w tej samej klatce co rysowanie zapobiega migotaniu.
          if (resizeNeeded) {
            resizeNeeded = false;
            resize();
          }
          frame(engine.getDeltaTime() / 1000);
        } catch (error) {
          dispose();
          onError(error);
        }
      });
    },
  };
}
