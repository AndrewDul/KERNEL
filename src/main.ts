import './style.css';
import { startEngine } from './engine.js';
import { createGame, type Game } from './game/game.js';
import { loadQuality, QUALITY, ResolutionGovernor, saveQuality } from './game/quality.js';
import { describeError } from './status.js';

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
const help = requireElement('#help', HTMLElement);
const settings = requireElement('#settings', HTMLElement);
const qualitySelect = requireElement('#quality', HTMLSelectElement);

function showError(error: unknown): void {
  console.error(error);
  overlay.hidden = false;
  help.hidden = true;
  settings.hidden = true;
  progress.hidden = true;
  status.dataset['state'] = 'error';
  status.textContent = `Błąd: ${describeError(error)}`;
}

async function start(): Promise<void> {
  const quality = loadQuality();
  for (const { name, label } of Object.values(QUALITY)) {
    qualitySelect.add(new Option(label, name, false, name === quality.name));
  }
  qualitySelect.addEventListener('change', () => {
    const chosen = Object.values(QUALITY).find(({ name }) => name === qualitySelect.value);
    if (chosen !== undefined) {
      saveQuality(chosen.name);
      // Poziomy różnią się plikiem mapy, dlatego gra wczytuje się od nowa.
      window.location.reload();
    }
  });

  const running = startEngine(canvas, quality.pixelRatio, showError);
  let game: Game;
  try {
    game = await createGame(running.engine, canvas, quality, (fraction) => {
      progress.value = fraction;
    });
  } catch (error) {
    running.dispose();
    throw error;
  }
  const governor = new ResolutionGovernor(quality.targetFps);
  running.run((elapsed) => {
    if (governor.update(elapsed)) {
      running.setResolution(governor.scale);
    }
    game.update(elapsed);
  });
  overlay.hidden = true;
  help.hidden = false;
  settings.hidden = false;
}

start().catch(showError);
