import { Engine } from '@babylonjs/core/Engines/engine.js';

export interface RunningEngine {
  engine: Engine;
  /** Praca JavaScriptu w ostatniej klatce, w sekundach. */
  readonly busy: number;
  /** Uruchamia pętlę. `frame` dostaje czas od poprzedniej klatki w sekundach. */
  run: (frame: (elapsed: number) => void) => void;
  dispose: () => void;
}

/** Uruchamia Babylon.js na płótnie. `maxPixelRatio` ogranicza gęstość pikseli obrazu. */
export function startEngine(
  canvas: HTMLCanvasElement,
  maxPixelRatio: number,
  onError: (error: unknown) => void,
  onLost?: () => void,
): RunningEngine {
  // Wygładzaniem krawędzi zajmuje się obróbka obrazu, więc płótno go nie potrzebuje.
  const engine = new Engine(canvas, false, {
    alpha: false,
    powerPreference: 'high-performance',
    stencil: true,
    // Wieś wysyła tekstury prosto na kartę, więc silnik i tak nie umie ich odtworzyć. Bez kopii na
    // zapas gra zajmuje mniej pamięci, a po utracie karty wczytuje się od zapisu.
    doNotHandleContextLost: true,
  });

  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new Error('Przeglądarka nie udostępnia WebGL 2.');
  }

  // Przeglądarka rozpakowuje obrazy w osobnych wątkach. Zwykłe <img> robi to dopiero przy
  // wysyłaniu na kartę graficzną i zatrzymuje stronę na kilka sekund.
  engine._features.forceBitmapOverHTMLImageElement = true;

  // Płótno ma stałą gęstość. Rozdzielczość samego świata zmienia obróbka obrazu, więc napisy
  // i interfejs zostają ostre, a przeglądarka niczego nie rozciąga.
  const resize = (): void => {
    const ratio = Math.min(maxPixelRatio, window.devicePixelRatio);
    engine.setHardwareScalingLevel(1 / ratio);
    engine.resize();
  };
  resize();

  // Telefon odbiera kartę graficzną, gdy brakuje pamięci albo gra długo leży w tle.
  const lost = (event: Event): void => {
    event.preventDefault();
    engine.stopRenderLoop();
    onLost?.();
  };
  canvas.addEventListener('webglcontextlost', lost);

  let resizeNeeded = false;
  const observer = new ResizeObserver(() => {
    resizeNeeded = true;
  });
  observer.observe(canvas);

  const dispose = (): void => {
    observer.disconnect();
    canvas.removeEventListener('webglcontextlost', lost);
    engine.dispose();
  };

  let busy = 0;
  return {
    engine,
    get busy() {
      return busy;
    },
    dispose,
    run: (frame) => {
      engine.runRenderLoop(() => {
        const started = performance.now();
        try {
          // Zmiana rozmiaru w tej samej klatce co rysowanie zapobiega migotaniu.
          if (resizeNeeded) {
            resizeNeeded = false;
            resize();
          }
          frame(engine.getDeltaTime() / 1000);
          busy = (performance.now() - started) / 1000;
        } catch (error) {
          dispose();
          onError(error);
        }
      });
    },
  };
}
