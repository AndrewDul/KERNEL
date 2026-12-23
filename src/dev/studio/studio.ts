import './studio.css';
import type { RunningEngine } from '../../engine.js';
import type { Game } from '../../game/game.js';
import type { Quality, ResolutionGovernor } from '../../game/quality.js';
import { hourOf } from '../../game/daytime/worldClock.js';
import { runBenchmark, type PlanName, type Report } from './benchmark.js';
import { FrameMeter } from './frameMeter.js';
import { moveTo, PLACES, ZOOMS } from './places.js';
import { Recorder } from './recorder.js';
import {
  compareReports,
  describeReport,
  exportFile,
  loadReports,
  saveReport,
  sendReport,
} from './results.js';
import {
  applySettings,
  GAME_SETTINGS,
  loadPreset,
  savePreset,
  type Defaults,
  type StudioSettings,
} from './settings.js';
import { villageTools } from './villageTools.js';

const KEY = 'F8';
const REFRESH = 500;
const HOURS = [0, 4, 5, 7, 12, 15, 19.5, 21, 22] as const;
/** Cała doba w dwie minuty. */
const FULL_DAY = (24 * 3600) / 120;

type NumberSetting = {
  [K in keyof StudioSettings]: StudioSettings[K] extends number ? K : never;
}[keyof StudioSettings];
type SwitchSetting = {
  [K in keyof StudioSettings]: StudioSettings[K] extends boolean ? K : never;
}[keyof StudioSettings];

export interface StudioSource {
  running: RunningEngine;
  governor: ResolutionGovernor;
  quality: Quality;
  game: Game;
}

/**
 * Studio graficzne: podgląd kosztów, strojenie obrazu i powtarzalny pomiar. Otwiera je F8, a na
 * telefonie przycisk „GFX”. Nie trafia do wersji dla graczy. Czas jest testowy, a po przeniesieniu
 * Pixa gra przestaje zapisywać postęp, więc zapisy i historia zostają nietknięte.
 */
export class Studio {
  readonly #root = document.createElement('section');
  readonly #facts = document.createElement('pre');
  readonly #output = document.createElement('pre');
  readonly meter: FrameMeter;
  readonly #source: StudioSource;
  /** Historia jakości od początku gry. */
  readonly recorder: Recorder;
  readonly #defaults: Defaults;
  readonly #controls: (() => void)[] = [];
  readonly #events: string[] = [];
  #settings: StudioSettings = { ...GAME_SETTINGS };
  #isCompared = false;
  #isRunning = false;
  #lowestStep = 0;
  #wasSettled = true;
  #step = 0;
  /** Pix stoi tam, gdzie postawiło go studio, więc jego położenia nie wolno zapisać. */
  hasMoved = false;

  constructor(source: StudioSource) {
    this.#source = source;
    this.meter = new FrameMeter(source.running.engine);
    this.meter.watch(source.game.inspect().scene);
    this.meter.isOn = true;
    this.recorder = new Recorder(source, this.meter);
    this.#defaults = {
      samples: source.quality.msaa,
      shadowSize: villageTools()?.light.shadowSize,
    };
    this.#root.className = 'studio';
    this.#root.hidden = true;
    this.#root.append(this.#facts);
    this.#build();
    this.#root.append(this.#output);
    document.body.append(this.#root);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'studio-open';
    open.textContent = 'GFX';
    // Na komputerze wystarcza klawisz, a na telefonie nie ma F8.
    if (!window.matchMedia('(any-pointer: coarse)').matches) {
      open.style.display = 'none';
    }
    open.addEventListener('click', () => {
      this.toggle();
    });
    document.body.append(open);
    window.addEventListener('keydown', (event) => {
      if (event.key === KEY) {
        event.preventDefault();
        this.toggle();
      }
    });
    // Klawisze wpisywane w polach studia nie mogą sterować Pixem.
    this.#root.addEventListener('keydown', (event) => {
      if (event.key !== KEY) {
        event.stopPropagation();
      }
    });
    source.running.engine.onEndFrameObservable.add(() => {
      this.#notice();
    });
    window.setInterval(() => {
      if (!this.#root.hidden) {
        this.#facts.textContent = Object.entries(this.read())
          .map(([name, value]) => `${name.padEnd(17)}${String(value)}`)
          .join('\n');
      }
    }, REFRESH);
  }

  toggle(isOpen = this.#root.hidden === true): void {
    this.#root.hidden = !isOpen;
    this.meter.watch(this.#source.game.inspect().scene);
  }

  /** Zdarzenia, które tłumaczą skoki czasu klatki: wczytania sektorów i stopnie automatu. */
  #notice(): void {
    const { governor } = this.#source;
    this.#lowestStep = Math.max(this.#lowestStep, governor.step);
    if (governor.step !== this.#step) {
      this.#step = governor.step;
      this.#log(`stopień jakości ${String(governor.step)}`);
    }
    const isSettled = villageTools()?.sectors.isSettled ?? true;
    if (isSettled !== this.#wasSettled) {
      this.#wasSettled = isSettled;
      this.#log(isSettled ? 'sektory gotowe' : 'wczytywanie sektorów');
    }
  }

  #log(text: string): void {
    this.recorder.note(text);
    this.#events.push(`${(performance.now() / 1000).toFixed(1)} s ${text}`);
    if (this.#events.length > 4) {
      this.#events.shift();
    }
  }

  /** Te same liczby co w panelu, także dla skryptów pomiarowych. */
  read(): Record<string, string | number | boolean> {
    const { running, governor, quality, game } = this.#source;
    const { engine } = running;
    const { scene, postProcessing, lod } = game.inspect();
    this.meter.watch(scene);
    const { frame, gpu, drawCalls } = this.meter.live();
    const { width, height, samples, hasFxaa, hasOcclusion, scale } = postProcessing.state;
    const canvas = engine.getRenderingCanvas();
    const { textures, texturesMB, heapMB } = this.meter.memory();
    const village = villageTools();
    const facts: Record<string, string | number | boolean> = {
      'klatki/s': Math.round(frame?.fps ?? 0),
      'klatka ms': `${String(frame?.median ?? 0)}, P95 ${String(frame?.p95 ?? 0)}, P99 ${String(frame?.p99 ?? 0)}`,
      'GPU ms': gpu === null ? 'przeglądarka nie mierzy' : gpu.toFixed(2),
      wywołania: drawCalls,
      trójkąty: Math.round(scene.getActiveIndices() / 3),
      siatki: scene.getActiveMeshes().length,
      'tekstury (szac.)': `${String(texturesMB)} MB w ${String(textures)}`,
      'pamięć JS': heapMB === null ? 'brak odczytu' : `${String(heapMB)} MB`,
      profil: quality.profile,
      'obraz świata': `${String(width)}×${String(height)} (${scale.toFixed(2)})`,
      płótno: `${String(engine.getRenderWidth(true))}×${String(engine.getRenderHeight(true))}`,
      'rozmiar CSS': `${String(canvas?.clientWidth ?? 0)}×${String(canvas?.clientHeight ?? 0)}, DPR ${String(window.devicePixelRatio)}`,
      automat: governor.isOn
        ? `stopień ${String(governor.step)}, ${governor.detail}`
        : 'wyłączony',
      wygładzanie: `MSAA ${String(samples)}${hasFxaa ? ' + FXAA' : ''}, SSAO ${hasOcclusion ? 'tak' : 'nie'}`,
      LOD: lod(),
    };
    if (village !== undefined) {
      const { climate, clock, light, mirror } = village;
      facts['cienie'] = `${String(light.shadowSize)}, siatek ${String(light.casterCount)}`;
      facts['odbicia'] = mirror?.isSeen === true ? mirror.size : 'nie rysują się';
      facts['czas świata'] =
        `${format(climate.sky.localTime)} (${clock.mode}), urządzenia ${format(hourOf(new Date()))}`;
    }
    facts['zdarzenia'] = this.#events.join('; ') || 'brak';
    return facts;
  }

  /** Ustawia obraz z konsoli albo skryptu, na przykład `set({ exposure: 1.1 })`. */
  set(change: Partial<StudioSettings>): void {
    Object.assign(this.#settings, change);
    this.#isCompared = false;
    this.#apply(this.#settings);
    for (const refresh of this.#controls) {
      refresh();
    }
  }

  #apply(settings: StudioSettings): void {
    const { governor, game } = this.#source;
    const { postProcessing } = game.inspect();
    applySettings(settings, this.#defaults, postProcessing, villageTools());
    // Ręczna rozdzielczość wyłącza automat, żeby nic nie zmieniało jej po cichu.
    const isManual = settings.scale !== null || settings.detail !== 'full';
    if (isManual) {
      governor.isOn = false;
    }
    game.setDetail(
      isManual ? settings.detail : governor.detail,
      settings.scale ?? governor.scale,
    );
  }

  async benchmark(plan: PlanName): Promise<Report | undefined> {
    const village = villageTools();
    if (village === undefined || this.#isRunning) {
      this.#output.textContent = 'Pomiar działa we wsi. Otwórz rozdział 2.';
      return undefined;
    }
    this.#isRunning = true;
    this.hasMoved = true;
    const ui = document.querySelector<HTMLElement>('#ui');
    const { scene } = this.#source.game.inspect();
    this.meter.watch(scene);
    this.meter.isOn = true;
    this.#lowestStep = this.#source.governor.step;
    const wasOpen = !this.#root.hidden;
    this.#root.hidden = true;
    if (ui !== null) {
      ui.style.visibility = 'hidden';
    }
    const status = document.createElement('div');
    status.className = 'studio';
    status.style.width = 'auto';
    document.body.append(status);
    try {
      const report = await runBenchmark({
        tools: village,
        meter: this.meter,
        plan,
        describe: () => this.#describe(),
        lowestStep: () => this.#lowestStep,
        isStopped: () => scene.isDisposed,
        toggleRun: this.#source.game.toggleRun,
        onProgress: (text, part) => {
          status.textContent = `Pomiar ${String(Math.round(part * 100))}%: ${text}`;
        },
      });
      if (report !== undefined) {
        saveReport(report);
        this.#output.textContent = describeReport(report);
        if (import.meta.env.MODE === 'bench') {
          const name = await sendReport(report);
          this.#output.textContent += name?.startsWith('pomiar-') === true
            ? `\n\nRaport zapisał się na komputerze: ${name}`
            : '\n\nRaport nie dotarł do komputera. Użyj przycisku „Zapisz raport”.';
        }
      }
      return report;
    } finally {
      this.#isRunning = false;
      status.remove();
      if (ui !== null) {
        ui.style.visibility = '';
      }
      village.clock.release();
      this.toggle(wasOpen || this.#output.textContent !== '');
      this.#output.scrollIntoView();
    }
  }

  #describe(): Pick<Report, 'device' | 'image'> {
    const { running, quality, governor, game } = this.#source;
    const { engine } = running;
    const { width, height, samples } = game.inspect().postProcessing.state;
    return {
      device: {
        browser: navigator.userAgent,
        renderer: engine.getGlInfo().renderer,
        touch: navigator.maxTouchPoints > 0,
        screen: `${String(window.innerWidth)}×${String(window.innerHeight)}`,
        pixelRatio: window.devicePixelRatio,
        gpuTimer: this.meter.hasGpuTimer,
      },
      image: {
        profile: quality.profile,
        adaptive: governor.isOn,
        canvas: `${String(engine.getRenderWidth(true))}×${String(engine.getRenderHeight(true))}`,
        world: `${String(width)}×${String(height)}`,
        samples,
        lowestStep: this.#lowestStep,
      },
    };
  }

  #build(): void {
    this.#buildBenchmark();
    this.#buildImage();
    const village = villageTools();
    if (village === undefined) {
      return;
    }
    const world = this.#section('Roślinność i świat');
    this.#slider(world, 'Kępy liści', 'leaves', 0.2, 1.5);
    this.#slider(world, 'Trawa', 'grass', 0, 1);
    this.#slider(world, 'Kwiaty', 'flowers', 0, 1);
    this.#slider(world, 'Światło w liściach', 'foliage', 0, 1.5);
    this.#slider(world, 'Wiatr', 'wind', 0, 1.5);
    this.#choice(world, 'Wariant LOD', 'lod', [null, 0, 1, 2]);
    this.#switch(world, 'Odbicia w wodzie', 'reflections');
    this.#switch(world, 'Siatka trójkątów', 'wireframe');
    const light = this.#section('Światło i cienie');
    this.#slider(light, 'Słońce', 'sun', 0, 2);
    this.#slider(light, 'Światło nieba', 'ambient', 0, 2);
    this.#switch(light, 'Cienie', 'shadows');
    this.#choice(light, 'Mapa cieni', 'shadowSize', [null, 1024, 1536, 2048, 3072, 4096]);
    this.#slider(light, 'Zasięg cieni', 'shadowReach', 0.5, 2);
    const { clock } = village;
    const time = this.#section('Pora dnia');
    for (const hour of HOURS) {
      this.#button(time, format(hour), () => {
        clock.hold(hour);
      });
    }
    for (const [label, speed] of [
      ['Zatrzymaj', 0],
      ['×1', 1],
      ['×60', 60],
      ['×600', 600],
      ['Doba w 2 min', FULL_DAY],
    ] as const) {
      this.#button(time, label, () => {
        clock.setSpeed(speed);
      });
    }
    this.#button(time, 'Pierwszy wschód', () => {
      clock.replayDawn();
    });
    this.#button(time, 'Zegar gry', () => {
      clock.release();
    });
    const shots = this.#section('Ujęcia');
    for (const place of PLACES) {
      const row = document.createElement('div');
      row.textContent = `${place.label} `;
      for (const [label, zoom] of Object.entries(ZOOMS)) {
        this.#button(row, label, () => {
          this.hasMoved = true;
          void moveTo(village, place, zoom);
        });
      }
      shots.append(row);
    }
  }

  #buildBenchmark(): void {
    const section = this.#section('Pomiar', true);
    for (const plan of ['szybki', 'pełny'] as const) {
      this.#button(section, `Pomiar ${plan}`, () => {
        void this.benchmark(plan);
      });
    }
    this.#button(section, 'Zapisz raport', () => {
      const report = loadReports().at(-1);
      if (report === undefined) {
        this.#output.textContent = 'Nie ma jeszcze żadnego wyniku.';
        return;
      }
      const text = JSON.stringify(report, null, 1);
      const day = report.date.slice(0, 16).replaceAll(':', '-');
      this.#save(
        `kernel-pomiar-${report.image.profile}-${day}.json`,
        new Blob([text], { type: 'application/json' }),
      );
    });
    this.#button(section, 'Porównaj dwa ostatnie', () => {
      const [before, after] = loadReports().slice(-2);
      this.#output.textContent =
        before === undefined || after === undefined
          ? 'Do porównania potrzeba dwóch wyników.'
          : compareReports(before, after);
    });
    this.#button(section, 'Historia jakości', () => {
      this.#output.textContent = this.recorder.describe();
    });
    this.#button(section, 'Zapisz historię', () => {
      const history = this.recorder.read();
      const day = history.date.slice(0, 16).replaceAll(':', '-');
      this.#save(
        `kernel-historia-${history.profile}-${day}.json`,
        new Blob([JSON.stringify(history)], { type: 'application/json' }),
      );
    });
    this.#button(section, 'Zrzut ekranu', () => {
      this.#screenshot();
    });
  }

  #buildImage(): void {
    const section = this.#section('Obraz');
    const buttons: readonly (readonly [string, () => void])[] = [
      [
        'Przed / po',
        () => {
          this.#isCompared = !this.#isCompared;
          this.#apply(this.#isCompared ? { ...GAME_SETTINGS } : this.#settings);
        },
      ],
      [
        'Zapisz ustawienia',
        () => {
          savePreset(this.#settings);
        },
      ],
      [
        'Wczytaj',
        () => {
          this.set(loadPreset() ?? GAME_SETTINGS);
        },
      ],
      [
        'Obraz gry',
        () => {
          this.set(GAME_SETTINGS);
        },
      ],
    ];
    for (const [label, action] of buttons) {
      this.#button(section, label, action);
    }
    const { governor, game } = this.#source;
    const adaptive = document.createElement('input');
    adaptive.type = 'checkbox';
    adaptive.addEventListener('change', () => {
      governor.isOn = adaptive.checked;
      game.setDetail(governor.detail, governor.scale);
    });
    this.#row(section, 'Automat jakości', adaptive, () => {
      adaptive.checked = governor.isOn;
      return '';
    });
    this.#choice(section, 'Rozdzielczość', 'scale', [null, 0.5, 0.62, 0.75, 0.9, 1]);
    this.#choice(section, 'Efekty', 'detail', ['full', 'clean', 'light']);
    this.#choice(section, 'MSAA', 'samples', [null, 1, 2, 4, 8]);
    this.#switch(section, 'FXAA', 'fxaa');
    this.#slider(section, 'Ekspozycja', 'exposure', 0.4, 2);
    this.#slider(section, 'Kontrast', 'contrast', -0.4, 0.4);
    this.#slider(section, 'Nasycenie', 'saturation', -50, 50, 1);
    this.#slider(section, 'Poświata', 'bloom', 0, 3);
  }

  #screenshot(): void {
    const { engine } = this.#source.running;
    // Płótno pokazuje obraz tylko do końca klatki, w której powstał.
    engine.onEndFrameObservable.addOnce(() => {
      engine.getRenderingCanvas()?.toBlob((image) => {
        if (image !== null) {
          this.#save(`kernel-${String(Date.now())}.png`, image);
        }
      });
    });
  }

  #save(name: string, content: Blob): void {
    exportFile(name, content).catch((error: unknown) => {
      this.#output.textContent = `Nie udało się zapisać pliku: ${String(error)}`;
    });
  }

  #section(title: string, isOpen = false): HTMLElement {
    const section = document.createElement('details');
    section.open = isOpen;
    const summary = document.createElement('summary');
    summary.textContent = title;
    section.append(summary);
    this.#root.append(section);
    return section;
  }

  #button(parent: HTMLElement, label: string, onClick: () => void): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      onClick();
      button.blur();
    });
    parent.append(button);
  }

  #row(
    parent: HTMLElement,
    label: string,
    control: HTMLElement,
    refresh: () => string,
  ): void {
    const row = document.createElement('label');
    const value = document.createElement('span');
    const name = document.createElement('span');
    name.textContent = label;
    row.append(name, control, value);
    parent.append(row);
    const show = (): void => {
      value.textContent = refresh();
    };
    this.#controls.push(show);
    show();
  }

  #slider(
    parent: HTMLElement,
    label: string,
    key: NumberSetting,
    min: number,
    max: number,
    step = 0.01,
  ): void {
    const input = document.createElement('input');
    Object.assign(input, {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
    });
    input.addEventListener('input', () => {
      this.set({ [key]: Number(input.value) });
    });
    this.#row(parent, label, input, () => {
      input.value = String(this.#settings[key]);
      return String(this.#settings[key]);
    });
  }

  #switch(parent: HTMLElement, label: string, key: SwitchSetting): void {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => {
      this.set({ [key]: input.checked });
    });
    this.#row(parent, label, input, () => {
      input.checked = this.#settings[key];
      return '';
    });
  }

  #choice<K extends 'scale' | 'detail' | 'samples' | 'lod' | 'shadowSize'>(
    parent: HTMLElement,
    label: string,
    key: K,
    options: readonly StudioSettings[K][],
  ): void {
    const select = document.createElement('select');
    for (const option of options) {
      const item = document.createElement('option');
      item.textContent = option === null ? 'jak w grze' : String(option);
      select.append(item);
    }
    select.addEventListener('change', () => {
      const chosen = options[select.selectedIndex];
      if (chosen !== undefined) {
        this.set({ [key]: chosen });
      }
    });
    this.#row(parent, label, select, () => {
      select.selectedIndex = Math.max(0, options.indexOf(this.#settings[key]));
      return '';
    });
  }
}

function format(hour: number): string {
  const minutes = Math.round(hour * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
