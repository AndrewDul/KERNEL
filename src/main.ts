import './style.css';
import { startEngine } from './engine.js';
import { createGame, type Game } from './game/game.js';
import { loadQuality, ResolutionGovernor, saveQuality } from './game/quality.js';
import { clearStory, loadStory, newStory } from './game/story/state.js';
import { loadLanguage, t } from './i18n/index.js';
import { describeError } from './status.js';
import { GameInterface } from './ui/gameInterface.js';
import { playIntro } from './ui/intro.js';
import { takeLaunch, launch } from './launch.js';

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
  status.textContent = t('app.loading');
  progress.setAttribute('aria-label', t('app.progress'));

  const quality = loadQuality();
  const launched = takeLaunch();
  if (launched === 'new') {
    clearStory();
  }
  const saved = loadStory();
  const state = saved ?? newStory();
  const ui = new GameInterface(root, state, {
    quality: quality.name,
    hasProgress: saved !== undefined,
  });

  const running = startEngine(canvas, quality.pixelRatio, showError);
  let game: Game;
  try {
    game = await createGame(running.engine, canvas, quality, state, ui, (fraction) => {
      progress.value = fraction;
    });
  } catch (error) {
    running.dispose();
    throw error;
  }
  const save = (): void => {
    if (ui.hasStarted) {
      game.save();
    }
  };
  const begin = async (): Promise<void> => {
    ui.menu.close();
    await playIntro(root);
    ui.play();
  };
  ui.actions = {
    toggleRun: game.toggleRun,
    save,
    newGame: () => {
      // Świat już pamięta postęp, więc nowa gra wczytuje się od początku.
      if (saved !== undefined || ui.hasStarted) {
        launch('new');
      } else {
        begin().catch(showError);
      }
    },
    setQuality: (name) => {
      saveQuality(name);
      save();
      // Poziomy różnią się plikiem mapy, dlatego gra wczytuje się od nowa.
      launch(ui.hasStarted ? 'continue' : 'menu');
    },
  };
  window.addEventListener('pagehide', save);

  const governor = new ResolutionGovernor(quality.targetFps);
  running.run((elapsed) => {
    if (governor.update(elapsed)) {
      running.setResolution(governor.scale);
    }
    game.update(elapsed);
  });
  if (launched === 'new') {
    const intro = begin();
    overlay.hidden = true;
    await intro;
  } else {
    overlay.hidden = true;
    if (launched === 'continue') {
      ui.play();
    } else {
      ui.menu.open('main');
    }
  }
}

start().catch(showError);
