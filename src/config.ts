// Global constants shared by every scene.
export const GAME_W = 540;
export const GAME_H = 960;

// Isometric tile size in pixels (2:1 diamond).
export const TILE_W = 88;
export const TILE_H = 44;
export const HALF_W = TILE_W / 2;
export const HALF_H = TILE_H / 2;

// The Bin is a square map of MAP_N x MAP_N tiles (a bit more than 9 phone screens of area).
export const MAP_N = 72;

/** Size of the whole tile grid. Rooms inside buildings live beyond the Bin (i >= MAP_N), out of sight. */
export const WORLD_N = 160;

// Height of the Bin wall blocks in pixels.
export const WALL_H = 150;

export const NEON = {
  cyan: '#00f0ff',
  pink: '#ff3df2',
  green: '#7dff6b',
  amber: '#ffb347',
  violet: '#9b7bff',
  red: '#ff2846',
};

export const PLAYER_SPEED = 3.4; // tiles per second
export const PLAYER_RADIUS = 0.28; // tiles
export const MAX_ENERGY = 5;

export const SAVE_KEY = 'kernel.save.v1';
export const SETTINGS_KEY = 'kernel.settings';
export const SAVE_VERSION = 1;

export const FONT = '"Segoe UI", "Trebuchet MS", Roboto, Arial, sans-serif';
export const MONO = 'Consolas, "Courier New", monospace';
