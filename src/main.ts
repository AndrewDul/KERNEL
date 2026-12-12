import Phaser from 'phaser';
import { GAME_H, GAME_W } from './config';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';
import { EndScene } from './scenes/EndScene';
import { initMusic } from './systems/music';
import { HEIGHTS, ORIGINS } from './art/canvas';

// The game fills the whole browser window. 540 x 960 is the smallest area that is
// always visible; wider or taller screens simply show more of the world (EXPAND).
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_W,
  height: GAME_H,
  backgroundColor: '#07040f',
  scale: {
    mode: Phaser.Scale.EXPAND,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: true,
    roundPixels: false,
  },
  input: {
    activePointers: 3,
  },
  scene: [BootScene, MenuScene, GameScene, UIScene, EndScene],
});

initMusic();

// Handy for debugging in the browser console.
Object.assign(window, { game, ORIGINS, HEIGHTS });
