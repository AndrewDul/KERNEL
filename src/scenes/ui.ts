import Phaser from 'phaser';
import { FONT, GAME_H, GAME_W } from '../config';

/** Small helpers for drawing neon UI panels and buttons. */
export function hex(c: string): number {
  return parseInt(c.replace('#', ''), 16);
}

export function panelGfx(scene: Phaser.Scene, x: number, y: number, w: number, h: number, color: string, alpha = 0.86, radius = 12): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(0x080614, alpha);
  g.fillRoundedRect(x, y, w, h, radius);
  g.lineStyle(2, hex(color), 0.75);
  g.strokeRoundedRect(x, y, w, h, radius);
  return g;
}

export function label(scene: Phaser.Scene, x: number, y: number, text: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
  return scene.add.text(x, y, text, {
    fontFamily: FONT,
    fontSize: `${size}px`,
    color,
    fontStyle: bold ? 'bold' : 'normal',
  });
}

export interface Button {
  container: Phaser.GameObjects.Container;
  text: Phaser.GameObjects.Text;
  setLabel(s: string): void;
}

/** A rectangular neon button. */
export function button(scene: Phaser.Scene, x: number, y: number, w: number, h: number, text: string, color: string, onClick: () => void, size = 18): Button {
  const c = scene.add.container(x, y);
  const g = scene.add.graphics();
  const draw = (hover: boolean): void => {
    g.clear();
    g.fillStyle(hex(color), hover ? 0.28 : 0.12);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 10);
    g.lineStyle(2, hex(color), 0.95);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 10);
  };
  draw(false);
  const tx = label(scene, 0, 0, text, size, '#ffffff', true).setOrigin(0.5);
  tx.setWordWrapWidth(w - 16);
  tx.setAlign('center');
  c.add([g, tx]);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });
  c.on('pointerover', () => draw(true));
  c.on('pointerout', () => draw(false));
  c.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
    ev.stopPropagation();
    onClick();
  });
  return { container: c, text: tx, setLabel: (s: string) => tx.setText(s) };
}

/**
 * Keep a 540 x 960 design area centred on screens of any shape
 * (used by the menu and the ending, which are laid out in design coordinates).
 */
export function centerDesign(scene: Phaser.Scene): void {
  const apply = (): void => {
    const cam = scene.cameras.main;
    cam.setScroll(-(scene.scale.width - GAME_W) / 2, -(scene.scale.height - GAME_H) / 2);
  };
  apply();
  scene.scale.on('resize', apply);
  scene.events.once('shutdown', () => scene.scale.off('resize', apply));
}
