import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Vector3 as Vector } from '@babylonjs/core/Maths/math.vector.js';
import { BodyPoser, createBodyPose, isNeutral, type Side } from '../../animation/bodyPose.js';
import { during, ease, halt, stepTo, type Puppet, type Script } from '../../animation/script.js';
import { GAME_SCALE } from '../../gameScale.js';
import { holdItem, reach, release, type Actor, type Body, type Grip, type ItemPose } from '../../home/gestures.js';
import { createWalker, shortestAngle, stepWalker, type Gait, type Obstacle, type Vec2, type WalkGrid } from '../../movement.js';
import { Navigator } from '../../navigator.js';
import type { StoryCharacter } from '../../npc/characters/storyCharacter.js';
import type { Pathfinder } from '../../pathfinder.js';
import type { Spot } from '../interiors.js';
import type { Prop } from './props.js';

const SIZE = GAME_SCALE.characters;
/** Od tej prędkości postać gra klip marszu. */
const WALKING = 0.1;
/** Tyle razy postać szuka obejścia, zanim przestanie czekać. */
const PATIENCE = 5;
/** Średnia szybkość obrotu w miejscu pracy, w radianach na sekundę. */
const TURNING = 2;
/** Od tego kąta postać obraca się w miejscu, zanim ruszy. */
const TURN_FIRST = 0.6;

/** Mierzy ciało postaci z kości w pozie spoczynkowej. Z tego wynika zasięg rąk. */
export function measureBody({ nodes, node }: StoryCharacter, depth: number): Body {
  node.computeWorldMatrix(true);
  const at = (name: string): Vector3 => {
    const bone = nodes.get(name);
    if (bone === undefined) {
      throw new Error(`Postać nie ma kości ${name}.`);
    }
    bone.computeWorldMatrix(true);
    return bone.getAbsolutePosition().subtract(node.position).scaleInPlace(1 / SIZE);
  };
  const shoulder = at('UpperArm_L');
  const elbow = at('Elbow_L');
  const wrist = at('Wrist_L');
  return {
    size: SIZE,
    shoulderX: Math.hypot(shoulder.x, shoulder.z),
    shoulderY: shoulder.y,
    hips: at('Thigh_L').y,
    waist: at('Torso').y,
    arm: Vector.Distance(shoulder, elbow) + Vector.Distance(elbow, wrist),
    hand: Vector.Distance(wrist, at('Middle_2_L')) * 1.4,
    seatBase: at('Thigh_L').y * 0.8,
    hopTime: 1,
    hopHeight: 0.1,
    walkSpeed: 0.5,
    depth,
    gap: 0.6,
    doorRadius: 0.3,
  };
}

export interface AgentWorld {
  grid: WalkGrid;
  pathfinder: Pathfinder;
  /** Wszyscy inni, którzy mogą stać na drodze. */
  others: () => readonly Obstacle[];
}

/**
 * Mieszkaniec, który pracuje: chodzi po wolnych trasach, ustępuje, sięga i przenosi rzeczy.
 * Scenki to te same generatory co u Pixa, więc oba systemy dzielą chwyty i zasięg rąk.
 */
export class Agent {
  readonly character: StoryCharacter;
  readonly actor: Actor;
  readonly #world: AgentWorld;
  readonly #navigator: Navigator;
  readonly #gait: Gait;
  readonly #poser: BodyPoser;
  readonly #clip: string;
  readonly #stride: number;
  #script: Script | undefined;
  /** Rzecz trzymana między ruchami, na przykład taca. Wołane co klatkę po scence. */
  carry: ((dt: number) => void) | undefined;
  /** Patrzy na Pixa bez przerw, na przykład podczas rozmowy. */
  isAttentive = false;
  /** Klip spoczynku, gdy scenka nic nie gra. */
  #isPlaying = false;

  constructor(character: StoryCharacter, world: AgentWorld, start: Vec2 & { yaw: number }, options: { speed: number; radius: number; depth: number }) {
    this.character = character;
    this.#world = world;
    this.#navigator = new Navigator(world.pathfinder);
    this.#gait = { speed: options.speed, radius: options.radius, acceleration: 3.2, turnRate: 5, maxTurn: 2.4 };
    this.#clip = character.member.model;
    this.#stride = (character.clips[`${this.#clip}_Walk`]?.speed ?? 0.4) * SIZE;
    const puppet: Puppet = {
      walker: createWalker(world.grid, start.x, start.z, start.yaw),
      lift: 0,
      pose: createBodyPose(),
    };
    this.#poser = new BodyPoser(character.node, character.nodes);
    this.actor = { who: 'pix', puppet, body: { ...measureBody(character, options.depth), walkSpeed: options.speed * 0.7 } };
    character.onPosed = () => {
      if (!isNeutral(puppet.pose)) {
        this.#poser.apply(puppet.pose);
      }
    };
    this.#place();
  }

  get obstacle(): Obstacle {
    const { x, z } = this.actor.puppet.walker;
    return { x, z, radius: this.#gait.radius };
  }

  get isBusy(): boolean {
    return this.#script !== undefined;
  }

  run(script: Script): void {
    this.#script = script;
  }

  /** Przerywa scenkę: dłonie i tułów wracają do spoczynku, a postać staje. */
  stop(): void {
    this.#script = undefined;
    this.carry = undefined;
    this.#navigator.cancel();
    Object.assign(this.actor.puppet.pose, createBodyPose());
    halt(this.actor.puppet.walker);
    this.#isPlaying = false;
  }

  /** Krok scenki i chodu. Klip postaci liczy potem `StoryCharacter.update`. */
  update(dt: number): void {
    const { walker } = this.actor.puppet;
    this.#poser.restore();
    if (this.#script?.next(dt).done === true) {
      this.#script = undefined;
      halt(walker);
    }
    this.carry?.(dt);
    const speed = Math.hypot(walker.velocityX, walker.velocityZ);
    const walk = `${this.#clip}_Walk`;
    if (speed > WALKING) {
      this.character.play(walk, { speed: Math.max(0.6, speed / this.#stride) });
      this.#isPlaying = false;
    } else if (!this.#isPlaying && this.character.current !== `${this.#clip}_Idle`) {
      this.character.play(`${this.#clip}_Idle`);
    }
    this.#place();
  }

  #place(): void {
    const { walker, lift } = this.actor.puppet;
    walker.y = this.#world.grid.floorHeight(walker.x, walker.z) ?? walker.y;
    this.character.node.position.set(walker.x, walker.y + lift, walker.z);
    this.character.node.rotation.y = walker.yaw;
  }

  /** Gra klip do końca albo przez `seconds` w pętli. `onMarker` dostaje jego znaczniki. */
  *play(name: string, seconds?: number, onMarker?: (marker: string) => void, isCalled: () => boolean = () => false): Script {
    const { character } = this;
    const clip = `${this.#clip}_${name}`;
    halt(this.actor.puppet.walker);
    this.#isPlaying = true;
    character.onMarker = (marker, from) => {
      if (from === clip) {
        onMarker?.(marker);
      }
    };
    character.play(clip);
    const { walker } = this.actor.puppet;
    try {
      for (let time = 0; seconds === undefined ? !character.isFinished : time < seconds && !isCalled(); ) {
        const before = character.node.rotation.y;
        time += yield;
        // Klip obrotu sam kręci węzłem, więc postać przejmuje ten kąt.
        walker.yaw += shortestAngle(before, character.node.rotation.y);
      }
    } finally {
      this.#isPlaying = false;
      character.onMarker = undefined;
    }
  }

  /** Obrót w miejscu do kierunku. */
  *face(yaw: number, rate = 2.6): Script {
    const { walker } = this.actor.puppet;
    halt(walker);
    for (let turn = shortestAngle(walker.yaw, yaw); Math.abs(turn) > 0.03; turn = shortestAngle(walker.yaw, yaw)) {
      const dt = yield;
      walker.yaw += Math.sign(turn) * Math.min(Math.abs(turn), rate * dt);
    }
  }

  /**
   * Idzie do miejsca wolną trasą. Gdy ktoś zagradza drogę, patrzy na niego, czeka i szuka obejścia.
   * `options` to miejsca do wyboru, na przykład różne boki stołu. Kończy się na miejscu albo wtedy,
   * gdy `isCalled` odwołuje postać do ważniejszej pracy.
   */
  *goTo(options: readonly Spot[] | Spot, isCalled: () => boolean = () => false): Script {
    const spots = Array.isArray(options) ? (options as readonly Spot[]) : [options as Spot];
    const { walker } = this.actor.puppet;
    const { grid, pathfinder } = this.#world;
    const navigator = this.#navigator;
    for (let attempt = 0; ; attempt++) {
      // Kto uparcie zagradza drogę, tego postać w końcu mija bokiem. Inaczej stałaby tak bez końca.
      const others = (): readonly Obstacle[] => (attempt < PATIENCE ? this.#world.others() : []);
      // Po nieudanej próbie najpierw inny bok, dopiero potem to samo miejsce.
      const target = spots[attempt % spots.length];
      if (target === undefined) {
        return;
      }
      if (Math.hypot(target.x - walker.x, target.z - walker.z) > 0.7) {
        // Za ladą jest ciaśniej, niż zakładają trasy dla szerokiego Pixa, więc najpierw liczy się prosta droga.
        const plan = this.#isStraight(target, others())
          ? { points: [{ x: target.x, z: target.z }], exact: true }
          : this.#among(others, () => pathfinder.find(walker, target));
        if (plan === undefined) {
          halt(walker);
          yield* during(0.7);
          continue;
        }
        // Najpierw obrót w stronę drogi. W marszu z tak dużym skrętem postać prawie by stała, a nawigacja
        // uznałaby, że utknęła.
        const [first] = plan.points;
        if (first !== undefined && Math.abs(shortestAngle(walker.yaw, Math.atan2(first.x - walker.x, first.z - walker.z))) > TURN_FIRST) {
          yield* this.face(Math.atan2(first.x - walker.x, first.z - walker.z), TURNING * 1.3);
        }
        navigator.follow(plan);
        while (navigator.isActive) {
          const frame = yield;
          if (isCalled()) {
            navigator.cancel();
            break;
          }
          // Postać poza kadrem liczy się rzadziej, ale idzie tak samo szybko.
          const steps = Math.max(1, Math.ceil(Math.min(frame, 0.25) / 0.05 - 1e-6));
          const dt = Math.min(frame, 0.25) / steps;
          for (let i = 0; i < steps; i++) {
            const direction = this.#among(others, () => navigator.steer(walker, dt));
            stepWalker(walker, direction, grid, others(), dt, this.#gait);
          }
        }
        halt(walker);
        if (isCalled()) {
          return;
        }
      }
      const distance = Math.hypot(target.x - walker.x, target.z - walker.z);
      if (distance > 1.5 || !this.#isClear(target, others())) {
        yield* during(0.8);
        continue;
      }
      yield* stepTo(this.actor.puppet, target, target.yaw, this.#gait.speed * 0.8, TURNING);
      return;
    }
  }

  /** Czy postać o swojej szerokości przejdzie do celu po prostej. */
  #isStraight(target: Vec2, others: readonly Obstacle[]): boolean {
    const { walker } = this.actor.puppet;
    const { radius } = this.#gait;
    const count = Math.ceil(Math.hypot(target.x - walker.x, target.z - walker.z) / 0.15);
    for (let i = 1; i <= count; i++) {
      const x = walker.x + ((target.x - walker.x) * i) / count;
      const z = walker.z + ((target.z - walker.z) * i) / count;
      const isBlocked = this.#world.grid.clearance(x, z) < radius + 0.04 || others.some((other) => Math.hypot(other.x - x, other.z - z) < other.radius + radius);
      if (isBlocked) {
        return false;
      }
    }
    return true;
  }

  /** Nikt nie stoi na ostatnim, prostym odcinku ani na samym miejscu. */
  #isClear(target: Vec2, others: readonly Obstacle[]): boolean {
    const { walker } = this.actor.puppet;
    return others.every((other) =>
      [0.35, 0.7, 1].every((share) => {
        const x = walker.x + (target.x - walker.x) * share;
        const z = walker.z + (target.z - walker.z) * share;
        const gap = Math.hypot(other.x - x, other.z - z);
        return gap > other.radius + this.#gait.radius - 0.12 || gap > Math.hypot(other.x - walker.x, other.z - walker.z);
      }),
    );
  }

  /** Trasy tej postaci omijają innych, a nie ją samą. */
  #among<T>(others: () => readonly Obstacle[], work: () => T): T {
    const { pathfinder } = this.#world;
    const before = pathfinder.moving;
    pathfinder.setMoving(others());
    try {
      return work();
    } finally {
      pathfinder.setMoving(before);
    }
  }
}

/** Chwyt za ucho filiżanki i kufla: ucho jest po stronie +X rzeczy. */
export const handleGrip = (reachOut = 0.092, height = 0.075) => ({ position, rotation }: ItemPose): Grip => {
  const side = new Vector(1, 0, 0).applyRotationQuaternionInPlace(rotation);
  return {
    point: position.add(side.scale(reachOut)).addInPlaceFromFloats(0, height, 0),
    fingers: new Vector(-side.x, -0.15, -side.z).normalize(),
    thumb: new Vector(0, 1, 0),
    curl: 0.95,
  };
};

/** Chwyt za brzeg talerza od spodu, z kciukiem na wierzchu. */
export const rimGrip = (radius: number) => ({ position, rotation }: ItemPose): Grip => {
  const side = new Vector(1, 0, 0).applyRotationQuaternionInPlace(rotation);
  return {
    point: position.add(side.scale(radius - 0.05)).addInPlaceFromFloats(0, -0.005, 0),
    fingers: new Vector(-side.x, 0.05, -side.z).normalize(),
    thumb: new Vector(-side.z * 0.5, 0.9, side.x * 0.5),
    curl: 0.22,
  };
};

/** Obrót rzeczy, przy którym ucho jest po prawej stronie postaci i trochę bliżej niej. */
export const handleYaw = (yaw: number, side: Side = 'right'): number => yaw + (side === 'right' ? Math.PI + 0.5 : -0.5);

/**
 * Bierze rzecz i przenosi ją w nowe miejsce. Rzecz rusza dopiero po zetknięciu z dłonią, a dłoń
 * puszcza ją dopiero po postawieniu.
 */
export function* transfer(
  actor: Actor,
  prop: Prop,
  side: Side,
  to: () => ItemPose,
  grip: (item: ItemPose) => Grip,
  { grab = 0.5, move = 0.8, arch = 0.1, keeps = false, onMove }: { grab?: number; move?: number; arch?: number; keeps?: boolean; onMove?: (dt: number) => void } = {},
): Script {
  if (actor.puppet.pose[side].weight < 0.95) {
    yield* reach(actor, side, grab, () => grip(prop.pose));
  }
  const from = prop.pose;
  yield* during(move, (share, dt) => {
    const part = ease(share);
    const goal = to();
    const item: ItemPose = {
      position: Vector.Lerp(from.position, goal.position, part),
      rotation: slerp(from, goal, part),
    };
    item.position.y += Math.sin(Math.PI * part) * arch;
    prop.put(item);
    holdItem(actor, item, { [side]: grip }, dt);
    onMove?.(dt);
  });
  prop.put(to());
  if (!keeps) {
    yield* release(actor, 0.38, [side]);
  }
}

const slerp = (from: ItemPose, to: ItemPose, share: number): ItemPose['rotation'] => {
  const result = from.rotation.clone();
  const { rotation } = to;
  const sign = from.rotation.x * rotation.x + from.rotation.y * rotation.y + from.rotation.z * rotation.z + from.rotation.w * rotation.w < 0 ? -1 : 1;
  result.set(
    from.rotation.x + (sign * rotation.x - from.rotation.x) * share,
    from.rotation.y + (sign * rotation.y - from.rotation.y) * share,
    from.rotation.z + (sign * rotation.z - from.rotation.z) * share,
    from.rotation.w + (sign * rotation.w - from.rotation.w) * share,
  );
  return result.normalize();
};
