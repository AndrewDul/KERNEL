import Phaser from 'phaser';
import { loadFoundry, prepareFoundry } from '../art/foundry';
import { makeFloor, makeWalls, makeHeaps, makeProps } from '../art/environment';
import { makeCharacters } from '../art/characters';
import { loadVoices } from '../systems/voice';
import { makeDetails, makeExtraProps } from '../art/props';
import { makeExpansion } from '../art/expansion';
import { NPC_SHEETS, WORLD_PACK } from '../art/worldPack';
import { HEIGHTS, ORIGINS } from '../art/canvas';
import { HEAP_ART, PROP_ORIGINS, WALL_FILES } from '../art/wallArt';

const CAT_COLOURS = 5;

export const PIX_DIRS = ['down', 'up', 'left', 'right'] as const;
export type PixDir = (typeof PIX_DIRS)[number];
export const PIX_SCALE = 0.42;
const PIX_ANIMS = {
  idle: { frames: 4, rate: 5, repeat: -1 },
  walk: { frames: 8, rate: 13, repeat: -1 },
  dash: { frames: 6, rate: 18, repeat: 0 },
  death: { frames: 13, rate: 12, repeat: 0 },
};

/** Generates every texture in code (no image files) and opens the main menu. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    loadFoundry(this);
    // Pix: hand-made sprite sheets (256 x 256 frames, feet at y = 230).
    for (const dir of PIX_DIRS) {
      for (const [kind, cfg] of Object.entries(PIX_ANIMS)) {
        this.load.spritesheet(`pix-${kind}-${dir}`, `assets/characters/pix/pix_${kind}_${dir}.png`, { frameWidth: kind === 'death' ? 512 : 256, frameHeight: 256 });
        void cfg;
      }
    }
    // Painted world art (Chapter 1 world asset pack).
    for (const [key, [file]] of Object.entries(WORLD_PACK)) this.load.image(`wp:${key}`, `assets/world/${file}`);
    for (const [key, [file, w, h]] of Object.entries(NPC_SHEETS)) this.load.spritesheet(key, `assets/world/${file}`, { frameWidth: w, frameHeight: h });
    // Tall walls, doors, the Old Office and office furniture (tools/walls.py, tools/building.py).
    for (const key of WALL_FILES) this.load.image(key, `assets/walls/${key}.png`);
    // One colour per cat (tools/cats.py).
    for (let k = 0; k < CAT_COLOURS; k++) {
      this.load.spritesheet(`cat-walk-${k}`, `assets/walls/cat_walk_${k}.png`, { frameWidth: 80, frameHeight: 76 });
      this.load.spritesheet(`cat-walkdn-${k}`, `assets/walls/cat_walkdn_${k}.png`, { frameWidth: 80, frameHeight: 76 });
      this.load.spritesheet(`cat-walkup-${k}`, `assets/walls/cat_walkup_${k}.png`, { frameWidth: 80, frameHeight: 76 });
      this.load.spritesheet(`cat-idle-${k}`, `assets/walls/cat_idle_${k}.png`, { frameWidth: 80, frameHeight: 76 });
      this.load.image(`cat_${k}`, `assets/walls/cat_${k}.png`);
      this.load.image(`cat_glitch_${k}`, `assets/walls/cat_glitch_${k}.png`);
    }
  }

  /** Swap the code-drawn textures for the painted ones, keeping each anchor and block height. */
  private applyWorldPack(): void {
    for (const [key, [, ox, oy]] of Object.entries(WORLD_PACK)) {
      if (!this.textures.exists(`wp:${key}`)) continue;
      const src = this.textures.get(`wp:${key}`).getSourceImage() as HTMLImageElement;
      if (this.textures.exists(key)) this.textures.remove(key);
      this.textures.addImage(key, src);
      ORIGINS[key] = [ox / src.width, oy / src.height];
      const base = key.split('@')[0];
      HEIGHTS[key] = HEIGHTS[base] ?? 0;
    }
  }

  create(): void {
    for (const dir of PIX_DIRS) {
      for (const [kind, cfg] of Object.entries(PIX_ANIMS)) {
        this.anims.create({
          key: `pix-${kind}-${dir}`,
          frames: this.anims.generateFrameNumbers(`pix-${kind}-${dir}`, { start: 0, end: cfg.frames - 1 }),
          frameRate: cfg.rate,
          repeat: cfg.repeat,
        });
      }
    }
    for (const [key, [, , , n, fps]] of Object.entries(NPC_SHEETS)) {
      this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: n - 1 }), frameRate: fps, repeat: -1 });
    }
    for (let k = 0; k < CAT_COLOURS; k++) {
      this.anims.create({ key: `cat-walk-${k}`, frames: this.anims.generateFrameNumbers(`cat-walk-${k}`, { start: 0, end: 5 }), frameRate: 12, repeat: -1 });
      for (const v of ['walkdn', 'walkup']) {
        this.anims.create({ key: `cat-${v}-${k}`, frames: this.anims.generateFrameNumbers(`cat-${v}-${k}`, { start: 0, end: 7 }), frameRate: 11, repeat: -1 });
      }
      this.anims.create({ key: `cat-idle-${k}`, frames: this.anims.generateFrameNumbers(`cat-idle-${k}`, { start: 0, end: 5 }), frameRate: 4, repeat: -1 });
    }
    makeFloor(this);
    makeWalls(this);
    makeHeaps(this);
    makeProps(this);
    makeCharacters(this);
    void loadVoices();
    makeExtraProps(this);
    makeDetails(this);
    makeExpansion(this);
    this.applyWorldPack();
    prepareFoundry(this);
    for (const [key, [ox, oy]] of Object.entries(PROP_ORIGINS)) {
      const src = this.textures.get(key).getSourceImage();
      ORIGINS[key] = [ox / src.width, oy / src.height];
    }
    for (const [key, a] of Object.entries(HEAP_ART)) {
      const src = this.textures.get(key).getSourceImage();
      ORIGINS[key] = [a.o[0] / src.width, a.o[1] / src.height];
      HEIGHTS[key] = HEIGHTS[key.startsWith('jtall') ? 'tall_0' : 'heap_0'] ?? 0;
    }
    for (let k = 0; k < CAT_COLOURS; k++) ORIGINS[`cat_glitch_${k}`] = ORIGINS.cat_glitch;
    this.scene.start('Menu');
  }
}
