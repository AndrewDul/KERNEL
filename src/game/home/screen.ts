import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { t, type TextKey } from '../../i18n/index.js';
import type { Vec2 } from '../movement.js';

const WIDTH = 512;
const HEIGHT = 384;
/** Obraz odświeża się 12 razy na sekundę, i to tylko wtedy, gdy ekran jest w kadrze. */
const REFRESH = 1 / 12;
const LINE = 26;
const FONT = '600 19px Consolas, Menlo, "DejaVu Sans Mono", monospace';

export type ScreenMode = 'idle' | 'typing' | 'map' | 'file' | 'report';

/** Wynik diagnostyki albo postęp wgrywania. */
export interface ScreenReport {
  title: string;
  rows: readonly { text: string; isOk: boolean }[];
  /** Od 0 do 1. Bez niego paska nie ma. */
  progress?: number;
}

/** Postać pokazywana jako punkt na mapie. */
export interface Blip extends Vec2 {
  kind: 'pix' | 'mol' | 'cat' | 'medusa' | 'goal';
}

interface Line {
  key: TextKey;
  /** Wiersz wpisywany klawiszami. Pozostałe komputer wypisuje sam. */
  isTyped: boolean;
}

const typed = (key: TextKey): Line => ({ key, isTyped: true });
const printed = (key: TextKey): Line => ({ key, isTyped: false });

const PIX_LINES: readonly Line[] = [
  typed('screen.pix1'),
  printed('screen.pix2'),
  typed('screen.pix3'),
  printed('screen.pix4'),
  typed('screen.pix5'),
  printed('screen.pix6'),
  typed('screen.pix7'),
  printed('screen.pix8'),
];
const MOL_LINES: readonly Line[] = [
  typed('screen.mol1'),
  printed('screen.mol2'),
  typed('screen.mol3'),
  typed('screen.mol4'),
  typed('screen.mol5'),
  printed('screen.mol6'),
];

const BLIP_COLORS: Readonly<Record<Blip['kind'], string>> = {
  pix: '#ffffff',
  mol: '#ffc46b',
  cat: '#ff8ad8',
  medusa: '#ff5a4a',
  goal: '#fff36b',
};

/** Żywy obraz na monitorze: ekran czuwania, pisany tekst, mapa Kosza i stary plik. */
export class Screen {
  readonly texture: DynamicTexture;
  /** Punkty na mapie. Pobierane tylko podczas rysowania mapy. */
  blips: () => readonly Blip[] = () => [];
  /** Obrys podłogi mapy w metrach, narysowany raz na osobnym płótnie. */
  #plan: HTMLCanvasElement | undefined;
  #mode: ScreenMode = 'idle';
  #isRestored = false;
  #report: ScreenReport = { title: '', rows: [] };
  #author: 'pix' | 'mol' = 'pix';
  #line = 0;
  #letters = 0;
  #shown: string[] = [];
  #time = 0;
  #sinceMode = 0;
  #pending = 0;

  constructor(scene: Scene) {
    this.texture = new DynamicTexture('CRT', { width: WIDTH, height: HEIGHT }, scene, true);
    this.#draw();
  }

  get mode(): ScreenMode {
    return this.#mode;
  }

  show(mode: ScreenMode, options: { author?: 'pix' | 'mol'; isRestored?: boolean } = {}): void {
    this.#mode = mode;
    this.#sinceMode = 0;
    this.#isRestored = options.isRestored ?? this.#isRestored;
    if (mode === 'typing') {
      this.#author = options.author ?? 'pix';
      this.#line = 0;
      this.#letters = 0;
      this.#shown = [];
    }
    this.#pending = REFRESH;
  }

  report(report: ScreenReport): void {
    this.#report = report;
    if (this.#mode !== 'report') {
      this.show('report');
    }
  }

  /** Jedno stuknięcie w klawisz dopisuje znak. Na końcu wiersza działa jak Enter. */
  pressKey(): void {
    if (this.#mode !== 'typing') {
      return;
    }
    const lines = this.#author === 'pix' ? PIX_LINES : MOL_LINES;
    const line = lines[this.#line % lines.length];
    if (line === undefined) {
      return;
    }
    const text = t(line.key);
    if (this.#letters < text.length) {
      this.#letters++;
      return;
    }
    this.#shown.push(text);
    this.#letters = 0;
    this.#line++;
    for (
      let next = lines[this.#line % lines.length];
      next?.isTyped === false;
      next = lines[this.#line % lines.length]
    ) {
      this.#shown.push(t(next.key));
      this.#line++;
    }
    this.#shown = this.#shown.slice(-10);
  }

  /** Rysuje obrys podłogi. `isFloor` odpowiada na pytanie o punkt mapy w metrach. */
  setPlan(size: number, isFloor: (x: number, z: number) => boolean): void {
    const canvas = document.createElement('canvas');
    const cells = 160;
    canvas.width = cells;
    canvas.height = cells;
    const context = canvas.getContext('2d');
    if (context === null) {
      return;
    }
    context.fillStyle = '#1d7f74';
    for (let row = 0; row < cells; row++) {
      for (let column = 0; column < cells; column++) {
        const x = ((column + 0.5) / cells - 0.5) * size;
        const z = ((row + 0.5) / cells - 0.5) * size;
        if (isFloor(x, z)) {
          context.fillRect(column, row, 1, 1);
        }
      }
    }
    this.#plan = canvas;
  }

  update(dt: number, isVisible: boolean): void {
    this.#time += dt;
    this.#sinceMode += dt;
    this.#pending += dt;
    if (isVisible && this.#pending >= REFRESH) {
      this.#pending = 0;
      this.#draw();
    }
  }

  #draw(): void {
    const context = this.texture.getContext() as CanvasRenderingContext2D;
    const glow = context.createRadialGradient(256, 180, 40, 256, 192, 330);
    glow.addColorStop(0, '#0c4f4b');
    glow.addColorStop(1, '#031a1e');
    context.fillStyle = glow;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.font = FONT;
    context.textBaseline = 'top';
    context.fillStyle = '#b8fff0';
    if (this.#mode === 'map') {
      this.#drawMap(context);
    } else if (this.#mode === 'file') {
      this.#drawFile(context);
    } else if (this.#mode === 'report') {
      this.#drawReport(context);
    } else {
      this.#drawText(context);
    }
    // Linie kineskopu i powoli schodzący jaśniejszy pas.
    context.fillStyle = 'rgb(0 10 14 / 30%)';
    for (let y = 0; y < HEIGHT; y += 4) {
      context.fillRect(0, y, WIDTH, 1.5);
    }
    context.fillStyle = 'rgb(150 255 235 / 5%)';
    context.fillRect(0, ((this.#time * 60) % (HEIGHT + 80)) - 80, WIDTH, 80);
    // Siatka z pliku glTF ma początek UV w lewym górnym rogu, więc obraz się nie odwraca.
    this.texture.update(false);
  }

  #drawText(context: CanvasRenderingContext2D): void {
    context.fillText(t('screen.os'), 34, 30);
    context.fillRect(34, 56, 440, 2);
    const cursor = this.#time % 1 < 0.55 ? '█' : '';
    if (this.#mode === 'idle') {
      const boot = [t('screen.boot1'), t('screen.boot2'), t('screen.boot3')];
      const count = Math.min(boot.length, Math.floor(this.#sinceMode * 2) + 1);
      for (const [index, line] of boot.slice(0, count).entries()) {
        context.fillText(line, 34, 72 + index * LINE);
      }
      context.fillText(`> ${cursor}`, 34, 72 + (count + 0.5) * LINE);
      return;
    }
    const lines = this.#author === 'pix' ? PIX_LINES : MOL_LINES;
    const current = lines[this.#line % lines.length];
    for (const [index, line] of this.#shown.entries()) {
      context.globalAlpha = line.startsWith('>') ? 1 : 0.72;
      context.fillText(line, 34, 72 + index * LINE);
    }
    context.globalAlpha = 1;
    const text = current === undefined ? '' : t(current.key).slice(0, this.#letters);
    context.fillText(text + cursor, 34, 72 + this.#shown.length * LINE);
  }

  #drawMap(context: CanvasRenderingContext2D): void {
    context.fillText(t('screen.map'), 34, 30);
    const side = 316;
    const left = (WIDTH - side) / 2;
    const top = 58;
    if (this.#plan !== undefined) {
      context.imageSmoothingEnabled = false;
      context.drawImage(this.#plan, left, top, side, side);
    }
    const scale = side / 125;
    for (const { x, z, kind } of this.blips()) {
      const isBlinking = (kind === 'pix' || kind === 'goal') && this.#time % 0.8 < 0.25;
      if (isBlinking) {
        continue;
      }
      context.fillStyle = BLIP_COLORS[kind];
      context.beginPath();
      context.arc(
        left + (x + 62.5) * scale,
        top + (z + 62.5) * scale,
        kind === 'cat' ? 4.5 : 6,
        0,
        2 * Math.PI,
      );
      context.fill();
    }
    // Promień radaru obiega mapę.
    const angle = this.#time * 1.6;
    context.strokeStyle = 'rgb(150 255 235 / 45%)';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(left + side / 2, top + side / 2);
    context.lineTo(
      left + side / 2 + (Math.cos(angle) * side) / 2,
      top + side / 2 + (Math.sin(angle) * side) / 2,
    );
    context.stroke();
  }

  #drawReport(context: CanvasRenderingContext2D): void {
    const { title, rows, progress } = this.#report;
    context.fillText(title, 34, 30, 440);
    context.fillRect(34, 56, 440, 2);
    context.font = '600 25px Consolas, Menlo, "DejaVu Sans Mono", monospace';
    const count = Math.min(rows.length, Math.floor(this.#sinceMode * 4) + 1);
    for (const [index, { text, isOk }] of rows.slice(0, count).entries()) {
      const y = 80 + index * 38;
      context.fillStyle = isOk ? '#8ef2dd' : '#ff7a6e';
      context.fillRect(34, y + 4, 18, 18);
      context.fillText(text, 68, y, 400);
    }
    if (progress !== undefined) {
      context.strokeStyle = '#8ef2dd';
      context.lineWidth = 3;
      context.strokeRect(56, 176, 400, 40);
      context.fillStyle = '#8ef2dd';
      // Pasek rośnie skokami, po jednym bloku danych.
      for (let block = 0; block < Math.floor(progress * 16); block++) {
        context.fillRect(64 + block * 24.2, 184, 20, 24);
      }
      context.fillStyle = '#eafff9';
      context.fillText(`${String(Math.round(progress * 100))}%`, 230, 236);
    }
    context.font = FONT;
  }

  #drawFile(context: CanvasRenderingContext2D): void {
    context.fillText(t('screen.file'), 34, 30);
    context.fillRect(34, 56, 440, 2);
    const reveal = Math.min(1, this.#sinceMode / 1.6);
    for (let row = 0; row < 9; row++) {
      for (let column = 0; column < 20; column++) {
        // Stałe wartości dla każdego pola: w miejscu słów są bloki o różnej szerokości.
        const seed = Math.sin(row * 91.7 + column * 37.3) * 43758.5;
        const noise = seed - Math.floor(seed);
        if (noise < 0.2 || (row * 20 + column) / 180 > reveal) {
          continue;
        }
        const isBroken = !this.#isRestored && row > 2 && noise > 0.45;
        const flicker = isBroken ? Math.sin(this.#time * 9 + seed) * 5 : 0;
        context.fillStyle = isBroken ? '#ff6a5e' : '#8ef2dd';
        context.fillRect(34 + column * 22 + flicker, 76 + row * 26, 8 + noise * 11, 11);
      }
    }
    const label = t(this.#isRestored ? 'screen.restored' : 'screen.corrupt');
    if (this.#isRestored || this.#time % 1 < 0.65) {
      context.fillStyle = this.#isRestored ? '#eafff9' : '#ff7a6e';
      context.fillText(label, 34, 326);
    }
  }
}
