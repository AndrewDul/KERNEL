import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { sinceEvent } from '../scrap/timing.js';
import type { DeviceModel } from './devices.config.js';

const WIDTH = 512;
const HEIGHT = 384;
const REFRESH = 1 / 30;

export type ScreenModel = Extract<
  DeviceModel,
  'NPC_Calculator' | 'CRT_99' | 'CRT_404' | 'CRT_Update' | 'LCD_Broken'
>;

interface Look {
  glow: string;
  center: string;
  edge: string;
}

const LOOKS: Readonly<Record<ScreenModel, Look>> = {
  NPC_Calculator: { glow: '#9cff32', center: '#091507', edge: '#030406' },
  CRT_99: { glow: '#15faff', center: '#142028', edge: '#030406' },
  CRT_404: { glow: '#ffae29', center: '#142028', edge: '#030406' },
  CRT_Update: { glow: '#edfaff', center: '#123acf', edge: '#031451' },
  LCD_Broken: { glow: '#77dbff', center: '#136ee0', edge: '#020d33' },
};

export function hasScreen(model: DeviceModel): model is ScreenModel {
  return model in LOOKS;
}

/** Żywy obraz jednego urządzenia. Rysuje się tylko w kadrze i tylko wtedy, gdy się zmienia. */
export class DeviceScreen {
  readonly texture: DynamicTexture;
  readonly #model: ScreenModel;
  readonly #phase: number;
  #isStill = false;
  #drawnAt = -Infinity;

  constructor(model: ScreenModel, phase: number, scene: Scene) {
    this.#model = model;
    this.#phase = phase;
    const size = { width: WIDTH, height: HEIGHT };
    this.texture = new DynamicTexture(`${model} screen`, size, scene, true);
    this.update(0);
  }

  /** `thinking` to czas od pytania zadanego kalkulatorowi. */
  update(time: number, thinking?: number): void {
    const isStill = !this.#isMoving(time, thinking);
    if ((isStill && this.#isStill) || Math.abs(time - this.#drawnAt) < REFRESH) {
      return;
    }
    this.#isStill = isStill;
    this.#drawnAt = time;
    this.#draw(time, thinking);
    this.texture.update(false);
  }

  #isMoving(time: number, thinking: number | undefined): boolean {
    switch (this.#model) {
      case 'NPC_Calculator':
        return thinking !== undefined && thinking < 1.5;
      case 'CRT_Update':
        return true;
      case 'CRT_99':
        return sinceEvent(time, this.#phase, 5, 9) < 0.12;
      case 'CRT_404':
        return sinceEvent(time, this.#phase, 8, 14) < 0.16;
      case 'LCD_Broken':
        return sinceEvent(time, this.#phase, 6, 12) < 0.3;
    }
  }

  #draw(time: number, thinking: number | undefined): void {
    const context = this.texture.getContext() as CanvasRenderingContext2D;
    const { glow, center, edge } = LOOKS[this.#model];
    const background = context.createRadialGradient(255, 195, 10, 255, 195, 342);
    background.addColorStop(0, center);
    background.addColorStop(1, edge);
    context.shadowBlur = 0;
    context.globalAlpha = 1;
    context.fillStyle = background;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = context.strokeStyle = context.shadowColor = glow;
    context.shadowBlur = 17;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const isGlitching = this.#isMoving(time, thinking);
    switch (this.#model) {
      case 'NPC_Calculator':
        if (isGlitching) {
          drawThinking(context, thinking ?? 0);
        }
        break;
      case 'CRT_Update':
        drawUpdate(context, time);
        break;
      case 'CRT_99':
        context.font = 'bold 134px monospace';
        context.fillText('99%', 256, 141);
        for (let bar = 0; bar < 18; bar++) {
          // Ostatni pasek drga o jeden piksel, ale nigdy nie dochodzi do końca.
          context.fillRect(58 + bar * 22, 245, 18 + (bar === 17 && isGlitching ? 1 : 0), 56);
        }
        context.lineWidth = 5;
        context.strokeRect(46, 233, 415, 78);
        if (isGlitching) {
          shiftBand(context, 251, 18, 1);
        }
        break;
      case 'CRT_404':
        context.font = 'bold 110px monospace';
        context.fillText('ERROR', 256, 128);
        context.fillText('404', 256, 253);
        if (isGlitching) {
          shiftBand(context, 132, 22, Math.round(3 + Math.sin(time * 100)));
        }
        break;
      case 'LCD_Broken':
        context.font = 'bold 57px monospace';
        context.fillText('NO SIGNAL', 256, 269);
        context.fillStyle = '#87ebff';
        context.fillRect(0, 190, WIDTH, 2);
        if (isGlitching) {
          drawNoise(context, time, sinceEvent(time, this.#phase, 6, 12));
        }
        break;
    }
    context.shadowBlur = 0;
    context.fillStyle = 'rgb(0 0 0 / 18%)';
    for (let line = 0; line < HEIGHT; line += 4) {
      context.fillRect(0, line, WIDTH, 1);
    }
  }
}

function drawThinking(context: CanvasRenderingContext2D, time: number): void {
  for (let dot = 0; dot < 3; dot++) {
    const lift = 64 * Math.sin(time * 2 * Math.PI - dot);
    context.fillRect(164 + dot * 84, 151 - lift, 36, 88);
  }
}

function drawUpdate(context: CanvasRenderingContext2D, time: number): void {
  for (let dot = 0; dot < 12; dot++) {
    const angle = (dot * Math.PI) / 6 + (time * 2 * Math.PI) / 2.5;
    context.globalAlpha = 0.14 + (0.86 * dot) / 11;
    context.beginPath();
    context.arc(256 + 61 * Math.cos(angle), 100 + 61 * Math.sin(angle), 8, 0, 2 * Math.PI);
    context.fill();
  }
  context.globalAlpha = 1;
  context.font = 'bold 49px Arial, sans-serif';
  context.fillText('Windows Update', 256, 234);
  context.font = 'bold 54px Arial, sans-serif';
  context.fillText('1%', 256, 307);
}

/** Przesuwa wąski pas obrazu w bok. */
function shiftBand(
  context: CanvasRenderingContext2D,
  top: number,
  height: number,
  by: number,
): void {
  context.putImageData(context.getImageData(0, top, WIDTH, height), by, top);
}

/** Szum biegnie wąskim pasem, a fragmenty matrycy gasną. */
function drawNoise(context: CanvasRenderingContext2D, time: number, since: number): void {
  context.shadowBlur = 0;
  for (let i = 0; i < 84; i++) {
    context.fillStyle = i % 4 === 0 ? '#020714' : '#00e2ff';
    const x = (i * 67 + time * 173) % WIDTH;
    context.fillRect(x, 153 + since * 126 + (i % 16), 7 + (i % 31), 2 + (i % 5));
  }
  context.fillStyle = '#010419';
  context.fillRect(67, 163, 44, 20);
  context.fillRect(347, 99, 33, 18);
}
