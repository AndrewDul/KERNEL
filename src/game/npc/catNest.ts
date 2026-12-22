import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, halt, mix, moveTo, type Script } from '../animation/script.js';
import { shortestAngle, type Vec2, type Walker } from '../movement.js';
import type { Random } from '../random.js';

/** Legowisko jednego kota. */
export interface CatNest {
  /** Miejsce na podłodze przed niskim brzegiem, do którego kot dochodzi sam. */
  approach: Vec2;
  /** Obrót legowiska. Niski brzeg jest od strony +Z. */
  yaw: number;
  /** Punkt w układzie legowiska, w metrach świata. */
  at: (x: number, y: number, z: number) => Vector3;
  /** Ugina poduszkę pod kotem i ją oddaje. */
  compress: () => void;
  recover: () => void;
}

/** Kot z punktu widzenia scenki w legowisku. */
export interface NestCat {
  walker: Walker;
  /** Wysokość łap nad podłogą. */
  setLift: (metres: number) => void;
  /** Bez `loop` klip gra raz. */
  play: (clip: string, options?: { loop?: boolean; fade?: number; speed?: number }) => void;
  overlay: (clip: string) => void;
  isClipDone: () => boolean;
  random: Random;
  /** Pix głaszcze kota, więc sen się nie kończy. */
  isHeld: () => boolean;
  /** Prędkość marszu w m/s i ta, przy której klip WALK gra w zwykłym tempie. */
  walkSpeed: number;
  pawSpeed: number;
}

/** Miejsce wybicia przed brzegiem i miejsce snu, w układzie legowiska. */
const JUMP_FROM = 0.98;
const BED = { y: 0.1, z: 0.02 };
const HOP = 0.24;

function* walkTo(cat: NestCat, target: Vec2, yaw: number): Script {
  const { walker } = cat;
  const from = { x: walker.x, z: walker.z, yaw: walker.yaw };
  const distance = Math.hypot(target.x - from.x, target.z - from.z);
  const turn = shortestAngle(from.yaw, yaw);
  const seconds = Math.max(distance / cat.walkSpeed, Math.abs(turn) / 2.4, 0.05);
  cat.play('WALK', {
    loop: true,
    fade: 0.18,
    speed: Math.max(0.8, Math.min(3, distance / seconds / cat.pawSpeed)),
  });
  yield* during(seconds, (share, dt) => {
    moveTo(walker, mix(from.x, target.x, share), mix(from.z, target.z, share), dt);
    walker.yaw = from.yaw + turn * ease(Math.min(1, share * 1.5));
  });
  halt(walker);
}

function* untilClipDone(cat: NestCat): Script {
  do {
    yield;
  } while (!cat.isClipDone());
}

/**
 * Cały pobyt w legowisku: podejście, wskok, obrót przodem do wyjścia, ułożenie się z ogonem
 * przy ciele, sen z drgającym uchem, pobudka, przeciągnięcie, wyskok i odejście.
 */
export function* sleepInNest(
  cat: NestCat,
  nest: CatNest,
  sleepTime: number,
  startsAsleep = false,
): Script {
  const { walker } = cat;
  const bed = nest.at(0, 0, BED.z);
  if (startsAsleep) {
    moveTo(walker, bed.x, bed.z, 0);
    walker.yaw = nest.yaw;
    cat.setLift(BED.y);
    nest.compress();
  } else {
    const edge = nest.at(0, 0, JUMP_FROM);
    yield* walkTo(cat, edge, nest.yaw + Math.PI);
    cat.play('NestJumpIn', { fade: 0.12 });
    let isDown = false;
    yield* during(0.9, (share) => {
      // Klatki 6–21 z 27 to lot, przedtem kot się przyczaja, a potem ląduje.
      const flight = Math.max(0, Math.min(1, (share * 27 - 6) / 15));
      const part = ease(flight);
      walker.x = mix(edge.x, bed.x, part);
      walker.z = mix(edge.z, bed.z, part);
      cat.setLift(BED.y * part + Math.sin(Math.PI * flight) * HOP);
      if (flight >= 1 && !isDown) {
        isDown = true;
        nest.compress();
      }
    });
    cat.setLift(BED.y);
    cat.play('NestTurn', { fade: 0.15 });
    const from = walker.yaw;
    yield* during(1.2, (share) => {
      walker.yaw = from + Math.PI * ease(Math.min(1, (share * 36) / 30));
    });
    walker.yaw = nest.yaw;
    cat.play('LIE_DOWN', { fade: 0.22 });
    yield* untilClipDone(cat);
  }

  cat.play('SLEEP', { loop: true, fade: startsAsleep ? 0 : 0.25 });
  cat.overlay('NestCurl');
  let left = sleepTime;
  let untilTwitch = 2.4 + cat.random() * 4;
  while (left > 0 || cat.isHeld()) {
    const dt = yield;
    left -= dt;
    untilTwitch -= dt;
    if (untilTwitch <= 0) {
      cat.overlay('EarTwitch');
      untilTwitch = 4 + cat.random() * 9;
    }
  }

  cat.play('WAKE_UP', { fade: 0.25 });
  yield* untilClipDone(cat);
  cat.play('Stretch', { fade: 0.2 });
  yield* untilClipDone(cat);
  cat.play('NestJumpOut', { fade: 0.15 });
  const edge = nest.at(0, 0, JUMP_FROM);
  let hasLeft = false;
  yield* during(1, (share) => {
    const flight = Math.max(0, Math.min(1, (share * 30 - 7) / 17));
    const part = ease(flight);
    walker.x = mix(bed.x, edge.x, part);
    walker.z = mix(bed.z, edge.z, part);
    cat.setLift(BED.y * (1 - part) + Math.sin(Math.PI * flight) * HOP);
    if (flight > 0 && !hasLeft) {
      hasLeft = true;
      nest.recover();
    }
  });
  cat.setLift(0);
  yield* walkTo(cat, nest.approach, nest.yaw);
}
