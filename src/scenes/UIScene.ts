import Phaser from 'phaser';
import { FONT, GAME_H, GAME_W, MAX_ENERGY, MONO, NEON } from '../config';
import { t } from '../i18n';
import { bus } from '../systems/bus';
import { controls } from '../systems/controls';
import type { DialogRequest, Line } from '../systems/dialogue';
import { sfx } from '../systems/audio';
import { state, flag, codeDigit, saveGame } from '../systems/state';
import { currentObjective, taskList } from '../systems/quest';
import { settings, saveSettings } from '../systems/settings';
import { button, hex, label, panelGfx } from './ui';

const SPEAKER_COLOR: Record<string, string> = { mol: NEON.amber, pix: NEON.cyan, warden: '#ff9a5c', system: '#c9b8ff' };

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
  private invText!: Phaser.GameObjects.Text;
  private missionTitle!: Phaser.GameObjects.Text;
  private missionText!: Phaser.GameObjects.Text;
  private missionHint!: Phaser.GameObjects.Text;
  private padIcon!: Phaser.GameObjects.Graphics;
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
    this.keyNums = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'].map((k) => kb.addKey(k));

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
    on('intro', () => this.playIntro());
    on('gameover', () => this.openGameOver());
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
    c.add(this.tile(14, 36, 230, 50, NEON.cyan, () => this.openInventory()));
    this.energyGfx = this.add.graphics();
    this.energyLabel = label(this, 28, 66, '', 11, '#8ee9ff', true);
    this.bitsText = label(this, 232, 49, '', 20, '#b6ff9e', true).setOrigin(1, 0);
    c.add([this.energyGfx, this.energyLabel, this.bitsText]);
    // Inventory.
    c.add(this.tile(254, 36, 100, 50, NEON.violet, () => this.openInventory()));
    const bag = this.add.graphics();
    bag.lineStyle(2, hex(NEON.violet), 1);
    bag.strokeRoundedRect(264, 52, 18, 20, 4);
    bag.strokeRoundedRect(268, 46, 10, 8, 3);
    this.invText = label(this, 288, 53, '', 13, '#e2d6ff', true);
    c.add([bag, this.invText]);
    // Controller toggle and burger menu sit in the top-right corner.
    const mx = W - 86, cx = W - 176;
    c.add(this.tile(cx, 36, 80, 50, NEON.cyan, () => this.togglePad()));
    this.padIcon = this.add.graphics();
    c.add(this.padIcon);
    this.drawPadIcon(cx + 40, 61);
    c.add(this.tile(mx, 36, 72, 50, NEON.violet, () => this.openPause()));
    const burger = this.add.graphics();
    burger.fillStyle(hex('#c9b8ff'), 1);
    for (let k = 0; k < 3; k++) burger.fillRoundedRect(mx + 22, 50 + k * 9, 28, 4, 2);
    c.add(burger);
    // Missions tile.
    const mw = Math.min(512, W - 28);
    c.add(this.tile(14, 96, mw, 50, NEON.amber, () => this.openMissions()));
    this.missionTitle = label(this, 28, 102, '', 11, NEON.amber, true);
    this.missionText = label(this, 28, 119, '', 15, '#f3e6ff');
    this.missionHint = label(this, 14 + mw - 14, 104, '', 11, 'rgba(255,179,71,0.85)').setOrigin(1, 0);
    c.add([this.missionTitle, this.missionText, this.missionHint]);
  }

  private drawPadIcon(x: number, y: number): void {
    const g = this.padIcon;
    const on = this.padVisible();
    g.clear();
    const col = on ? hex(NEON.cyan) : 0x5a7c88;
    g.lineStyle(2, col, 1);
    g.fillStyle(col, on ? 0.25 : 0.08);
    g.fillRoundedRect(x - 22, y - 11, 44, 22, 10);
    g.strokeRoundedRect(x - 22, y - 11, 44, 22, 10);
    g.lineBetween(x - 14, y, x - 6, y);
    g.lineBetween(x - 10, y - 4, x - 10, y + 4);
    g.fillStyle(col, 1);
    g.fillCircle(x + 9, y - 3, 2.5);
    g.fillCircle(x + 14, y + 3, 2.5);
  }

  private togglePad(): void {
    settings.pad = !this.padVisible();
    saveSettings();
    sfx.click();
    this.resetJoy();
    this.buildPad();
    this.drawPadIcon(this.W - 136, 61);
    this.placePrompt();
    this.refresh();
  }

  private refresh(): void {
    const g = this.energyGfx;
    g.clear();
    for (let k = 0; k < MAX_ENERGY; k++) {
      const on = k < state.energy;
      g.fillStyle(on ? hex(NEON.cyan) : 0x163038, 1);
      g.fillRoundedRect(28 + k * 26, 48, 20, 11, 3);
    }
    this.energyLabel.setText(t('hud.energy'));
    this.bitsText.setText(`◆ ${state.bits}`);
    this.invText.setText(t('hud.inventory'));
    this.missionTitle.setText(`${t('hud.missions')} ▾`);
    this.missionText.setText(currentObjective());
    this.missionHint.setText(t('hud.tapList'));
    this.useLabel?.setText(t('hud.use'));
    this.dashLabel?.setText(t('hud.dash'));
    this.keysHint.setText(this.isTouch ? t('hud.tapHint') : t('hud.keys'));
    this.updatePadVisibility();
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
    this.keysHint?.setVisible(free && !(this.isTouch && this.padVisible()));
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
    bus.emit('moveTo', wp.x, wp.y);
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
    let y = this.H - 110;
    if (this.portrait && this.padVisible()) y = this.H - 290;
    this.promptPill.setPosition(this.W / 2, y);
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
    this.promptPill.setVisible(!this.dlg && !this.overlay);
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
        const tx = label(this, x0 + pad + 14, cy + rowH / 2 - 2, `${k + 1}.  ${t(ch.key)}`, 17, '#f3e6ff', true).setOrigin(0, 0.5);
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
    this.dlgSel = 0;
    this.dlgShown = this.dlgFull.length;
    this.renderDialog();
  }

  private finishDialog(choice: string): void {
    const req = this.dlgReq;
    sfx.click();
    this.closeDialogUI();
    controls.modal = !!this.overlay;
    if (this.promptValue) this.setPrompt(this.promptValue);
    if (req) req.resolve(choice);
  }

  private closeDialogUI(): void {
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
    c.add([dim, box, tt]);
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

  private openMissions(): void {
    if (this.dlgReq) return;
    sfx.click();
    const c = this.openOverlay('missions', t('missions.title'), NEON.amber, 560);
    const top = c.getData('top') as number;
    c.add(label(this, GAME_W / 2, top + 60, t('missions.chapter'), 15, '#c9b8ff').setOrigin(0.5, 0));
    let y = top + 104;
    for (const line of taskList()) {
      const mark = line.done ? '✓' : '○';
      const col = line.done ? '#7dff6b' : line.sub ? '#c9b8ff' : '#f3e6ff';
      const tx = label(this, line.sub ? 86 : 60, y, `${mark}  ${line.text}`, line.sub ? 14 : 17, col, !line.sub);
      tx.setWordWrapWidth(400);
      c.add(tx);
      y += tx.height + 14;
    }
    this.closeButton(c);
  }

  private openInventory(): void {
    if (this.dlgReq) return;
    sfx.click();
    const c = this.openOverlay('inventory', t('inv.title'), NEON.violet, 600);
    const top = c.getData('top') as number;
    const rows: { name: string; desc: string; color: string }[] = [];
    rows.push({ name: `${t('inv.bits')}: ${state.bits}`, desc: t('inv.bitsDesc'), color: '#b6ff9e' });
    if (flag('frag1')) rows.push({ name: t('inv.frag1'), desc: t('inv.frag1Desc'), color: '#ffe2b3' });
    if (flag('frag2')) rows.push({ name: t('inv.frag2'), desc: t('inv.frag2Desc', { d: codeDigit() }), color: '#ffb347' });
    if (state.carryingBlock) rows.push({ name: t('inv.block'), desc: t('inv.blockDesc'), color: '#7dff6b' });
    if (flag('hasModule') && !flag('escaped')) rows.push({ name: t('inv.module'), desc: t('inv.moduleDesc'), color: '#aaffff' });
    let y = top + 76;
    for (const r of rows) {
      const n = label(this, 60, y, r.name, 18, r.color, true);
      const d = label(this, 60, y + 26, r.desc, 14, '#d9ccff');
      d.setWordWrapWidth(410);
      c.add([n, d]);
      y += 34 + d.height + 14;
    }
    this.closeButton(c);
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
    const c = this.openOverlay('settings', t('settings.title'), NEON.amber, 550);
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
    c.add(button(this, GAME_W / 2, top + 470, 220, 50, t('settings.back'), NEON.violet, () => this.openPause()).container);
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
      if (JD(this.keyEsc) && this.overlayKind !== 'gameover') this.closeOverlay();
    } else {
      if (JD(this.keyEsc)) this.openPause();
      if (JD(this.keyJ)) this.openMissions();
      if (JD(this.keyI)) this.openInventory();
      if (JD(this.keyC)) this.togglePad();
    }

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
