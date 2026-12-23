/// <reference types="node" />
/**
 * Robi plansze kontrolne postaci w tych samych warunkach co zdjęcia zatwierdzone:
 *
 *   node tools/characters/studio.ts wspolne_studio kontrola_echo
 *   node tools/characters/studio.ts wszystkie do=D:/folder
 *   node tools/characters/studio.ts wspolne_gra barwy=gra    # barwy dzisiejszej wsi
 *
 * Uruchamia własny serwer i przeglądarkę bez okna, otwiera podgląd `?postacie` i zapisuje PNG
 * oraz `ustawienia.json` z wartościami odczytanymi ze sceny. Nie zapisuje niczego do folderów
 * z zatwierdzonymi obrazami. Kształt ujęć opisuje src/dev/characterShots.ts.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = path.join(import.meta.dirname, '../..');
const SOURCES = path.join(ROOT, '../KERNEL_3D_zrodla/postacie');
/** Obrazy zatwierdzone przez reżysera artystycznego i ich kopie. */
const PROTECTED = [
  path.join(SOURCES, 'rendery'),
  path.join(SOURCES, 'kontrola'),
  path.join(ROOT, 'docs/art/references'),
];
const PORT = 5190;
const DEBUG_PORT = 9344;
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const PATIENCE = 180_000;

const options = new Map<string, string>();
const wanted: string[] = [];
for (const argument of process.argv.slice(2)) {
  const at = argument.indexOf('=');
  if (at < 0) {
    wanted.push(argument);
  } else {
    options.set(argument.slice(0, at), argument.slice(at + 1));
  }
}
const colours = options.get('barwy') ?? 'zatwierdzone';
const stamp = new Date().toISOString().slice(0, 16).replaceAll(':', '-');
const target = path.resolve(options.get('do') ?? path.join(SOURCES, 'porownanie', stamp));
for (const folder of PROTECTED) {
  const inside = path.relative(folder, target);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new Error(`${folder} zawiera zatwierdzone obrazy. Podaj inny folder w do=…`);
  }
}
const browser = options.get('przegladarka') ?? BROWSERS.find((file) => existsSync(file));
if (browser === undefined) {
  throw new Error('Nie ma Chrome ani Edge. Podaj program w przegladarka=…');
}
if (wanted.length === 0) {
  throw new Error('Podaj nazwy plansz albo „wszystkie”.');
}

interface Reply {
  id?: number;
  error?: { message: string };
  result?: {
    result?: { value?: unknown };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  };
}

/** Połączenie z kartą przeglądarki. Wyrażenia wykonują się na stronie gry. */
class Page {
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, (reply: Reply) => void>();
  #next = 1;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const reply = JSON.parse(String(data)) as Reply;
      if (reply.id !== undefined) {
        this.#waiting.get(reply.id)?.(reply);
        this.#waiting.delete(reply.id);
      }
    });
  }

  static async open(): Promise<Page> {
    const until = Date.now() + 20_000;
    for (;;) {
      try {
        const answer = await fetch(`http://127.0.0.1:${String(DEBUG_PORT)}/json/list`);
        const tabs = (await answer.json()) as { type: string; webSocketDebuggerUrl: string }[];
        const tab = tabs.find(({ type }) => type === 'page');
        if (tab !== undefined) {
          const socket = new WebSocket(tab.webSocketDebuggerUrl);
          await new Promise((resolve, reject) => {
            socket.addEventListener('open', resolve);
            socket.addEventListener('error', reject);
          });
          return new Page(socket);
        }
      } catch (error) {
        if (Date.now() > until) {
          throw error;
        }
      }
      if (Date.now() > until) {
        throw new Error('Przeglądarka nie otworzyła karty.');
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  async run<T>(expression: string): Promise<T> {
    const id = this.#next++;
    const reply = await new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Strona nie odpowiedziała na czas.'));
      }, PATIENCE);
      this.#waiting.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      this.#socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
    });
    const failure = reply.result?.exceptionDetails;
    if (reply.error !== undefined || failure !== undefined) {
      throw new Error(
        reply.error?.message ?? failure?.exception?.description ?? failure?.text ?? '',
      );
    }
    return reply.result?.result?.value as T;
  }
}

/** Kod strony. Podgląd postaci udostępnia `kernelViewer`, a ujęcia ładują się jako moduł. */
const READY = `(async () => {
  for (let i = 0; i < 300 && !window.kernelViewer; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!window.kernelViewer) { throw new Error('Podgląd postaci się nie otworzył.'); }
  window.kernelShots = await import('/KERNEL/src/dev/characterShots.ts');
  return Object.keys(window.kernelShots.BOARDS);
})()`;

/** Strona może się jeszcze przeładować, gdy serwer pierwszy raz przygotowuje biblioteki. */
async function open(page: Page): Promise<string[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.run<string[]>(READY);
    } catch (error) {
      if (attempt === 4 || !/context|imported module/iu.test(String(error))) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

const shoot = (name: string): string => `(async () => {
  // Mrugnięcie wypada losowo i potrafiło zamknąć oczy na zdjęciu twarzy.
  for (const actor of window.kernelViewer.actors.values()) { actor.blinking.isOn = false; }
  const { columns, width, height, shots } = window.kernelShots.BOARDS[${JSON.stringify(name)}];
  const picture = await window.kernelViewer.sheet(columns, width, height, shots);
  const bytes = new Uint8Array(await picture.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(text);
})()`;

/** Prawdziwe wartości ze sceny w ustawieniach wspólnego zdjęcia. */
const SETTINGS = `(async () => {
  const { BOARDS } = window.kernelShots;
  const viewer = window.kernelViewer;
  const [[, change]] = BOARDS.wspolne_studio.shots;
  await viewer.photo(2000, 900, change);
  const { scene, engine } = viewer;
  const camera = scene.activeCamera;
  const list = (v) => v?.asArray?.();
  return {
    barwy: new URLSearchParams(location.search).get('barwy'),
    silnik: engine.description,
    karta: engine.getGlInfo().renderer,
    kamera: {
      tryb: camera.mode === 1 ? 'ortogonalna' : 'perspektywiczna',
      polozenie: list(camera.position), cel: list(camera.getTarget()),
      kadr: [camera.orthoLeft, camera.orthoRight, camera.orthoBottom, camera.orthoTop],
    },
    swiatla: scene.lights.map((light) => ({
      nazwa: light.name, typ: light.getClassName(), sila: light.intensity,
      kolor: list(light.diffuse), odSpodu: list(light.groundColor), kierunek: list(light.direction),
      cienie: (() => {
        const shadows = light.getShadowGenerator?.();
        return shadows ? {
          mapa: shadows.getShadowMap().getSize(), ciemnosc: shadows.darkness, bias: shadows.bias,
          normalBias: shadows.normalBias, filtr: shadows.filter, jakosc: shadows.filteringQuality,
          obszar: [light.orthoLeft, light.orthoRight, light.orthoBottom, light.orthoTop],
        } : undefined;
      })(),
    })),
    otoczenie: { nazwa: scene.environmentTexture?.name, sila: scene.environmentIntensity },
    tlo: list(scene.clearColor),
    obrobka: camera._postProcesses.filter(Boolean).map((p) => [p.name, p.width, p.height, p.samples]),
  };
})()`;

const temporary = await mkdtemp(path.join(tmpdir(), 'kernel-studio-'));
const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  // Osobna pamięć podręczna, żeby nie przeszkadzać działającemu `npm run dev`.
  cacheDir: path.join(temporary, 'vite'),
  server: { port: PORT, strictPort: true, hmr: false, watch: null },
});
await server.listen();
const child = spawn(
  browser,
  [
    '--headless=new',
    `--remote-debugging-port=${String(DEBUG_PORT)}`,
    `--user-data-dir=${path.join(temporary, 'profil')}`,
    '--use-angle=d3d11',
    '--force_high_performance_gpu',
    '--force-device-scale-factor=1',
    '--window-size=1600,1000',
    '--no-first-run',
    `http://localhost:${String(PORT)}/KERNEL/?postacie&grafika=high&barwy=${colours}`,
  ],
  { stdio: 'ignore' },
);
try {
  const page = await Page.open();
  const known = await open(page);
  const names = wanted.includes('wszystkie') ? known : wanted;
  for (const name of names) {
    if (!known.includes(name)) {
      throw new Error(`Nie ma planszy ${name}. Są: ${known.join(', ')}.`);
    }
  }
  await mkdir(target, { recursive: true });
  for (const name of names) {
    const started = Date.now();
    const picture = await page.run<string>(shoot(name));
    await writeFile(path.join(target, `${name}.png`), Buffer.from(picture, 'base64'));
    console.log(name, `${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
  const settings = await page.run<unknown>(SETTINGS);
  await writeFile(
    path.join(target, 'ustawienia.json'),
    `${JSON.stringify(settings, null, 1)}\n`,
  );
  console.log('Zapisano w', target);
} finally {
  child.kill();
  await new Promise((resolve) => {
    child.once('exit', resolve);
    setTimeout(resolve, 5000);
  });
  await server.close();
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(
    () => {
      console.warn('Został folder tymczasowy', temporary);
    },
  );
}
