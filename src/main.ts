import './style.css';
import { startEngine } from './engine.js';
import { describeError, reportRows, type EngineReport, type StartupState } from './status.js';

function requireElement<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Brak elementu ${selector} w index.html.`);
  }
  return element;
}

const canvas = requireElement('#render-canvas', HTMLCanvasElement);
const status = requireElement('#status', HTMLElement);
const details = requireElement('#details', HTMLElement);

function setStatus(state: StartupState, text: string): void {
  status.dataset['state'] = state;
  status.textContent = text;
}

function showReport(report: EngineReport): void {
  setStatus('ready', 'Babylon.js działa.');
  details.replaceChildren(
    ...reportRows(report).flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      return [term, description];
    }),
  );
}

function showError(error: unknown): void {
  console.error(error);
  details.replaceChildren();
  setStatus('error', `Błąd uruchomienia: ${describeError(error)}`);
}

try {
  const dispose = startEngine(canvas, { onReport: showReport, onError: showError });
  import.meta.hot?.dispose(dispose);
} catch (error) {
  showError(error);
}
