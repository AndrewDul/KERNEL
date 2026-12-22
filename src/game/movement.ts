import { GAME_SCALE } from './gameScale.js';
import type { NavGrid } from './navGrid.js';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Walker {
  x: number;
  y: number;
  z: number;
  velocityX: number;
  velocityZ: number;
  /** Obrót wokół osi pionowej. Zero oznacza przód w stronę +Z. */
  yaw: number;
}

export interface Obstacle extends Vec2 {
  radius: number;
}

/** Prędkość Pixa w m/s. Dobrana do długości jego nóg, żeby stopy się nie ślizgały. */
export const WALK_SPEED = 1.7;
/** Bieg włączany klawiszem Ctrl albo przyciskiem na ekranie. */
export const RUN_SPEED = 3.3;
/** Promień kolizji Pixa: 0,32 m w modelu w skali 1. */
export const PIX_RADIUS = 0.32 * GAME_SCALE.pix;

/** Sposób poruszania się postaci. */
export interface Gait {
  speed: number;
  radius: number;
  acceleration: number;
  /** Obrót w stronę marszu: szybkość dochodzenia i największa prędkość w rad/s. */
  turnRate: number;
  maxTurn: number;
}

export const PIX_GAIT: Gait = {
  speed: WALK_SPEED,
  radius: PIX_RADIUS,
  acceleration: 9,
  turnRate: 12,
  maxTurn: 9,
};

export const PIX_RUN_GAIT: Gait = { ...PIX_GAIT, speed: RUN_SPEED, acceleration: 13 };

/** Dopuszczalne wejście w przeszkodę wynikające z dokładności siatki. */
const TOLERANCE = 0.04;

/**
 * Zamienia kierunek na ekranie (x w prawo, y w górę, długość do 1) na kierunek w świecie.
 * Kamera stoi po stronie +X i +Z, więc góra ekranu to −X i −Z.
 */
export function screenToWorld(x: number, y: number): Vec2 {
  return { x: (x - y) * Math.SQRT1_2, z: (-x - y) * Math.SQRT1_2 };
}

/** Tworzy postać stojącą na podłodze. */
export function createWalker(grid: NavGrid, x: number, z: number, yaw: number): Walker {
  return {
    x,
    y: grid.floorHeight(x, z) ?? 0,
    z,
    velocityX: 0,
    velocityZ: 0,
    yaw,
  };
}

/** Jeden krok symulacji. `direction` ma długość od 0 do 1. */
export function stepWalker(
  walker: Walker,
  direction: Vec2,
  grid: NavGrid,
  obstacles: readonly Obstacle[],
  dt: number,
  gait: Gait = PIX_GAIT,
): void {
  const isSteered = Math.hypot(direction.x, direction.z) > 0.05;
  const turn = isSteered ? shortestAngle(walker.yaw, Math.atan2(direction.x, direction.z)) : 0;
  const limit = gait.maxTurn * dt;
  walker.yaw += Math.max(-limit, Math.min(limit, turn * (1 - Math.exp(-gait.turnRate * dt))));
  // Przed obrotem w stronę marszu postać idzie wolniej, zamiast sunąć bokiem.
  const speed = gait.speed * Math.max(0.1, Math.min(1, Math.cos(turn) + 0.15));
  const changeX = direction.x * speed - walker.velocityX;
  const changeZ = direction.z * speed - walker.velocityZ;
  const change = Math.hypot(changeX, changeZ);
  const share = change === 0 ? 0 : Math.min(1, (gait.acceleration * dt) / change);

  const start = { x: walker.x, z: walker.z };
  const target = {
    x: start.x + (walker.velocityX + changeX * share) * dt,
    z: start.z + (walker.velocityZ + changeZ * share) * dt,
  };
  for (const obstacle of obstacles) {
    pushOutOfCircle(target, obstacle, gait.radius);
  }
  for (let i = 0; i < 4; i++) {
    const missing = gait.radius - grid.clearance(target.x, target.z);
    if (missing <= 0) {
      break;
    }
    const away = grid.awayFromObstacle(target.x, target.z);
    target.x += away.x * missing;
    target.z += away.z * missing;
  }
  if (isFree(target, grid, obstacles, gait.radius)) {
    walker.x = target.x;
    walker.z = target.z;
  }
  // Rzeczywista prędkość, żeby animacja zwalniała przy ścianie.
  walker.velocityX = (walker.x - start.x) / dt;
  walker.velocityZ = (walker.z - start.z) / dt;
  // Wypchnięcie z przeszkody to przesunięcie, a nie rozpęd. Bez limitu Pix, który po wczytaniu
  // gry stał w meblu albo w Mólu, odlatywał na drugi koniec placu.
  const moved = Math.hypot(walker.velocityX, walker.velocityZ);
  if (moved > gait.speed) {
    walker.velocityX *= gait.speed / moved;
    walker.velocityZ *= gait.speed / moved;
  }
  walker.y = grid.floorHeight(walker.x, walker.z) ?? walker.y;
}

/** Najkrótszy obrót z `from` do `to`, w zakresie od −π do π. */
export function shortestAngle(from: number, to: number): number {
  const turn = 2 * Math.PI;
  return ((((to - from + Math.PI) % turn) + turn) % turn) - Math.PI;
}

function isFree(
  point: Vec2,
  grid: NavGrid,
  obstacles: readonly Obstacle[],
  body: number,
): boolean {
  return (
    grid.clearance(point.x, point.z) >= body - TOLERANCE &&
    obstacles.every(
      ({ x, z, radius }) => Math.hypot(point.x - x, point.z - z) >= radius + body - TOLERANCE,
    )
  );
}

function pushOutOfCircle(point: Vec2, obstacle: Obstacle, body: number): void {
  const dx = point.x - obstacle.x;
  const dz = point.z - obstacle.z;
  const distance = Math.hypot(dx, dz);
  const minimum = obstacle.radius + body;
  if (distance < minimum && distance > 1e-6) {
    point.x = obstacle.x + (dx / distance) * minimum;
    point.z = obstacle.z + (dz / distance) * minimum;
  }
}
