import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { say } from '../../../ui/villagePanel.js';
import { during, ease, type Script } from '../../animation/script.js';
import { before, facing, reach, release, type Grip, type ItemPose } from '../../home/gestures.js';
import type { Obstacle } from '../../movement.js';
import { aimFor, DART_SCALE, hitAt, isTurnOver, newDarts, nextTurn, scatter, throwDart, type DartsGame } from '../games/darts.js';
import type { InteriorPlan } from '../interiors.js';
import { Glow, onPlane } from './plane.js';
import type { Prop } from './props.js';
import { look, type LifeWorld } from './world.js';

const FLIGHT = 0.36;
/** Celownik uspokaja się przez tyle sekund trzymania, a potem ręka znów zaczyna drżeć. */
const STEADY = 1.1;

/** Rzutki 301 przy prawdziwej tarczy. Rzutka leci z dłoni i zostaje w tarczy do końca kolejki. */
export class DartLane {
  readonly #world: LifeWorld;
  readonly #plan: InteriorPlan;
  readonly #others: () => readonly Obstacle[];
  readonly #board: Vector3;
  readonly #sight: readonly [Glow, Glow];
  #game: DartsGame = newDarts();
  #stuck: Prop[] = [];
  #aim = { x: 0, y: 0 };
  #held = -1;
  #time = 0;
  #isOn = false;
  #isThrowing = false;
  #rest = 0;
  #note = '';

  constructor(world: LifeWorld, others: () => readonly Obstacle[]) {
    this.#world = world;
    this.#others = others;
    this.#plan = world.interiors.of('budynek-G').plan;
    this.#board = this.#onBoard(0, 0);
    this.#sight = [new Glow(world.scene, [1, 0.85, 0.3]), new Glow(world.scene, [1, 0.85, 0.3])];
    const spot = this.#plan.use('rzutki');
    world.interactions.add({
      id: 'rzutki zagraj', kind: 'other', subject: { id: 'rzutki', name: 'object.darts' }, x: this.#board.x, y: this.#board.y, z: this.#board.z, pickRadius: 0.8, reach: 2, approach: spot,
      label: () => (world.stage.isBusy || !world.interiors.of('budynek-G').isShown ? undefined : 'prompt.playGame'),
      perform: () => {
        void this.play();
      },
    });
  }

  /** Punkt tarczy w świecie: x w prawo i y w górę, patrząc od strony rzucającego. */
  #onBoard(x: number, y: number, out = 0): Vector3 {
    const [bx, by, bz] = this.#plan.find('board', 'tarcza').at;
    const at = this.#plan.place([bx + x, by + y, bz + out]);
    return new Vector3(at.x, at.y, at.z);
  }

  get #view(): { yaw: number; pitch: number } {
    return { yaw: this.#plan.origin.yaw - 0.5, pitch: 0.24 };
  }

  async play(): Promise<void> {
    const { stage, ui } = this.#world;
    if (!stage.begin('rzutki', (dt) => {
      this.#update(dt);
    })) {
      return;
    }
    this.#isOn = true;
    stage.pix.hasSilhouette = false;
    if (this.#game.winner !== undefined) {
      this.#reset();
    }
    ui.openPad({
      pointer: (type, x, y) => {
        if (type === 'cancel') {
          this.#held = -1;
          return;
        }
        this.#point(x, y);
        if (type === 'down') {
          this.#held = 0;
        } else if (type === 'up' && this.#held >= 0) {
          this.#release();
        }
      },
      key: (code, isDown) => {
        const step = 0.02;
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[code];
        if (move !== undefined) {
          if (isDown) {
            this.#aim = { x: this.#aim.x + (move[0] ?? 0), y: this.#aim.y + (move[1] ?? 0) };
          }
          return true;
        }
        if (code === 'Space') {
          if (isDown) {
            this.#held = 0;
          } else if (this.#held >= 0) {
            this.#release();
          }
          return true;
        }
        return false;
      },
      press: (id) => {
        if (id === 'again') {
          this.#reset();
          this.#refresh();
        } else if (!this.#isThrowing) {
          this.#leave();
        }
      },
    });
    this.#refresh();
    const { x, y, z } = stage.puppet.walker;
    look(this.#world, [this.#onBoard(-0.5, -0.45), this.#onBoard(0.5, 0.45), new Vector3(x, y + 1.15, z), new Vector3(x, y + 1.95, z)], this.#view, ui.pad.area, 1.8, 0.03);
    await Promise.resolve();
  }

  #leave(): void {
    const { stage, ui } = this.#world;
    this.#isOn = false;
    this.#held = -1;
    this.#clear();
    for (const line of this.#sight) {
      line.hide();
    }
    ui.closePad();
    stage.end();
  }

  #reset(): void {
    this.#game = newDarts();
    this.#note = '';
    this.#clear();
  }

  #clear(): void {
    for (const dart of this.#stuck) {
      this.#world.stage.props.drop(dart);
    }
    this.#stuck = [];
  }

  /** Miejsce na tarczy pod wskaźnikiem: przecięcie promienia kamery z płaszczyzną tarczy. */
  #point(x: number, y: number): void {
    const { rig } = this.#world.stage;
    const low = onPlane(rig, this.#view, x, y, this.#board.y);
    const high = onPlane(rig, this.#view, x, y, this.#board.y + 0.5);
    const normal = this.#onBoard(0, 0, 1).subtract(this.#board);
    const ray = high.subtract(low);
    const at = low.add(ray.scale(Vector3.Dot(this.#board.subtract(low), normal) / Vector3.Dot(ray, normal)));
    const across = this.#onBoard(1, 0).subtract(this.#board);
    this.#aim = { x: Vector3.Dot(at.subtract(this.#board), across), y: at.y - this.#board.y };
  }

  get #canThrow(): boolean {
    return this.#isOn && !this.#isThrowing && this.#game.turn === 0 && this.#game.winner === undefined && this.#rest <= 0;
  }

  /** Drżenie ręki: najmniejsze chwilę po przytrzymaniu. */
  #sway(): { x: number; y: number } {
    const calm = this.#held < 0 ? 1 : Math.max(0.16, Math.abs(1 - this.#held / STEADY));
    const size = 0.055 * calm;
    return { x: Math.sin(this.#time * 2.3) * size + Math.sin(this.#time * 5.1) * size * 0.35, y: Math.cos(this.#time * 1.9) * size + Math.sin(this.#time * 4.3 + 1) * size * 0.35 };
  }

  #release(): void {
    const sway = this.#sway();
    this.#held = -1;
    if (this.#canThrow) {
      const miss = scatter(Math.random, 0.007);
      this.#throw(this.#aim.x + sway.x + miss.x, this.#aim.y + sway.y + miss.y);
    }
  }

  /** Nikt nie przechodzi przez tor rzutu. */
  get #isLaneClear(): boolean {
    const { x, z } = this.#world.stage.puppet.walker;
    return this.#others().every((other) =>
      [0.25, 0.5, 0.75, 1].every((share) => Math.hypot(other.x - (x + (this.#board.x - x) * share), other.z - (z + (this.#board.z - z) * share)) > other.radius + 0.35));
  }

  #throw(x: number, y: number): void {
    if (!this.#isLaneClear) {
      this.#note = say('darts.wait');
      this.#rest = 0.5;
      this.#refresh();
      return;
    }
    this.#isThrowing = true;
    const { stage } = this.#world;
    void stage.play(this.#swing(x, y)).then(() => {
      this.#isThrowing = false;
      const hit = hitAt(x, y);
      throwDart(this.#game, hit);
      const { last, winner } = this.#game;
      this.#note = last === 'won' ? say(winner === 0 ? 'darts.won' : 'darts.lost') : last === 'bust' ? say('darts.bust') : last === 'miss' ? say('darts.miss') : say('darts.hit', { n: hit.points });
      this.#rest = isTurnOver(this.#game) ? 1.6 : 0.35;
      this.#refresh();
    });
  }

  *#swing(x: number, y: number): Script {
    const { actor, props } = this.#world.stage;
    const { puppet } = actor;
    const dart = props.make('rzutka');
    this.#stuck.push(dart);
    const goal = this.#onBoard(x, y, -0.012);
    const isOnBoard = Math.hypot(x, y) < 0.29 * DART_SCALE;
    const yaw = puppet.walker.yaw + Math.PI;
    const held = (back: number): ItemPose => ({
      position: before(puppet, -0.24, 1.32 + 0.05 * back, 0.34 - 0.24 * back),
      rotation: Quaternion.RotationYawPitchRoll(yaw, -0.12 * back, 0),
    });
    const grip = ({ position, rotation }: ItemPose): Grip => ({
      point: position.add(new Vector3(0, 0, 0.055).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, 0.35, 0.75, 0.55),
      thumb: facing(puppet, 0.9, 0.1, 0.1),
      curl: 0.75,
    });
    const follow = (back: number): void => {
      dart.put(held(back));
      const now = grip(dart.pose);
      const { right } = puppet.pose;
      right.point.copyFrom(now.point);
      right.fingers.copyFrom(now.fingers);
      right.thumb.copyFrom(now.thumb);
      right.weight = 1;
    };
    dart.put(held(0));
    yield* reach(actor, 'right', 0.4, () => {
      dart.put(held(0));
      return grip(held(0));
    }, { isHeadFree: true });
    yield* during(0.3, (share) => {
      follow(ease(share));
    });
    yield* during(0.13, (share) => {
      follow(1 - 1.35 * share);
    });
    const from = dart.pose;
    const end = goal.add(facing(puppet, 0, 0, -1).scaleInPlace(isOnBoard ? 0 : 0.01));
    yield* during(FLIGHT, (share) => {
      const position = Vector3.Lerp(from.position, end, share);
      position.y += Math.sin(Math.PI * share) * 0.09;
      const climb = Math.cos(Math.PI * share) * 0.12;
      dart.put({ position, rotation: Quaternion.RotationYawPitchRoll(yaw, climb, 0) });
      puppet.pose.right.weight = 1 - 0.3 * share;
    });
    dart.put({ position: end, rotation: Quaternion.RotationYawPitchRoll(yaw, -0.1, 0) });
    yield* release(actor, 0.35);
  }

  #update(dt: number): void {
    this.#time += dt;
    this.#rest = Math.max(0, this.#rest - dt);
    if (this.#held >= 0) {
      this.#held += dt;
    }
    if (!this.#isThrowing && this.#rest <= 0 && isTurnOver(this.#game)) {
      nextTurn(this.#game);
      this.#clear();
      this.#note = '';
      this.#rest = 0.6;
      this.#refresh();
    } else if (!this.#isThrowing && this.#rest <= 0 && this.#game.turn === 1 && this.#game.winner === undefined && this.#isOn) {
      const aim = aimFor(this.#game.left[1]);
      const miss = scatter(Math.random, 0.05);
      this.#throw(aim.x + miss.x, aim.y + miss.y);
    }
    const [flat, tall] = this.#sight;
    if (this.#canThrow) {
      const sway = this.#sway();
      const x = this.#aim.x + sway.x;
      const y = this.#aim.y + sway.y;
      const size = 0.045;
      flat.line(this.#onBoard(x - size, y, 0.03), this.#onBoard(x + size, y, 0.03), 0.006, 0.006);
      tall.line(this.#onBoard(x, y - size, 0.03), this.#onBoard(x, y + size, 0.03), 0.006, 0.006);
    } else {
      flat.hide();
      tall.hide();
    }
  }

  #refresh(): void {
    if (!this.#isOn) {
      return;
    }
    const { left, turn, winner, throws } = this.#game;
    const marks = throws.map(({ points }) => String(points)).join(' + ');
    this.#world.ui.pad.show({
      title: say('object.darts'),
      score: `${say('darts.score', { a: left[0], b: left[1] })}${marks === '' ? '' : ` · ${marks}`}`,
      hint: this.#note !== '' ? this.#note : turn === 1 && winner === undefined ? say('darts.rival') : say('darts.rules'),
      buttons: [
        ...(winner === undefined && left[0] === 301 ? [] : [{ id: 'again', label: say('game.again') }]),
        { id: 'exit', label: say('game.exit'), tone: 'main' as const },
      ],
    });
  }

  get debug(): { game: DartsGame; throw: (x: number, y: number) => void } {
    return {
      game: this.#game,
      throw: (x, y) => {
        this.#throw(x, y);
      },
    };
  }

  dispose(): void {
    for (const line of this.#sight) {
      line.dispose();
    }
  }
}
