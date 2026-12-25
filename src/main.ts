import './style.css';
import './ui/hud.css';
import './ui/holoPane.css';
import './ui/kernel.css';
import './ui/bag.css';
import './ui/work.css';
import './ui/village.css';
import './ui/arcade.css';
import { startEngine } from './engine.js';
import type { Game } from './game/game.js';
import {
  loadDynamic,
  loadFrameLimit,
  loadQuality,
  loadResolution,
  loadStep,
  ResolutionGovernor,
  saveDynamic,
  saveFrameLimit,
  saveQuality,
  saveResolution,
  saveStep,
  targetFor,
} from './game/quality.js';
import { newStory } from './game/story/state.js';
import { clearChapter, loadChapter } from './game/chapter.js';
import { clearVillage } from './game/village/save.js';
import { chooseWorld, isDirectStart } from './game/worlds.js';
import { loadLanguage, t } from './i18n/index.js';
import { describeError } from './status.js';
import { translate } from './ui/dom.js';
import { GameInterface, type Screen } from './ui/gameInterface.js';
import { playIntro } from './ui/intro.js';
import { MotionSetting } from './ui/motion.js';
import { UiStage } from './ui/stage/uiStage.js';
import { launch, mayReload, takeLaunch } from './launch.js';

function requireElement<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Brak elementu ${selector} w index.html.`);
  }
  return element;
}

const canvas = requireElement('#render-canvas', HTMLCanvasElement);
const overlay = requireElement('#overlay', HTMLElement);
const status = requireElement('#status', HTMLElement);
const progress = requireElement('#progress', HTMLProgressElement);
const root = requireElement('#ui', HTMLElement);

function showError(error: unknown): void {
  console.error(error);
  overlay.hidden = false;
  root.hidden = true;
  progress.hidden = true;
  status.dataset['state'] = 'error';
  status.textContent = t('app.error', { text: describeError(error) });
}

async function start(): Promise<void> {
  loadLanguage();
  translate(status, () => {
    status.textContent = t('app.loading');
    progress.setAttribute('aria-label', t('app.progress'));
  });

  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('postacie')) {
    const { openCharacterViewer } = await import('./dev/characterViewer.js');
    await openCharacterViewer(canvas);
    overlay.hidden = true;
    root.hidden = true;
    return;
  }
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('odzysk')) {
    const { openSalvageViewer } = await import('./dev/salvageViewer.js');
    await openSalvageViewer(canvas);
    overlay.hidden = true;
    root.hidden = true;
    return;
  }
  const quality = loadQuality();
  const requested = takeLaunch();
  const { search, hostname } = window.location;
  const isDirect = isDirectStart(search, hostname);
  if (requested === 'new' && !isDirect) {
    // Nowa gra zaczyna się od The Bin, także z menu we wsi.
    clearChapter();
    clearVillage();
  }
  const chapter = chooseWorld(search, hostname, loadChapter());
  const launched = requested === 'menu' && isDirect ? 'continue' : requested;
  if (launched === 'new') {
    chapter.clearState();
  }
  root.dataset['world'] = chapter.id;
  const saved = chapter.loadState();
  const state = saved ?? newStory();
  const motion = new MotionSetting();

  const running = startEngine(canvas, quality.pixelRatio, showError, () => {
    recover();
  });
  /** Zanim powstanie zapis i menu, wystarczy wczytać stronę od nowa. */
  let recover = (): void => {
    launch(launched);
  };
  const governor = new ResolutionGovernor(quality.targetFps, loadStep(quality), quality.guard);
  governor.isOn = loadDynamic();
  /** Ręcznie wybrana rozdzielczość i limit klatek mają pierwszeństwo przed strażnikiem. */
  const applyPreferences = (): void => {
    const resolution = loadResolution();
    governor.fixedScale = resolution === 'auto' ? undefined : resolution;
    const limit = loadFrameLimit(quality);
    running.engine.maxFPS = limit === 'display' ? undefined : limit;
    governor.targetFps = targetFor(quality, limit);
  };
  applyPreferences();
  const stage = new UiStage(running.engine, canvas, quality);
  let game: Game | undefined;
  /** Studio graficzne przestawia Pixa, więc wtedy gra nie zapisuje postępu. */
  let isSandbox = (): boolean => false;
  let screen: Screen | undefined;
  const ui = new GameInterface(root, state, {
    quality: quality.profile,
    frameLimit: () => loadFrameLimit(quality),
    world: chapter.id,
    hasProgress: saved !== undefined,
    motion,
    onScreen: (next) => {
      screen = next;
      if (next === undefined) {
        stage.close();
        return;
      }
      game?.pause();
      stage.show(next.view, next.holograms);
      void loadStage();
    },
  });
  /** Bez modeli interfejs działa dalej, dlatego błąd nie zatrzymuje gry. */
  const loadStage = (): Promise<void> =>
    stage.load().catch((error: unknown) => {
      console.error('Nie udało się wczytać modeli interfejsu.', error);
    });

  running.run((elapsed) => {
    // Rysuje się zawsze jedna scena: interfejs albo świat.
    if (screen !== undefined) {
      stage.update(elapsed, motion.isReduced);
    } else if (game !== undefined) {
      if (governor.update(elapsed, running.busy)) {
        game.setDetail(governor.detail, governor.scale);
        saveStep(quality, governor.step);
      }
      game.update(elapsed);
    }
  });

  const openWorld = async (): Promise<void> => {
    const create = await chapter.load();
    const created = await create(running.engine, canvas, quality, state, ui, (fraction) => {
      progress.value = fraction;
    });
    game = created;
    created.setDetail(governor.detail, governor.scale);
    if (import.meta.env.DEV || import.meta.env.MODE === 'bench') {
      const { Studio } = await import('./dev/studio/studio.js');
      const studio = new Studio({ running, governor, quality, game: created });
      isSandbox = () => studio.hasMoved;
      Object.assign(window, { kernelStudio: studio });
    }
    if (screen !== undefined) {
      created.pause();
    }
  };
  let world: Promise<void> | undefined;
  /** Wczytuje świat tylko raz. W menu dzieje się to w tle. */
  const loadWorld = (): Promise<void> => {
    world ??= openWorld();
    return world;
  };
  const save = (): void => {
    if (ui.hasStarted && !isSandbox()) {
      game?.save();
    }
  };
  /** Zamyka menu i czeka z ekranem wczytywania, aż świat będzie gotowy. */
  const enter = async (withIntro: boolean): Promise<void> => {
    overlay.hidden = game !== undefined;
    ui.menu.close();
    // Ekwipunek ma własnego Pixa. Wczytany teraz, nie zatrzymuje pierwszych sekund gry.
    await Promise.all([loadWorld(), loadStage()]);
    const intro = withIntro ? playIntro(root) : undefined;
    overlay.hidden = true;
    await intro;
    ui.play();
  };
  ui.actions = {
    toggleRun: () => game?.toggleRun(),
    dash: () => game?.dash(),
    useBattery: () => game?.useBattery(),
    useEmp: () => game?.useEmp?.(),
    switchEmp: () => game?.switchEmp?.(),
    toggleOwl: () => game?.toggleOwl?.(),
    resetCamera: () => game?.resetCamera(),
    save,
    newGame: () => {
      // Świat już pamięta postęp, więc nowa gra wczytuje się od początku.
      if (saved !== undefined || ui.hasStarted) {
        launch('new');
      } else {
        enter(true).catch(showError);
      }
    },
    continueGame: () => {
      enter(false).catch(showError);
    },
    setDynamic: (isOn) => {
      saveDynamic(isOn);
      governor.isOn = isOn;
      saveStep(quality, governor.step);
      game?.setDetail(governor.detail, governor.scale);
    },
    setResolution: (resolution) => {
      saveResolution(resolution);
      applyPreferences();
      game?.setDetail(governor.detail, governor.scale);
    },
    setFrameLimit: (limit) => {
      saveFrameLimit(limit);
      applyPreferences();
    },
    setQuality: (name) => {
      saveQuality(name);
      save();
      // Poziomy różnią się plikiem mapy, dlatego gra wczytuje się od nowa.
      launch(ui.hasStarted ? 'continue' : 'menu');
    },
  };
  recover = (): void => {
    save();
    if (mayReload()) {
      launch(ui.hasStarted ? 'continue' : 'menu');
    } else {
      showError(new Error(t('app.lost')));
    }
  };
  window.addEventListener('pagehide', save);

  if (launched === 'menu') {
    ui.menu.open();
    overlay.hidden = true;
    await loadStage();
    await loadWorld();
  } else {
    await enter(launched === 'new' && !isDirect);
    if (launched === 'arrive') {
      game?.arrive?.();
    }
  }
}

start().catch(showError);
