import Phaser from 'phaser';
import { makeFloor, makeWalls, makeHeaps, makeProps } from '../art/environment';
import { makeCharacters } from '../art/characters';
import { loadVoices } from '../systems/voice';
import { makeDetails, makeExtraProps } from '../art/props';
import { makeExpansion } from '../art/expansion';

/** Generates every texture in code (no image files) and opens the main menu. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    makeFloor(this);
    makeWalls(this);
    makeHeaps(this);
    makeProps(this);
    makeCharacters(this);
    void loadVoices();
    makeExtraProps(this);
    makeDetails(this);
    makeExpansion(this);
    this.scene.start('Menu');
  }
}
