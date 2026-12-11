import Phaser from 'phaser';
import { GAME_H, GAME_W, NEON } from '../config';
import { t } from '../i18n';
import { makeCanvas } from '../art/canvas';
import { sfx } from '../systems/audio';
import { voice } from '../systems/voice';
import { button, centerDesign, label, panelGfx } from './ui';

/** Location 2, the Outskirts: a short glimpse of the city and the end of chapter 1. */
export class EndScene extends Phaser.Scene {
  constructor() {
    super('End');
  }

  private makeBackdrop(): void {
    if (this.textures.exists('outskirts')) this.textures.remove('outskirts');
    const { cv, ctx } = makeCanvas(GAME_W, GAME_H);
    const sky = ctx.createLinearGradient(0, 0, 0, GAME_H);
    sky.addColorStop(0, '#05030c');
    sky.addColorStop(0.55, '#1c0c2c');
    sky.addColorStop(0.62, '#3a1240');
    sky.addColorStop(1, '#0a0612');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, GAME_W, GAME_H);
    // Stars.
    for (let k = 0; k < 90; k++) {
      ctx.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.5})`;
      ctx.fillRect(Math.random() * GAME_W, Math.random() * 420, 1.5, 1.5);
    }
    // Giant progress bar over the city.
    ctx.save();
    ctx.strokeStyle = 'rgba(0,240,255,0.6)';
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    ctx.strokeRect(90, 150, 360, 22);
    ctx.fillStyle = 'rgba(0,240,255,0.5)';
    ctx.fillRect(94, 154, 250, 14);
    ctx.restore();
    // Skyline: buildings shaped like app windows.
    const cols = [NEON.cyan, NEON.pink, NEON.violet, NEON.amber];
    let x = -10;
    let k = 0;
    while (x < GAME_W + 10) {
      const w = 40 + ((k * 37) % 50);
      const h = 140 + ((k * 71) % 220);
      const col = cols[k % cols.length];
      const top = 560 - h;
      ctx.fillStyle = '#0d0818';
      ctx.fillRect(x, top, w, h);
      ctx.save();
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 1, top + 1, w - 2, h - 2);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(x + 1, top + 1, w - 2, 6);
      for (let wy = top + 16; wy < 550; wy += 14) {
        for (let wx = x + 6; wx < x + w - 8; wx += 10) {
          if (Math.random() < 0.45) ctx.fillRect(wx, wy, 5, 6);
        }
      }
      ctx.restore();
      x += w + 6;
      k++;
    }
    // Ground with a road.
    ctx.fillStyle = '#120a1a';
    ctx.fillRect(0, 560, GAME_W, GAME_H - 560);
    ctx.save();
    ctx.strokeStyle = 'rgba(155,123,255,0.35)';
    for (let n = 0; n < 12; n++) {
      const y = 560 + Math.pow(n / 11, 2) * 400;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(GAME_W, y);
      ctx.stroke();
    }
    ctx.restore();
    // Six's shop sign.
    ctx.save();
    ctx.fillStyle = '#1a0d22';
    ctx.fillRect(360, 470, 150, 90);
    ctx.strokeStyle = NEON.pink;
    ctx.shadowColor = NEON.pink;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2;
    ctx.strokeRect(360, 470, 150, 90);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillStyle = '#ffd0fa';
    ctx.textAlign = 'center';
    ctx.fillText(t('endScene.shop'), 435, 500);
    ctx.fillStyle = 'rgba(255,61,242,0.4)';
    ctx.fillRect(376, 515, 50, 45);
    ctx.restore();
    this.textures.addCanvas('outskirts', cv);
  }

  create(): void {
    this.makeBackdrop();
    centerDesign(this);
    // Stretch the backdrop so it also covers wide and tall screens.
    const bg = this.add.image(GAME_W / 2, GAME_H / 2, 'outskirts');
    const cover = (): void => {
      bg.setScale(Math.max(1, this.scale.width / GAME_W, this.scale.height / GAME_H));
    };
    cover();
    this.scale.on('resize', cover);
    this.events.once('shutdown', () => this.scale.off('resize', cover));
    this.cameras.main.fadeIn(1200, 255, 255, 255);
    const pix = this.add.image(220, 690, 'pix_0_happy').setOrigin(0.44, 0.87).setScale(1.3);
    const mol = this.add.image(140, 680, 'mol_0').setOrigin(0.5, 0.87).setScale(1.2);
    this.time.addEvent({ delay: 380, loop: true, callback: () => mol.setTexture(mol.texture.key === 'mol_0' ? 'mol_1' : 'mol_0') });
    this.tweens.add({ targets: pix, y: 684, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    const loc = label(this, GAME_W / 2, 230, t('endScene.location'), 16, '#c9b8ff', true).setOrigin(0.5).setAlpha(0);
    loc.setLetterSpacing(6);
    loc.setStroke('#05030c', 6);
    const name = label(this, GAME_W / 2, 262, t('endScene.name'), 38, '#ffffff', true).setOrigin(0.5).setAlpha(0);
    name.setStroke('#05030c', 8);
    name.setShadow(0, 0, NEON.pink, 18, true, true);
    this.tweens.add({ targets: [loc, name], alpha: 1, delay: 900, duration: 900 });

    const box = panelGfx(this, 20, 740, 500, 92, NEON.amber, 0.9, 14).setAlpha(0);
    const line = label(this, 40, 754, '', 18, '#f6ecff').setAlpha(0);
    line.setWordWrapWidth(460);
    const say = (sp: string, key: string, color: string, delay: number): void => {
      this.time.delayedCall(delay, () => {
        box.setAlpha(1);
        line.setAlpha(1).setColor(color).setText(`${t(sp)}: ${t(key)}`);
        sfx.blip();
        voice.play(key);
      });
    };
    say('sp.mol', 'endScene.mol', NEON.amber, 2200);
    say('sp.pix', 'endScene.pix', NEON.cyan, 5000);

    this.time.delayedCall(7600, () => {
      box.setAlpha(0);
      line.setAlpha(0);
      sfx.success();
      const done = label(this, GAME_W / 2, 790, t('endScene.complete'), 28, NEON.green, true).setOrigin(0.5).setAlpha(0);
      done.setShadow(0, 0, NEON.green, 14, true, true);
      const tbc = label(this, GAME_W / 2, 830, t('endScene.tbc'), 18, '#c9b8ff').setOrigin(0.5).setAlpha(0);
      this.tweens.add({ targets: [done, tbc], alpha: 1, duration: 800 });
      const b = button(this, GAME_W / 2, 900, 260, 54, t('endScene.menu'), NEON.cyan, () => {
        this.cameras.main.fadeOut(400, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start('Menu'));
      });
      b.container.setAlpha(0);
      this.tweens.add({ targets: b.container, alpha: 1, delay: 600, duration: 600 });
    });
  }
}
