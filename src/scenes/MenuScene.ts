import Phaser from 'phaser';
import { FONT, GAME_H, GAME_W, NEON } from '../config';
import { t } from '../i18n';
import { hasSave, loadGame, startNewGame, state } from '../systems/state';
import { settings, saveSettings, nextVoiceLevel, voiceLabel, musicLabel, changeMusic } from '../systems/settings';
import { music } from '../systems/music';
import { sfx } from '../systems/audio';
import { button, centerDesign, label, panelGfx } from './ui';

export class MenuScene extends Phaser.Scene {
  private layer!: Phaser.GameObjects.Container;

  constructor() {
    super('Menu');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#07040f');
    centerDesign(this);
    this.drawBackdrop();
    this.layer = this.add.container(0, 0);
    this.buildMain();
    this.cameras.main.fadeIn(500, 0, 0, 0);
  }

  private drawBackdrop(): void {
    const g = this.add.graphics();
    // Horizon glow.
    for (let k = 0; k < 40; k++) {
      g.fillStyle(0xff5a8a, 0.012);
      g.fillEllipse(GAME_W / 2, 620, 1800 - k * 36, 260 - k * 5);
    }
    // Perspective grid of the desert.
    g.lineStyle(1, 0x9b7bff, 0.25);
    for (let k = 0; k < 20; k++) {
      const y = 620 + Math.pow(k / 13, 2) * 340;
      g.lineBetween(-1400, y, GAME_W + 1400, y);
    }
    for (let k = -30; k <= 30; k++) {
      g.lineBetween(GAME_W / 2 + k * 14, 620, GAME_W / 2 + k * 120, GAME_H + 400);
    }
    // Floating junk shapes.
    const cols = [NEON.pink, NEON.cyan, NEON.green, NEON.amber, NEON.violet];
    for (let k = 0; k < 16; k++) {
      const s = this.add.graphics();
      const col = Phaser.Display.Color.HexStringToColor(cols[k % 5]).color;
      s.lineStyle(2, col, 0.6);
      const size = 8 + (k % 4) * 5;
      if (k % 3 === 0) s.strokeRect(-size, -size, size * 2, size * 2);
      else if (k % 3 === 1) s.strokeTriangle(0, -size, size, size, -size, size);
      else s.strokeCircle(0, 0, size);
      s.setPosition(30 + ((k * 137) % 480), 640 + ((k * 89) % 300));
      this.tweens.add({ targets: s, y: s.y - 10 - (k % 3) * 6, angle: (k % 2 ? 1 : -1) * 20, duration: 1800 + k * 120, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const pix = this.add.image(GAME_W / 2, 600, 'pix_0').setOrigin(0.4, 0.87).setScale(1.6);
    this.tweens.add({ targets: pix, y: 592, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.time.addEvent({ delay: 2600, loop: true, callback: () => { pix.setTexture('pix_0_blink'); this.time.delayedCall(140, () => pix.setTexture('pix_0')); } });
  }

  private buildMain(): void {
    this.layer.removeAll(true);
    const title = this.add.text(GAME_W / 2, 170, 'KERNEL', {
      fontFamily: FONT, fontSize: '92px', fontStyle: 'bold', color: '#e8ffff',
    }).setOrigin(0.5);
    title.setShadow(0, 0, NEON.cyan, 26, true, true);
    title.setLetterSpacing(8);
    const sub = label(this, GAME_W / 2, 248, t('menu.subtitle'), 30, NEON.pink, true).setOrigin(0.5);
    sub.setShadow(0, 0, NEON.pink, 16, true, true);
    sub.setLetterSpacing(14);
    const part = label(this, GAME_W / 2, 290, t('menu.part'), 14, '#c9b8ff', true).setOrigin(0.5);
    part.setLetterSpacing(6);
    this.layer.add([title, sub, part]);
    this.tweens.add({ targets: title, alpha: 0.85, duration: 120, yoyo: true, repeat: -1, repeatDelay: 3200 });

    let y = 700;
    if (hasSave()) {
      this.layer.add(button(this, GAME_W / 2, y, 320, 60, t('menu.continue'), NEON.cyan, () => this.continueGame()).container);
      y += 76;
    }
    this.layer.add(button(this, GAME_W / 2, y, 320, 60, t('menu.newGame'), NEON.amber, () => this.newGame()).container);
    y += 76;
    this.layer.add(button(this, GAME_W / 2, y, 320, 60, t('menu.settings'), NEON.violet, () => this.openSettings()).container);
    this.layer.add(label(this, GAME_W / 2, GAME_H - 30, t('menu.footer'), 13, 'rgba(201,184,255,0.7)').setOrigin(0.5));
  }

  private start(sceneKey: string): void {
    sfx.unlock();
    sfx.click();
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(sceneKey));
  }

  private continueGame(): void {
    if (!loadGame()) return this.newGame();
    this.start(state.chapter === 'ch1_done' ? 'End' : 'Game');
  }

  private newGame(): void {
    if (!hasSave()) {
      startNewGame();
      this.start('Game');
      return;
    }
    this.layer.removeAll(true);
    const box = panelGfx(this, 50, 600, 440, 220, NEON.amber, 0.95, 16);
    const q = label(this, GAME_W / 2, 640, t('menu.confirmNew'), 18, '#f3e6ff', true).setOrigin(0.5, 0);
    q.setWordWrapWidth(380);
    q.setAlign('center');
    this.layer.add([box, q]);
    this.layer.add(button(this, 170, 770, 160, 54, t('menu.yes'), NEON.pink, () => {
      startNewGame();
      this.start('Game');
    }).container);
    this.layer.add(button(this, 370, 770, 160, 54, t('menu.no'), NEON.cyan, () => this.buildMain()).container);
  }

  private openSettings(): void {
    sfx.unlock();
    this.layer.removeAll(true);
    const box = panelGfx(this, 40, 500, 460, 450, NEON.amber, 0.95, 16);
    const tt = label(this, GAME_W / 2, 518, t('settings.title'), 24, NEON.amber, true).setOrigin(0.5, 0);
    this.layer.add([box, tt]);
    const row = (y: number, name: string, value: string, fn: () => void): void => {
      this.layer.add(label(this, 70, y - 12, name, 18, '#f3e6ff', true));
      this.layer.add(button(this, 380, y, 170, 48, value, NEON.cyan, fn).container);
    };
    row(585, t('settings.language'), settings.lang === 'en' ? 'ENGLISH' : 'POLSKI', () => {
      settings.lang = settings.lang === 'en' ? 'pl' : 'en';
      saveSettings();
      this.openSettings();
    });
    row(643, t('settings.sound'), settings.sound ? t('settings.on') : t('settings.off'), () => {
      settings.sound = !settings.sound;
      saveSettings();
      this.openSettings();
    });
    row(701, t('settings.fullscreen'), this.scale.isFullscreen ? t('settings.on') : t('settings.off'), () => {
      this.scale.toggleFullscreen();
      this.time.delayedCall(300, () => this.openSettings());
    });
    row(759, t('settings.voice'), voiceLabel(t('settings.off')), () => {
      nextVoiceLevel();
      saveSettings();
      this.openSettings();
    });
    this.layer.add(label(this, 70, 817 - 12, t('settings.music'), 18, '#f3e6ff', true));
    const mv = label(this, 380, 817, musicLabel(t('settings.off')), 18, '#ffffff', true).setOrigin(0.5);
    const step = (d: number): void => {
      changeMusic(d);
      saveSettings();
      music.apply();
      mv.setText(musicLabel(t('settings.off')));
    };
    this.layer.add(mv);
    this.layer.add(button(this, 315, 817, 48, 48, '−', NEON.cyan, () => step(-1), 24).container);
    this.layer.add(button(this, 445, 817, 48, 48, '+', NEON.cyan, () => step(1), 24).container);
    this.layer.add(button(this, GAME_W / 2, 895, 200, 46, t('settings.back'), NEON.violet, () => this.buildMain()).container);
  }
}
