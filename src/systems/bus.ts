import Phaser from 'phaser';

/** Global event bus used by the game world and the HUD to talk to each other. */
export const bus = new Phaser.Events.EventEmitter();
