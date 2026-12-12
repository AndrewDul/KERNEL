import Phaser from 'phaser';
import { FONT, GAME_H, GAME_W, MAP_N, MAX_ENERGY, MONO, NEON } from '../config';
import { t } from '../i18n';
import { bus } from '../systems/bus';
import { controls } from '../systems/controls';
import type { DialogRequest, KeypadRequest, Line } from '../systems/dialogue';
import { sfx } from '../systems/audio';
import { voice } from '../systems/voice';
import { state, flag, codeDigit, saveGame } from '../systems/state';
import { currentObjective, objectiveTarget, sideTasks, taskList } from '../systems/quest';
import { binPos, POI, type BinMap } from '../world/map';
import { settings, saveSettings, nextVoiceLevel, voiceLabel, musicLabel, changeMusic } from '../systems/settings';
import { music } from '../systems/music';
import { button, hex, label, panelGfx } from './ui';

const SPEAKER_COLOR: Record<string, string> = { mol: NEON.amber, pix: NEON.cyan, warden: '#ff9a5c', system: '#c9b8ff', printer: '#b9a2ff', calc: NEON.green };

/** True on phones and tablets (finger input). */
export function isCoarsePointer(): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

type Stop = Phaser.Types.Input.EventData;

/**
 * HUD, on-screen controller, dialogs, menus and overlays drawn above the world.
 * The screen size changes with the browser window, so everything is laid out from
 * this.scale.width / height and rebuilt on resize.
 */
export class UIScene extends Phaser.Scene {
  private W = GAME_W;
  private H = GAME_H;
  private hud: Phaser.GameObjects.Container | null = null;
  private energyGfx!: Phaser.GameObjects.Graphics;
  private bitsText!: Phaser.GameObjects.Text;
  private energyLabel!: Phaser.GameObjects.Text;
  private lastObjective = '';
  private actionBar: Phaser.GameObjects.Container | null = null;
  private selLabel: string | null = null;
  private lastTap = { t: 0, x: 0, y: 0 };
  private mini: Phaser.GameObjects.Container | null = null;
  private miniDyn!: Phaser.GameObjects.Graphics;
  private miniBox = { x: 0, y: 0, w: 260, h: 146, s: 1.8 };
  private padIcon!: Phaser.GameObjects.Image;
  private pad: Phaser.GameObjects.Container | null = null;
  private joyBase!: Phaser.GameObjects.Graphics;
  private joyKnob!: Phaser.GameObjects.Graphics;
  private joyPointer: number | null = null;
  private joyCenter = { x: 120, y: 820 };
  private useLabel!: Phaser.GameObjects.Text;
  private dashLabel!: Phaser.GameObjects.Text;
  private promptPill!: Phaser.GameObjects.Container;
  private promptBg!: Phaser.GameObjects.Graphics;
  private promptText!: Phaser.GameObjects.Text;
  private promptValue: string | null = null;
  private keysHint!: Phaser.GameObjects.Text;
  private isTouch = false;
  private toasts: Phaser.GameObjects.Text[] = [];
  private alarm!: Phaser.GameObjects.Graphics;
  private alarmOn = false;
  private overlay: Phaser.GameObjects.Container | null = null;
  private overlayKind: string | null = null;
  private introBox: Phaser.GameObjects.Container | null = null;

  // Dialog state.
  private dlg: Phaser.GameObjects.Container | null = null;
  private dlgReq: DialogRequest | null = null;
  private dlgIndex = 0;
  private dlgLine: Line | null = null;
  private dlgFull = '';
  private dlgShown = 0;
  private dlgBody: Phaser.GameObjects.Text | null = null;
  private dlgMore: Phaser.GameObjects.Container | null = null;
  private dlgChoicesOn = false;
  private dlgSel = 0;
  private dlgRows: Phaser.GameObjects.Graphics[] = [];
  private keyAdvance!: Phaser.Input.Keyboard.Key[];
  private keyUp!: Phaser.Input.Keyboard.Key[];
  private keyDown!: Phaser.Input.Keyboard.Key[];
  private keyEsc!: Phaser.Input.Keyboard.Key;
  private keyNums!: Phaser.Input.Keyboard.Key[];
  private keyJ!: Phaser.Input.Keyboard.Key;
  private keyI!: Phaser.Input.Keyboard.Key;
  private keyC!: Phaser.Input.Keyboard.Key;
  private keyM!: Phaser.Input.Keyboard.Key;

  constructor() {
    super('UI');
  }

  create(): void {
    this.overlay = null;
    this.overlayKind = null;
    this.dlg = null;
    this.dlgReq = null;
    this.toasts = [];
    this.joyPointer = null;
    this.hud = null;
    this.pad = null;
    this.introBox = null;
    this.actionBar = null;
    this.selLabel = null;
    this.mini = null;
    this.lastObjective = currentObjective();
    this.isTouch = isCoarsePointer();
    this.input.addPointer(2);

    this.alarm = this.add.graphics().setDepth(5);
    this.buildPrompt();
    this.keysHint = label(this, 0, 0, '', 12, 'rgba(201,184,255,0.7)').setOrigin(0.5).setDepth(8);
    this.layout();

    const kb = this.input.keyboard!;
    this.keyAdvance = [kb.addKey('E'), kb.addKey('ENTER'), kb.addKey('SPACE')];
    this.keyUp = [kb.addKey('UP'), kb.addKey('W')];
    this.keyDown = [kb.addKey('DOWN'), kb.addKey('S')];
    this.keyEsc = kb.addKey('ESC');
    this.keyJ = kb.addKey('J');
    this.keyI = kb.addKey('I');
    this.keyC = kb.addKey('C');
    this.keyM = kb.addKey('M');
    this.keyNums = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN'].map((k) => kb.addKey(k));

    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      const fn = this.overlay?.getData('scroll') as ((d: number) => void) | undefined;
      if (fn && Math.abs(dy) > 0) fn(dy > 0 ? 1 : -1);
    });
    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerupoutside', this.onPointerUp, this);
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));

    const on = (ev: string, fn: (...a: never[]) => void): void => {
      bus.on(ev, fn, this);
      this.events.once('shutdown', () => bus.off(ev, fn, this));
    };
    on('hud:refresh', () => this.refresh());
    on('prompt', (s: string | null) => this.setPrompt(s));
    on('toast', (s: string, c: string) => this.toast(s, c));
    on('dialog', (r: DialogRequest) => this.openDialog(r));
    on('alarm', (v: boolean) => (this.alarmOn = v));
    on('lock:open', () => this.openLock());
    on('keypad', (r: KeypadRequest) => this.openKeypad(r));
    on('minimap:rebuild', () => {
      if (this.textures.exists('minimap_base')) this.textures.remove('minimap_base');
      this.buildMinimap();
    });
    on('intro', () => this.playIntro());
    on('gameover', () => this.openGameOver());
    on('select', (lbl: string | null) => this.showActionBar(lbl));
    this.refresh();
    if (!state.introSeen) this.playIntro();
  }

  /** Offset that centres a 540 x 960 design area on the current screen. */
  private get ox(): number {
    return (this.W - GAME_W) / 2;
  }
  private get oy(): number {
    return (this.H - GAME_H) / 2;
  }
  private get portrait(): boolean {
    return this.W < this.H * 0.8;
  }

  private padVisible(): boolean {
    return settings.pad ?? this.isTouch;
  }

  /** Place everything for the current screen size. */
  private layout(): void {
    this.W = this.scale.width;
    this.H = this.scale.height;
    this.buildHud();
    this.buildPad();
    this.buildMinimap();
    if (this.selLabel) this.showActionBar(this.selLabel);
    this.overlay?.setPosition(this.ox, this.oy);
    this.introBox?.setPosition(this.ox, this.oy);
    this.toasts.forEach((o, k) => o.setPosition(this.W / 2, 168 + k * 30));
    this.keysHint.setPosition(this.W / 2, this.H - 22);
    if (this.dlgReq) this.renderDialog();
    this.placePrompt();
    this.refresh();
  }

  // ------------------------------------------------------------------ HUD

  private tile(x: number, y: number, w: number, h: number, color: string, onClick: () => void): Phaser.GameObjects.GameObject[] {
    const g = panelGfx(this, x, y, w, h, color);
    const z = this.add.zone(x, y, w, h).setOrigin(0).setInteractive({ useHandCursor: true });
    z.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      sfx.unlock();
      onClick();
    });
    return [g, z];
  }

  private buildHud(): void {
    this.hud?.destroy();
    const W = this.W;
    const c = this.add.container(0, 0).setDepth(10);
    this.hud = c;
    // Energy and bits.
    c.add(this.tile(14, 36, 190, 50, NEON.cyan, () => this.openInventory()));
    this.energyGfx = this.add.graphics();
    this.energyLabel = label(this, 28, 66, '', 11, '#8ee9ff', true);
    this.bitsText = label(this, 194, 49, '', 20, '#b6ff9e', true).setOrigin(1, 0);
    c.add([this.energyGfx, this.energyLabel, this.bitsText]);
    // Square icon tiles from the right: menu, controller, map, missions, inventory.
    const gap = Math.min(64,(W-215)/5);
    const actions: [string,string,()=>void][] = [
      ['menu',NEON.violet,()=>this.openPause()], ['pad',NEON.cyan,()=>this.togglePad()],
      ['map',NEON.green,()=>this.toggleMinimap()], ['quests',NEON.amber,()=>this.openMissions()],
      ['bag',NEON.violet,()=>this.openInventory()],
    ];
    actions.forEach(([key,color,act],k) => {
      const x=W-12-gap*(k+.5);
      c.add(this.tile(x-gap/2+2,36,gap-4,50,color,act));
      const icon=this.add.image(x,61,'hud-'+key);
      icon.setScale(Math.min(38/icon.width,36/icon.height));
      if(key==='pad') { this.padIcon=icon; icon.setAlpha(this.padVisible()?1:.55); }
      if(key==='map') icon.setAlpha(settings.minimap?1:.62);
      c.add(icon);
    });
    c.add(this.add.image(145,60,'hud-chip').setDisplaySize(25,23));
  }

  private togglePad(): void {
    settings.pad = !this.padVisible();
    saveSettings();
    sfx.click();
    this.resetJoy();
    this.buildPad();
    this.padIcon.setAlpha(this.padVisible()?1:.55);
    this.buildMinimap();
    this.placePrompt();
    this.refresh();
  }

  private refresh(): void {
    const g = this.energyGfx;
    g.clear();
    for (let k = 0; k < MAX_ENERGY; k++) {
      const on = k < state.energy;
      g.fillStyle(on ? hex(NEON.cyan) : 0x163038, 1);
      g.fillRoundedRect(28 + k * 22, 48, 17, 11, 3);
    }
    this.energyLabel.setText(t('hud.energy')+'  '+state.energy+'/'+MAX_ENERGY);
    this.bitsText.setText(String(state.bits));
    // Tell the player when the goal changes (the full list is in the Missions window).
    const obj = currentObjective();
    if (obj !== this.lastObjective) {
      this.lastObjective = obj;
      this.toast(`${t('hud.newGoal')}: ${obj}`, NEON.amber);
    }
    this.useLabel?.setText(t('hud.use'));
    this.dashLabel?.setText(t('hud.dash'));
    this.keysHint.setText(this.isTouch ? t('hud.tapHint') : t('hud.keys'));
    this.updatePadVisibility();
  }

  // ------------------------------------------------------------ action bar

  /** Buttons for the object the player tapped: the action itself and a cancel button. */
  private showActionBar(lbl: string | null): void {
    this.actionBar?.destroy();
    this.actionBar = null;
    this.selLabel = lbl;
    if (!lbl) {
      this.updatePadVisibility();
      if (this.promptValue) this.setPrompt(this.promptValue);
      return;
    }
    const c = this.add.container(this.W / 2, this.barY()).setDepth(12);
    const bw = 300;
    const bg = this.add.graphics();
    bg.fillStyle(0x080614, 0.9);
    bg.fillRoundedRect(-bw / 2 - 12, -38, bw + 24, 76, 18);
    bg.lineStyle(2, hex(NEON.amber), 0.8);
    bg.strokeRoundedRect(-bw / 2 - 12, -38, bw + 24, 76, 18);
    c.add(bg);
    c.add(button(this, -40, 0, 210, 56, lbl, NEON.amber, () => {
      sfx.click();
      bus.emit('selectAction');
    }, 19).container);
    c.add(button(this, 108, 0, 64, 56, '✕', NEON.violet, () => {
      sfx.click();
      bus.emit('selectCancel');
    }, 22).container);
    this.actionBar = c;
    this.promptPill.setVisible(false);
    this.updatePadVisibility();
  }

  private barY(): number {
    if (this.portrait && this.padVisible()) return this.H - 290;
    // Keep clear of the minimap on narrow screens.
    if (settings.minimap && this.W < 800) return this.H - 14 - this.miniBox.h - 52;
    return this.H - 110;
  }

  // ------------------------------------------------------------- minimap

  private toggleMinimap(): void {
    settings.minimap = !settings.minimap;
    saveSettings();
    sfx.click();
    this.buildHud();
    this.buildMinimap();
    this.placePrompt();
    this.refresh();
  }

  /** Small isometric map in the bottom-right corner. Scanners are not shown on purpose. */
  private buildMinimap(): void {
    this.mini?.destroy();
    this.mini = null;
    const map = this.registry.get('binmap') as BinMap | undefined;
    if (!settings.minimap || !map) return;
    const N = MAP_N;
    const b = this.miniBox;
    b.s = (b.w - 16) / (2 * N);
    b.x = this.W - 14 - b.w;
    b.y = this.H - 14 - b.h;
    if (this.padVisible()) b.y = this.portrait ? this.H - 340 - b.h : this.H - 240 - b.h;
    const key = 'minimap_base';
    if (!this.textures.exists(key)) {
      const s = b.s;
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(2 * N * s);
      cv.height = Math.ceil(N * s + 2);
      const ctx = cv.getContext('2d')!;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const tile = map.tiles[i][j];
          let col: string | null = '#2c2040';
          if (tile.block === 'cliff') col = '#3a1d2a';
          else if (tile.cave === 'roof') col = tile.caveId === 'mol' ? '#7a5428' : tile.caveId === 'secret' ? (tile.floor && map.tiles[POI.caves[2].door.i][POI.caves[2].door.j].block === null ? '#2f6a2a' : '#6e3f58') : '#1d5a6a';
          else if (tile.building) col = '#4a6aa8';
          else if (tile.block === 'wall') col = '#6e3f58';
          else if (tile.block === 'heap' || tile.block === 'tall') col = '#9a6ac8';
          else if (tile.block === 'prop') col = '#8a7aa8';
          else if (tile.zone === 'cables') col = '#203a52';
          else if (tile.zone === 'shards') col = '#43204a';
          if (!col) continue;
          const x = (i - j) * s + N * s, y = (i + j) * s * 0.5;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + s, y + s * 0.5);
          ctx.lineTo(x, y + s);
          ctx.lineTo(x - s, y + s * 0.5);
          ctx.closePath();
          ctx.fill();
        }
      }
      this.textures.addCanvas(key, cv);
    }
    const c = this.add.container(b.x, b.y).setDepth(9);
    const bg = panelGfx(this, 0, 0, b.w, b.h, NEON.green, 0.88, 12);
    const img = this.add.image(8, 12, key).setOrigin(0);
    this.miniDyn = this.add.graphics();
    const z = this.add.zone(0, 0, b.w, b.h).setOrigin(0).setInteractive();
    z.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => ev.stopPropagation());
    c.add([bg, img, this.miniDyn, z]);
    this.mini = c;
    this.updatePadVisibility();
  }

  private drawMinimapDynamic(): void {
    if (!this.mini) return;
    const b = this.miniBox, s = b.s, N = MAP_N;
    const at = (i: number, j: number): { x: number; y: number } => ({ x: 8 + (i - j) * s + N * s, y: 12 + (i + j) * s * 0.5 + s * 0.5 });
    const g = this.miniDyn;
    g.clear();
    const now = this.time.now;
    // Current goal.
    const o = at(objectiveTarget().i, objectiveTarget().j);
    const r = 5 + Math.sin(now / 200) * 1.5;
    g.lineStyle(2, hex(NEON.amber), 1);
    g.strokeCircle(o.x, o.y, r);
    g.fillStyle(hex(NEON.amber), 1);
    g.fillCircle(o.x, o.y, 2);
    // Pix.
    const bp = binPos(state.pos.i, state.pos.j);
    const p = at(bp.i, bp.j);
    g.fillStyle(hex(NEON.cyan), 0.35);
    g.fillCircle(p.x, p.y, 6);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(p.x, p.y, 3);
  }

  private toast(text: string, color = '#ffffff'): void {
    const y = 168 + this.toasts.length * 30;
    const tx = label(this, this.W / 2, y, text, 16, color, true).setOrigin(0.5, 0).setDepth(40);
    tx.setStroke('#05030c', 5);
    tx.setWordWrapWidth(480);
    tx.setAlign('center');
    this.toasts.push(tx);
    this.tweens.add({
      targets: tx, alpha: 0, delay: 2200, duration: 500,
      onComplete: () => {
        tx.destroy();
        this.toasts = this.toasts.filter((o) => o !== tx);
        this.toasts.forEach((o, k) => o.setY(168 + k * 30));
      },
    });
  }

  // ------------------------------------------------------------- controller

  /** Where the joystick and buttons go: thumbs on phones, bottom-right corner on wide screens. */
  private padSpots(): { joy: { x: number; y: number }; use: { x: number; y: number }; dash: { x: number; y: number } } {
    const W = this.W, H = this.H;
    if (this.portrait) return { joy: { x: 120, y: H - 150 }, use: { x: W - 95, y: H - 175 }, dash: { x: W - 190, y: H - 80 } };
    return { joy: { x: W - 340, y: H - 130 }, use: { x: W - 95, y: H - 170 }, dash: { x: W - 190, y: H - 70 } };
  }

  private buildPad(): void {
    this.pad?.destroy();
    const spots = this.padSpots();
    const c = this.add.container(0, 0).setDepth(8);
    this.pad = c;
    this.joyCenter = { ...spots.joy };
    this.joyBase = this.add.graphics();
    this.joyKnob = this.add.graphics();
    this.drawJoy(0, 0, false);

    const useBtn = this.add.container(spots.use.x, spots.use.y);
    const ug = this.add.graphics();
    ug.fillStyle(hex(NEON.amber), 0.15);
    ug.fillCircle(0, 0, 44);
    ug.lineStyle(3, hex(NEON.amber), 1);
    ug.strokeCircle(0, 0, 44);
    this.useLabel = label(this, 0, 0, t('hud.use'), 16, '#ffe2b3', true).setOrigin(0.5);
    useBtn.add([ug, this.useLabel]);
    useBtn.setSize(96, 96).setInteractive({ useHandCursor: true });
    useBtn.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      sfx.unlock();
      if (this.dlgReq) this.advanceDialog();
      else controls.use = true;
    });

    const dash = this.add.container(spots.dash.x, spots.dash.y);
    const dg = this.add.graphics();
    dg.fillStyle(hex(NEON.pink), 0.13);
    dg.fillCircle(0, 0, 32);
    dg.lineStyle(3, hex(NEON.pink), 1);
    dg.strokeCircle(0, 0, 32);
    this.dashLabel = label(this, 0, 0, t('hud.dash'), 13, '#ffc2f8', true).setOrigin(0.5);
    dash.add([dg, this.dashLabel]);
    dash.setSize(72, 72).setInteractive({ useHandCursor: true });
    dash.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      controls.dash = true;
    });
    c.add([this.joyBase, this.joyKnob, useBtn, dash]);
    this.updatePadVisibility();
  }

  private updatePadVisibility(): void {
    const free = !this.dlg && !this.overlay;
    this.pad?.setVisible(this.padVisible() && free);
    this.mini?.setVisible(free);
    this.actionBar?.setVisible(free);
    this.keysHint?.setVisible(free && !this.actionBar && !this.mini && !(this.isTouch && this.padVisible()));
  }

  private drawJoy(kx: number, ky: number, active: boolean): void {
    const { x, y } = this.joyCenter;
    this.joyBase.clear();
    this.joyBase.fillStyle(hex(NEON.cyan), active ? 0.12 : 0.06);
    this.joyBase.fillCircle(x, y, 66);
    this.joyBase.lineStyle(3, hex(NEON.cyan), active ? 0.6 : 0.3);
    this.joyBase.strokeCircle(x, y, 66);
    this.joyKnob.clear();
    this.joyKnob.fillStyle(hex(NEON.cyan), active ? 0.65 : 0.35);
    this.joyKnob.fillCircle(x + kx, y + ky, 28);
  }

  private onPointerDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    sfx.unlock();
    if (!this.isTouch && p.wasTouch) {
      // A touch screen on a laptop: switch hints over to touch.
      this.isTouch = true;
      this.refresh();
    }
    if (this.dlgReq) {
      if (over.length === 0) this.advanceDialog();
      return;
    }
    if (this.overlay || this.introBox || over.length > 0) return;
    // The joystick takes presses on or around its base.
    if (this.padVisible() && this.joyPointer === null && Math.hypot(p.x - this.joyCenter.x, p.y - this.joyCenter.y) < 100) {
      this.joyPointer = p.id;
      this.onPointerMove(p);
      return;
    }
    // Anywhere else in the world: walk there (or to the object that was tapped).
    if (p.y < 150) return;
    const game = this.scene.get('Game');
    if (!game || !this.scene.isActive('Game')) return;
    const wp = game.cameras.main.getWorldPoint(p.x, p.y);
    const now = this.time.now;
    const double = now - this.lastTap.t < 320 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 60;
    this.lastTap = { t: double ? 0 : now, x: p.x, y: p.y };
    bus.emit('worldTap', wp.x, wp.y, double);
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (this.joyPointer !== p.id) return;
    let dx = p.x - this.joyCenter.x, dy = p.y - this.joyCenter.y;
    const d = Math.hypot(dx, dy);
    const max = 60;
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    controls.joyX = dx / max;
    controls.joyY = dy / max;
    this.drawJoy(dx, dy, true);
  }

  private onPointerUp(p: Phaser.Input.Pointer): void {
    if (this.joyPointer !== p.id) return;
    this.resetJoy();
  }

  private resetJoy(): void {
    this.joyPointer = null;
    controls.joyX = 0;
    controls.joyY = 0;
    if (this.pad) this.drawJoy(0, 0, false);
  }

  private buildPrompt(): void {
    this.promptPill = this.add.container(0, 0).setDepth(9).setVisible(false);
    this.promptBg = this.add.graphics();
    this.promptText = label(this, 0, 0, '', 16, '#ffe2b3', true).setOrigin(0.5);
    this.promptPill.add([this.promptBg, this.promptText]);
    // Tapping the prompt uses the object, so the controller is optional on phones.
    this.promptPill.setSize(260, 44).setInteractive({ useHandCursor: true });
    this.promptPill.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      sfx.unlock();
      controls.use = true;
    });
  }

  private placePrompt(): void {
    this.promptPill.setPosition(this.W / 2, this.barY());
    this.actionBar?.setPosition(this.W / 2, this.barY());
  }

  private setPrompt(s: string | null): void {
    this.promptValue = s;
    if (!s) {
      this.promptPill.setVisible(false);
      return;
    }
    this.promptText.setText(this.isTouch ? `${t('hud.use')}: ${s}` : `[E] ${s}`);
    const w = Math.max(200, this.promptText.width + 48);
    this.promptBg.clear();
    this.promptBg.fillStyle(0x080614, 0.85);
    this.promptBg.fillRoundedRect(-w / 2, -21, w, 42, 21);
    this.promptBg.lineStyle(2, hex(NEON.amber), 0.9);
    this.promptBg.strokeRoundedRect(-w / 2, -21, w, 42, 21);
    this.promptPill.setSize(w, 44);
    this.promptPill.setVisible(!this.dlg && !this.overlay && !this.actionBar);
  }

  // --------------------------------------------------------------- dialog

  private openDialog(req: DialogRequest): void {
    controls.modal = true;
    this.resetJoy();
    this.dlgReq = req;
    this.dlgIndex = 0;
    this.dlgChoicesOn = false;
    this.dlgSel = 0;
    this.promptPill.setVisible(false);
    if (req.lines.length) this.showLine(req.lines[0]);
    else {
      this.dlgLine = null;
      this.dlgFull = '';
      this.dlgShown = 0;
      this.showChoices();
    }
  }

  private showLine(l: Line): void {
    this.dlgLine = l;
    this.dlgFull = t(l.key, l.vars ?? {});
    this.dlgShown = 0;
    this.renderDialog();
    voice.play(l.key, l.vars);
  }

  /**
   * Draw the dialog box: speaker, text and (when it is time to answer) the choices,
   * all inside one panel at the bottom of the screen, like in classic RPGs.
   */
  private renderDialog(): void {
    const req = this.dlgReq;
    if (!req) return;
    this.dlg?.destroy();
    const W = this.W, H = this.H;
    const bw = Math.min(W - 28, 820);
    const x0 = (W - bw) / 2;
    const pad = 22;
    const c = this.add.container(0, 0).setDepth(30);
    this.dlg = c;

    const l = this.dlgLine;
    const sp = l?.sp ?? 'mol';
    const speaker = sp === 'system' ? '' : t(`sp.${sp}`);
    const body = label(this, x0 + pad, 0, this.dlgFull, 19, sp === 'system' ? '#d9ccff' : '#f6ecff');
    body.setWordWrapWidth(bw - pad * 2);
    body.setLineSpacing(4);
    body.setFontStyle(sp === 'system' ? 'italic' : 'normal');
    const bodyH = this.dlgFull ? body.height : 0;
    const choices = this.dlgChoicesOn ? req.choices ?? [] : [];
    const rowH = 44;
    const speakerH = speaker ? 30 : 4;
    let boxH = pad + speakerH + bodyH + (choices.length ? (bodyH ? 18 : 4) + choices.length * rowH : 76) + 12;
    if (!choices.length) boxH = Math.max(boxH, 190);
    const y0 = H - 16 - boxH;

    const box = panelGfx(this, x0, y0, bw, boxH, NEON.amber, 0.93, 16);
    const name = label(this, x0 + pad, y0 + 16, speaker, 16, SPEAKER_COLOR[sp], true);
    body.setY(y0 + pad + speakerH);
    body.setText(this.dlgFull.slice(0, Math.floor(this.dlgShown)));
    c.add([box, name, body]);
    this.dlgBody = body;

    // Big "next" button: easy to hit with a thumb, also works with the mouse.
    if (!choices.length) {
      const more = this.add.container(x0 + bw - 52, y0 + boxH - 46);
      const mg = this.add.graphics();
      mg.fillStyle(hex(NEON.amber), 0.18);
      mg.fillCircle(0, 0, 32);
      mg.lineStyle(3, hex(NEON.amber), 1);
      mg.strokeCircle(0, 0, 32);
      mg.fillStyle(hex(NEON.amber), 1);
      mg.fillTriangle(-9, -14, -9, 14, 15, 0);
      more.add(mg);
      more.setSize(84, 84).setInteractive({ useHandCursor: true });
      more.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
        ev.stopPropagation();
        sfx.unlock();
        this.advanceDialog();
      });
      more.setAlpha(this.dlgShown >= this.dlgFull.length ? 1 : 0.45);
      this.tweens.add({ targets: mg, scale: 1.08, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      c.add(more);
      this.dlgMore = more;
    } else this.dlgMore = null;

    this.dlgRows = [];
    if (choices.length) {
      let cy = y0 + pad + speakerH + bodyH + (bodyH ? 18 : 4);
      if (bodyH) {
        const sep = this.add.graphics();
        sep.lineStyle(1, hex(NEON.amber), 0.35);
        sep.lineBetween(x0 + pad, cy - 9, x0 + bw - pad, cy - 9);
        c.add(sep);
      }
      choices.forEach((ch, k) => {
        const row = this.add.graphics();
        const tx = label(this, x0 + pad + 14, cy + rowH / 2 - 2, `${k + 1}.  ${t(ch.key)}`, 17, ch.disabled ? '#5d5470' : '#f3e6ff', true).setOrigin(0, 0.5);
        tx.setWordWrapWidth(bw - pad * 2 - 30);
        const zone = this.add.zone(x0 + 10, cy, bw - 20, rowH - 4).setOrigin(0).setInteractive({ useHandCursor: true });
        zone.on('pointerover', () => this.selectChoice(k));
        zone.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
          ev.stopPropagation();
          this.finishDialog(ch.id);
        });
        row.setData('rect', [x0 + 10, cy, bw - 20, rowH - 4]);
        c.add([row, tx, zone]);
        this.dlgRows.push(row);
        cy += rowH;
      });
      this.selectChoice(this.dlgSel);
    }
    this.updatePadVisibility();
  }

  private selectChoice(k: number): void {
    this.dlgSel = k;
    this.dlgRows.forEach((g, n) => {
      const [x, y, w, h] = g.getData('rect') as number[];
      g.clear();
      if (n === k) {
        g.fillStyle(hex(NEON.cyan), 0.16);
        g.fillRoundedRect(x, y, w, h, 8);
        g.lineStyle(2, hex(NEON.cyan), 0.9);
        g.strokeRoundedRect(x, y, w, h, 8);
      } else {
        g.lineStyle(1, hex(NEON.cyan), 0.25);
        g.strokeRoundedRect(x, y, w, h, 8);
      }
    });
  }

  private advanceDialog(): void {
    const req = this.dlgReq;
    if (!req) return;
    if (this.dlgChoicesOn) {
      const ch = req.choices?.[this.dlgSel];
      if (ch) this.finishDialog(ch.id);
      return;
    }
    if (this.dlgShown < this.dlgFull.length) {
      this.dlgShown = this.dlgFull.length;
      this.dlgBody?.setText(this.dlgFull);
      this.dlgMore?.setAlpha(1);
      return;
    }
    sfx.click();
    this.dlgIndex++;
    if (this.dlgIndex < req.lines.length) {
      this.showLine(req.lines[this.dlgIndex]);
      return;
    }
    if (req.choices && req.choices.length) {
      this.showChoices();
      return;
    }
    this.finishDialog('');
  }

  private showChoices(): void {
    this.dlgChoicesOn = true;
    this.dlgSel = Math.max(0, this.dlgReq?.choices?.findIndex((c) => !c.disabled) ?? 0);
    this.dlgShown = this.dlgFull.length;
    this.renderDialog();
  }

  private finishDialog(choice: string): void {
    const req = this.dlgReq;
    if (req?.choices?.find((c) => c.id === choice)?.disabled) {
      sfx.buzz();
      return;
    }
    sfx.click();
    this.closeDialogUI();
    controls.modal = !!this.overlay;
    if (this.promptValue) this.setPrompt(this.promptValue);
    if (req) req.resolve(choice);
  }

  private closeDialogUI(): void {
    voice.stop();
    this.dlg?.destroy();
    this.dlg = null;
    this.dlgReq = null;
    this.dlgBody = null;
    this.dlgMore = null;
    this.dlgRows = [];
    this.dlgChoicesOn = false;
    this.updatePadVisibility();
  }

  // ------------------------------------------------------------- overlays

  private openOverlay(kind: string, title: string, color: string, height = 640): Phaser.GameObjects.Container {
    this.closeOverlay();
    controls.modal = true;
    this.resetJoy();
    const c = this.add.container(this.ox, this.oy).setDepth(50);
    const dim = this.add.rectangle(-3000, -3000, 8000, 8000, 0x000000, 0.6).setOrigin(0).setInteractive();
    dim.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => ev.stopPropagation());
    const top = (GAME_H - height) / 2;
    const box = panelGfx(this, 30, top, 480, height, color, 0.95, 18);
    const tt = label(this, GAME_W / 2, top + 22, title, 24, color, true).setOrigin(0.5, 0);
    c.add([dim,box]);
    if (kind === 'missions' || kind === 'inventory') {
      const shell=this.add.graphics();
      shell.fillStyle(0x182b36,1).fillRoundedRect(32,top+2,476,48,12);
      shell.fillStyle(0x354552,1).fillRect(32,top+44,476,5);
      shell.fillStyle(hex(color),1).fillRect(48,top+48,94,2);
      const icon=this.add.image(63,top+25,kind==='missions'?'hud-quests':'hud-bag').setDisplaySize(31,31);
      tt.setOrigin(0,.5).setPosition(91,top+26).setColor('#f0efdd');
      c.add([shell,icon]);
    }
    c.add(tt);
    c.setData('top', top);
    c.setData('height', height);
    this.overlay = c;
    this.overlayKind = kind;
    this.promptPill.setVisible(false);
    this.updatePadVisibility();
    return c;
  }

  private closeOverlay(): void {
    if (this.overlayKind === 'lock') bus.emit('lock:closed');
    if (this.overlayKind === 'keypad') {
      const cancel = this.overlay?.getData('cancel') as (() => void) | undefined;
      if (cancel) {
        cancel();
        return;
      }
    }
    this.overlay?.destroy();
    this.overlay = null;
    this.overlayKind = null;
    controls.modal = !!this.dlgReq;
    this.updatePadVisibility();
    if (this.promptValue) this.setPrompt(this.promptValue);
  }

  private closeButton(c: Phaser.GameObjects.Container, text = t('hud.close')): void {
    const top = c.getData('top') as number, h = c.getData('height') as number;
    c.add(button(this, GAME_W / 2, top + h - 44, 220, 50, text, NEON.violet, () => {
      sfx.click();
      this.closeOverlay();
    }).container);
  }

  private misScroll = 0;

  private openMissions(): void {
    if (this.dlgReq) return;
    if (this.overlayKind !== 'missions') {
      sfx.click();
      this.misScroll = 0;
    }
    const main = taskList();
    const side = sideTasks();
    const c = this.openOverlay('missions', t('missions.title'), NEON.amber, 820);
    const top = c.getData('top') as number;
    c.add(label(this, GAME_W / 2, top + 58, t('missions.chapter'), 14, '#c9b8ff').setOrigin(0.5, 0));
    const viewTop = top + 88, viewBot = top + 820 - 80;
    let y = viewTop - this.misScroll;
    const visible = (y0: number, h: number): boolean => y0 >= viewTop - 2 && y0 + h <= viewBot;
    const objectives = [...main,...side].filter(line=>!line.sub);
    const completed = objectives.filter(line=>line.done).length;
    const track=this.add.graphics();
    track.fillStyle(0x263c49,1).fillRoundedRect(54,top+80,430,3,1);
    if(completed) track.fillStyle(hex(NEON.amber),1).fillRoundedRect(54,top+80,430*completed/objectives.length,3,1);
    c.add(track);
    const current = main.find((l) => !l.done && !l.sub);
    const section = (title: string, color: string): void => {
      if (!visible(y, 24)) {
        y += 32;
        return;
      }
      const g = this.add.graphics();
      g.fillStyle(hex(color), 0.9);
      g.fillRoundedRect(50, y + 4, 4, 16, 2);
      g.lineStyle(1, hex(color), 0.35);
      g.lineBetween(64 + title.length * 9, y + 12, 490, y + 12);
      c.add([g, label(this, 60, y + 2, title, 14, color, true)]);
      y += 32;
    };
    const card = (line: { text: string; done: boolean; sub?: boolean }, color: string, active: boolean): void => {
      const x = line.sub ? 78 : 50, w = 490 - x;
      const tx = label(this, x + 40, 0, line.text, line.sub ? 14 : 16, line.done ? '#8fd88a' : line.sub ? '#cdbff0' : '#f6ecff', !line.sub);
      tx.setWordWrapWidth(w - 54);
      const h = Math.max(line.sub ? 32 : 42, tx.height + 16);
      if (!visible(y, h)) {
        tx.destroy();
        y += h + 6;
        return;
      }
      tx.setY(y + (h - tx.height) / 2);
      const g = this.add.graphics();
      g.fillStyle(hex(active ? color : '#14102a'), active ? 0.18 : 0.75);
      g.fillRoundedRect(x, y, w, h, 10);
      g.lineStyle(active ? 2 : 1, hex(line.done ? '#7dff6b' : color), active ? 1 : line.done ? 0.35 : 0.5);
      g.strokeRoundedRect(x, y, w, h, 10);
      // Status mark.
      const cx = x + 20, cy = y + h / 2;
      if (line.done) {
        g.fillStyle(hex('#7dff6b'), 0.9);
        g.fillCircle(cx, cy, 8);
        g.lineStyle(2, 0x0a1a0a, 1);
        g.beginPath();
        g.moveTo(cx - 4, cy);
        g.lineTo(cx - 1, cy + 3);
        g.lineTo(cx + 4, cy - 3);
        g.strokePath();
      } else {
        g.lineStyle(2, hex(color), active ? 1 : 0.7);
        g.strokeCircle(cx, cy, 7);
        if (active) {
          g.fillStyle(hex(color), 1);
          g.fillCircle(cx, cy, 3);
        }
      }
      c.add([g, tx]);
      y += h + 6;
    };
    section(t('missions.main'), NEON.amber);
    for (const line of main) card(line, NEON.amber, line === current);
    y += 6;
    section(t('missions.side'), NEON.cyan);
    if (!side.length) {
      c.add(label(this, 60, y, t('missions.none'), 14, '#a99ccc'));
      y += 30;
    }
    for (const line of side) card(line, NEON.cyan, false);
    // Scrolling when the list is longer than the window.
    const total = y + this.misScroll - viewTop;
    const maxScroll = Math.max(0, total - (viewBot - viewTop));
    if (maxScroll > 0) {
      const th = viewBot - viewTop;
      const bar = this.add.graphics();
      bar.fillStyle(hex(NEON.amber), 0.15);
      bar.fillRoundedRect(496, viewTop, 6, th, 3);
      const thumbH = Math.max(30, (th * th) / total);
      const thumbY = viewTop + ((th - thumbH) * this.misScroll) / maxScroll;
      bar.fillStyle(hex(NEON.amber), 0.9);
      bar.fillRoundedRect(496, thumbY, 6, thumbH, 3);
      const track = this.add.zone(486, viewTop, 26, th).setOrigin(0).setInteractive({ useHandCursor: true });
      track.on('pointerdown', (p: Phaser.Input.Pointer, _x: unknown, _y: unknown, ev: Stop) => {
        ev.stopPropagation();
        scroll(p.y - this.oy < thumbY ? -1 : 1);
      });
      c.add([bar, track]);
    }
    const scroll = (d: number): void => {
      const n = Math.min(Math.max(0, this.misScroll + d * 120), maxScroll);
      if (n === this.misScroll) return;
      this.misScroll = n;
      this.openMissions();
    };
    c.setData('scroll', scroll);
    this.closeButton(c);
  }

  /** Everything Pix carries, as tiles for the inventory grid. */
  private inventoryEntries(): { id: string; icon: string; tint?: number; name: string; desc: string; color: string; count?: number; gain?: number }[] {
    const out: { id: string; icon: string; tint?: number; name: string; desc: string; color: string; count?: number; gain?: number }[] = [];
    out.push({ id: 'bits', icon: 'bit', name: t('inv.bits'), desc: t('inv.bitsDesc'), color: '#b6ff9e', count: state.bits });
    const usable: { kind: string; gain: number; color: string }[] = [
      { kind: 'drink', gain: 1, color: '#7dff6b' },
      { kind: 'battery', gain: 3, color: '#ffb347' },
    ];
    for (const u of usable) {
      const n = state.items[u.kind] ?? 0;
      if (n > 0) out.push({ id: u.kind, icon: u.kind, name: t(`inv.${u.kind}`), desc: t(`inv.${u.kind}Desc`, { n: u.gain }), color: u.color, count: n, gain: u.gain });
    }
    if (flag('hasModule') && !flag('escaped')) out.push({ id: 'module', icon: 'module', name: t('inv.module'), desc: t('inv.moduleDesc'), color: '#aaffff' });
    if (state.carryingBlock) out.push({ id: 'block', icon: 'block', name: t('inv.block'), desc: t('inv.blockDesc'), color: '#7dff6b' });
    if (flag('frag1')) out.push({ id: 'frag1', icon: 'note', name: t('inv.frag1'), desc: t('inv.frag1Desc'), color: '#ffe2b3' });
    if (flag('frag2')) out.push({ id: 'frag2', icon: 'note', tint: 0xffb347, name: t('inv.frag2'), desc: t('inv.frag2Desc', { d: codeDigit() }), color: '#ffb347' });
    if (flag('hasPaper') && !flag('gotMap')) out.push({ id: 'paper', icon: 'paper', name: t('inv.paper'), desc: t('inv.paperDesc'), color: '#efe8ff', count: 3 });
    if (flag('gotMap') && !flag('secretOpen')) out.push({ id: 'map', icon: 'map_printout', name: t('inv.map'), desc: t('inv.mapDesc'), color: '#b6ff9e' });
    if (flag('chestCode') && !flag('chestOpen')) out.push({ id: 'code', icon: 'code_note', name: t('inv.code'), desc: t('inv.codeDesc', { code: state.chestCode }), color: '#9fe8ff' });
    for (const junk of ['mug', 'cursor']) {
      if ((state.items[junk] ?? 0) > 0) out.push({ id: junk, icon: junk, name: t(`inv.${junk}`), desc: t(`inv.${junk}Desc`), color: '#ff9ad5' });
    }
    return out;
  }

  private invSel: string | null = null;
  private invRow = 0;

  /**
   * Inventory: the selected item's picture and description on top (with a USE button
   * when it can be used), a scrollable grid of item tiles below.
   */
  private openInventory(): void {
    if (this.dlgReq) return;
    if (this.overlayKind !== 'inventory') {
      sfx.click();
      this.invRow = 0;
    }
    const c = this.openOverlay('inventory', t('inv.title'), NEON.violet, 820);
    const top = c.getData('top') as number;
    const entries = this.inventoryEntries();
    if (!entries.some((e) => e.id === this.invSel)) this.invSel = null;
    const sel = entries.find((e) => e.id === this.invSel) ?? entries[0];
    this.invSel = sel?.id ?? null;

    // Detail panel.
    const dx = 50, dy = top + 62, dw = 440, dh = 196;
    c.add(panelGfx(this, dx, dy, dw, dh, sel ? sel.color : NEON.violet, 0.6, 12));
    if (sel) {
      c.add(panelGfx(this, dx + 14, dy + 14, 104, 104, sel.color, 0.9, 12));
      const big = this.add.image(dx + 66, dy + 66, sel.icon);
      big.setScale(Math.min(78 / big.width, 78 / big.height, 1.8));
      if (sel.tint) big.setTint(sel.tint);
      c.add(big);
      const nm = label(this, dx + 134, dy + 16, sel.count !== undefined ? `${sel.name}  ×${sel.count}` : sel.name, 19, sel.color, true);
      nm.setWordWrapWidth(dw - 150);
      const ds = label(this, dx + 134, dy + 18 + nm.height + 6, sel.desc, 15, '#e3d8ff');
      ds.setWordWrapWidth(dw - 150);
      c.add([nm, ds]);
      if (sel.gain) c.add(button(this, dx + dw - 76, dy + dh - 34, 120, 46, t('hud.use'), sel.color, () => this.useItem(sel.id, sel.gain!), 17).container);
    } else {
      const hint = label(this, dx + dw / 2, dy + dh / 2, t('inv.pick'), 16, '#a99ccc').setOrigin(0.5);
      c.add(hint);
    }

    // Grid of tiles.
    c.add(label(this, 56, top + 272, t('inv.items'), 14, NEON.violet, true));
    c.add(label(this,480,top+272,String(entries.length).padStart(2,'0'),14,'#adc3cd',true).setOrigin(1,0));
    const cols = 4, size = 92, gap = 12, rowsVisible = 4;
    const gx = 56, gy = top + 298;
    const rows = Math.max(1, Math.ceil(entries.length / cols));
    const maxRow = Math.max(0, rows - rowsVisible);
    this.invRow = Math.min(Math.max(0, this.invRow), maxRow);
    for (let r = 0; r < rowsVisible; r++) {
      for (let k = 0; k < cols; k++) {
        const x = gx + k * (size + gap), y = gy + r * (size + gap);
        const e = entries[(r + this.invRow) * cols + k];
        if (!e) {
          // Empty slot.
          const g = this.add.graphics();
          g.lineStyle(1, hex(NEON.violet), 0.25);
          g.strokeRoundedRect(x, y, size, size, 10);
          c.add(g);
          continue;
        }
        const on = e.id === this.invSel;
        const g = this.add.graphics();
        g.fillStyle(hex(e.color), on ? 0.28 : 0.1);
        g.fillRoundedRect(x, y, size, size, 10);
        g.lineStyle(on ? 3 : 2, hex(e.color), on ? 1 : 0.7);
        g.strokeRoundedRect(x, y, size, size, 10);
        const ic = this.add.image(x + size / 2, y + size / 2 - 4, e.icon);
        ic.setScale(Math.min(62 / ic.width, 62 / ic.height, 1.5));
        if (e.tint) ic.setTint(e.tint);
        c.add([g, ic]);
        if (e.count !== undefined) c.add(label(this, x + size - 8, y + size - 6, `×${e.count}`, 14, '#ffffff', true).setOrigin(1, 1));
        const z = this.add.zone(x, y, size, size).setOrigin(0).setInteractive({ useHandCursor: true });
        z.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
          ev.stopPropagation();
          sfx.click();
          this.invSel = e.id;
          this.openInventory();
        });
        c.add(z);
      }
    }
    // Scroll bar (for when Pix carries more than fits).
    const tx = gx + cols * (size + gap) + 2, th = rowsVisible * (size + gap) - gap;
    const bar = this.add.graphics();
    bar.fillStyle(hex(NEON.violet), 0.15);
    bar.fillRoundedRect(tx, gy, 8, th, 4);
    const thumbH = Math.max(30, (th * rowsVisible) / Math.max(rows, rowsVisible));
    const thumbY = gy + (maxRow ? ((th - thumbH) * this.invRow) / maxRow : 0);
    bar.fillStyle(hex(NEON.violet), maxRow ? 0.9 : 0.35);
    bar.fillRoundedRect(tx, thumbY, 8, thumbH, 4);
    c.add(bar);
    const scroll = (d: number): void => {
      const n = Math.min(Math.max(0, this.invRow + d), maxRow);
      if (n === this.invRow) return;
      this.invRow = n;
      this.openInventory();
    };
    const track = this.add.zone(tx - 10, gy, 28, th).setOrigin(0).setInteractive({ useHandCursor: true });
    track.on('pointerdown', (p: Phaser.Input.Pointer, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      scroll(p.y - this.oy < thumbY ? -1 : 1);
    });
    c.add(track);
    c.setData('scroll', scroll);
    this.closeButton(c);
  }

  private useItem(kind: string, gain: number): void {
    if ((state.items[kind] ?? 0) <= 0) return;
    if (state.energy >= MAX_ENERGY) {
      this.toast(t('toast.energyFull'), '#9fe8ff');
      return;
    }
    state.items[kind] -= 1;
    state.energy = Math.min(MAX_ENERGY, state.energy + gain);
    sfx.success();
    this.toast(t('toast.energyUp', { n: state.energy }), '#7dff6b');
    saveGame();
    this.refresh();
    this.openInventory();
  }

  private openPause(): void {
    if (this.dlgReq) return;
    sfx.click();
    const c = this.openOverlay('pause', t('pause.title'), NEON.violet, 420);
    const top = c.getData('top') as number;
    c.add(button(this, GAME_W / 2, top + 110, 380, 60, t('pause.resume'), NEON.cyan, () => this.closeOverlay()).container);
    c.add(button(this, GAME_W / 2, top + 190, 380, 60, t('pause.settings'), NEON.amber, () => this.openSettings()).container);
    c.add(button(this, GAME_W / 2, top + 270, 380, 60, t('pause.quit'), NEON.pink, () => {
      saveGame();
      this.closeOverlay();
      this.scene.stop('Game');
      this.scene.start('Menu');
    }, 16).container);
  }

  private openSettings(): void {
    const c = this.openOverlay('settings', t('settings.title'), NEON.amber, 620);
    const top = c.getData('top') as number;
    const row = (y: number, name: string, value: string, onClick: () => void): void => {
      c.add(label(this, 60, y - 12, name, 18, '#f3e6ff', true));
      c.add(button(this, 390, y, 170, 48, value, NEON.cyan, onClick).container);
    };
    row(top + 110, t('settings.language'), settings.lang === 'en' ? 'ENGLISH' : 'POLSKI', () => {
      settings.lang = settings.lang === 'en' ? 'pl' : 'en';
      saveSettings();
      this.refresh();
      bus.emit('settings:changed');
      this.openSettings();
    });
    row(top + 180, t('settings.sound'), settings.sound ? t('settings.on') : t('settings.off'), () => {
      settings.sound = !settings.sound;
      saveSettings();
      this.openSettings();
    });
    row(top + 250, t('settings.fullscreen'), this.scale.isFullscreen ? t('settings.on') : t('settings.off'), () => {
      this.scale.toggleFullscreen();
      this.time.delayedCall(300, () => this.openSettings());
    });
    row(top + 320, t('settings.pad'), this.padVisible() ? t('settings.on') : t('settings.off'), () => {
      this.togglePad();
      this.openSettings();
    });
    row(top + 390, t('settings.voice'), voiceLabel(t('settings.off')), () => {
      nextVoiceLevel();
      saveSettings();
      this.openSettings();
    });
    c.add(label(this, 60, top + 460 - 12, t('settings.music'), 18, '#f3e6ff', true));
    const mv = label(this, 390, top + 460, musicLabel(t('settings.off')), 18, '#ffffff', true).setOrigin(0.5);
    const step = (d: number): void => {
      changeMusic(d);
      saveSettings();
      music.apply();
      mv.setText(musicLabel(t('settings.off')));
    };
    c.add(mv);
    c.add(button(this, 325, top + 460, 48, 48, '−', NEON.cyan, () => step(-1), 24).container);
    c.add(button(this, 455, top + 460, 48, 48, '+', NEON.cyan, () => step(1), 24).container);
    c.add(button(this, GAME_W / 2, top + 540, 220, 50, t('settings.back'), NEON.violet, () => this.openPause()).container);
  }

  /** Pix was deleted: the only way on is to start the level again. */
  private openGameOver(): void {
    this.closeDialogUI();
    const c = this.openOverlay('gameover', t('gameover.title'), NEON.red, 470);
    const top = c.getData('top') as number;
    const sub = label(this, GAME_W / 2, top + 76, t('gameover.text'), 17, '#ffd0d8').setOrigin(0.5, 0);
    sub.setWordWrapWidth(400);
    sub.setAlign('center');
    const quote = label(this, GAME_W / 2, top + 180, t('gameover.quote'), 16, '#c9b8ff').setOrigin(0.5, 0);
    quote.setFontStyle('italic');
    quote.setWordWrapWidth(400);
    quote.setAlign('center');
    c.add([sub, quote]);
    c.add(button(this, GAME_W / 2, top + 310, 360, 62, t('gameover.restart'), NEON.cyan, () => {
      sfx.click();
      this.overlay = null;
      this.scene.stop('Game');
      this.scene.start('Game');
    }, 19).container);
    c.add(button(this, GAME_W / 2, top + 392, 360, 52, t('gameover.menu'), NEON.violet, () => {
      this.overlay = null;
      this.scene.stop('Game');
      this.scene.start('Menu');
    }).container);
  }

  /** On-screen keypad for typed answers (calculator tasks, chest code). Keys can also be typed. */
  private openKeypad(req: KeypadRequest): void {
    const c = this.openOverlay('keypad', req.title, req.color, 640);
    const top = c.getData('top') as number;
    let value = '';
    let done = false;
    const finish = (v: string | null): void => {
      if (done) return;
      done = true;
      this.input.keyboard?.off('keydown', onKey);
      this.overlayKind = null;
      this.closeOverlay();
      req.resolve(v);
    };
    c.setData('cancel', () => finish(null));
    const q = label(this, GAME_W / 2, top + 66, req.prompt, 24, '#ffffff', true).setOrigin(0.5, 0);
    q.setFontFamily(MONO);
    const box = panelGfx(this, 90, top + 112, 360, 60, req.color, 0.9, 10);
    const disp = label(this, GAME_W / 2, top + 142, '', 30, '#ffe14d', true).setOrigin(0.5);
    disp.setFontFamily(MONO);
    c.add([q, box, disp]);
    const show = (): void => {
      disp.setText(value.length ? value : '_');
    };
    const press = (k: string): void => {
      if (value.length >= req.maxLen) return;
      value += k;
      sfx.blip();
      show();
    };
    const del = (): void => {
      value = value.slice(0, -1);
      sfx.click();
      show();
    };
    const keys = req.keys;
    const cols = keys.length <= 2 ? 2 : 4;
    const kw = keys.length <= 2 ? 150 : 84, kh = keys.length <= 2 ? 110 : 62;
    const gx = GAME_W / 2 - ((cols - 1) * (kw + 12)) / 2;
    keys.forEach((k, n) => {
      const x = gx + (n % cols) * (kw + 12), y = top + 230 + Math.floor(n / cols) * (kh + 10);
      c.add(button(this, x, y, kw, kh, k, req.color, () => press(k), keys.length <= 2 ? 40 : 24).container);
    });
    const rowsN = Math.ceil(keys.length / cols);
    const by = Math.min(top + 590, top + 230 + rowsN * (kh + 10) + 30);
    c.add(button(this, 120, by, 130, 52, '⌫', NEON.pink, del, 22).container);
    c.add(button(this, 270, by, 130, 52, 'OK', NEON.green, () => finish(value), 20).container);
    c.add(button(this, 420, by, 130, 52, t('hud.close'), NEON.violet, () => finish(null), 15).container);
    const onKey = (e: KeyboardEvent): void => {
      const k = e.key.toUpperCase();
      if (keys.includes(k)) press(k);
      else if (e.key === 'Backspace') del();
      else if (e.key === 'Enter') finish(value);
      else if (e.key === 'Escape') finish(null);
    };
    this.input.keyboard?.on('keydown', onKey);
    show();
  }

  private openLock(): void {
    const c = this.openOverlay('lock', t('lock.title'), '#ff5a3d', 560);
    const top = c.getData('top') as number;
    const hint = label(this, GAME_W / 2, top + 66, t('lock.hint'), 15, '#ffd0c4').setOrigin(0.5, 0);
    hint.setWordWrapWidth(420);
    hint.setAlign('center');
    c.add(hint);
    const values = [8, 4, 2, 1];
    const on = [false, false, false, false];
    const lamps = this.add.graphics();
    const bin = label(this, GAME_W / 2, top + 210, '', 30, '#ffe14d', true).setOrigin(0.5);
    bin.setFontFamily(MONO);
    const status = label(this, GAME_W / 2, top + 400, '', 22, '#ffffff', true).setOrigin(0.5);
    c.add([lamps, bin, status]);
    const drawLamps = (): void => {
      lamps.clear();
      for (let k = 0; k < 4; k++) {
        const x = 150 + k * 80, y = top + 150;
        lamps.fillStyle(on[k] ? 0xffe14d : 0x3a2a20, 1);
        lamps.fillCircle(x, y, 20);
        lamps.lineStyle(2, on[k] ? 0xfff3a8 : 0x6a4a3a, 1);
        lamps.strokeCircle(x, y, 20);
      }
      bin.setText(on.map((v) => (v ? '1' : '0')).join(' '));
    };
    const switches: { setLabel(s: string): void }[] = [];
    values.forEach((v, k) => {
      const b = button(this, 150 + k * 80, top + 300, 66, 90, String(v), NEON.amber, () => {
        on[k] = !on[k];
        sfx.click();
        drawLamps();
      }, 26);
      switches.push(b);
      c.add(b.container);
    });
    drawLamps();
    c.add(button(this, 165, top + 490, 190, 54, t('lock.open'), NEON.green, () => {
      const code = values.reduce((sum, v, k) => sum + (on[k] ? v : 0), 0);
      const ok = code === state.code;
      status.setText(ok ? t('lock.right') : t('lock.wrong')).setColor(ok ? '#7dff6b' : '#ff5470');
      bus.emit('lock:result', code);
      this.time.delayedCall(ok ? 700 : 650, () => this.closeOverlay());
    }).container);
    c.add(button(this, 375, top + 490, 190, 54, t('hud.close'), NEON.violet, () => this.closeOverlay()).container);
  }

  // ---------------------------------------------------------------- intro

  private playIntro(): void {
    const c = this.add.container(this.ox, this.oy).setDepth(100);
    this.introBox = c;
    const bg = this.add.rectangle(-3000, -3000, 8000, 8000, 0x000000, 1).setOrigin(0).setInteractive();
    c.add(bg);
    const lines = ['intro.1', 'intro.2', 'intro.3', 'intro.4', 'intro.5', 'intro.6'];
    const texts: Phaser.GameObjects.Text[] = [];
    lines.forEach((_k, n) => {
      const tx = label(this, 40, 330 + n * 40, '', 18, n === 5 ? '#ff9ad5' : '#7ffcff');
      tx.setFontFamily(MONO);
      texts.push(tx);
      c.add(tx);
    });
    const skip = label(this, GAME_W / 2, GAME_H - 60, t('intro.skip'), 13, 'rgba(201,184,255,0.6)').setOrigin(0.5);
    c.add(skip);
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      this.tweens.add({
        targets: c, alpha: 0, duration: 700,
        onComplete: () => {
          c.destroy();
          this.introBox = null;
          bus.emit('intro:done');
        },
      });
    };
    bg.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Stop) => {
      ev.stopPropagation();
      finish();
    });
    this.input.keyboard?.once('keydown', finish);
    let n = 0;
    const next = (): void => {
      if (done) return;
      if (n >= lines.length) {
        this.time.delayedCall(900, finish);
        return;
      }
      const full = t(lines[n]);
      const tx = texts[n];
      let k = 0;
      this.time.addEvent({
        delay: 28, repeat: full.length - 1,
        callback: () => {
          if (done) return;
          k++;
          tx.setText(full.slice(0, k) + (k < full.length ? '█' : ''));
          if (k % 3 === 0) sfx.blip();
          if (k >= full.length) {
            n++;
            this.time.delayedCall(n === 5 ? 900 : 350, next);
          }
        },
      });
    };
    this.time.delayedCall(400, next);
  }

  // --------------------------------------------------------------- update

  update(_time: number, delta: number): void {
    // Typewriter effect.
    if (this.dlgReq && this.dlgBody && this.dlgShown < this.dlgFull.length) {
      const before = Math.floor(this.dlgShown);
      this.dlgShown = Math.min(this.dlgFull.length, this.dlgShown + (delta / 1000) * 55);
      const now = Math.floor(this.dlgShown);
      if (now !== before) {
        this.dlgBody.setText(this.dlgFull.slice(0, now));
        if (now % 3 === 0) sfx.blip();
      }
      if (this.dlgShown >= this.dlgFull.length && !this.dlgChoicesOn) this.dlgMore?.setAlpha(1);
    }

    const JD = Phaser.Input.Keyboard.JustDown;
    if (this.dlgReq) {
      const n = this.dlgReq.choices?.length ?? 0;
      if (this.dlgChoicesOn && n) {
        if (this.keyUp.some((k) => JD(k))) this.selectChoice((this.dlgSel + n - 1) % n);
        if (this.keyDown.some((k) => JD(k))) this.selectChoice((this.dlgSel + 1) % n);
      }
      if (this.keyAdvance.some((k) => JD(k))) this.advanceDialog();
      this.keyNums.forEach((k, idx) => {
        if (JD(k) && this.dlgChoicesOn && this.dlgReq?.choices && idx < this.dlgReq.choices.length) this.finishDialog(this.dlgReq.choices[idx].id);
      });
    } else if (this.overlay) {
      if (JD(this.keyEsc) && this.overlayKind !== 'gameover' && this.overlayKind !== 'keypad') this.closeOverlay();
    } else {
      if (JD(this.keyEsc)) this.openPause();
      if (JD(this.keyJ)) this.openMissions();
      if (JD(this.keyI)) this.openInventory();
      if (JD(this.keyC)) this.togglePad();
      if (JD(this.keyM)) this.toggleMinimap();
    }

    this.drawMinimapDynamic();

    // Red alarm border while a Scanner is chasing.
    this.alarm.clear();
    if (this.alarmOn) {
      const a = 0.35 + Math.sin(this.time.now / 120) * 0.25;
      this.alarm.lineStyle(14, 0xff2846, a);
      this.alarm.strokeRect(7, 7, this.W - 14, this.H - 14);
    }
  }
}

export const UI_FONT = FONT;
