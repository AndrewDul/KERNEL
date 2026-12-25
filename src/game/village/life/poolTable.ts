import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { say, type PadView } from '../../../ui/villagePanel.js';
import { during, ease, halt, mix, type Script } from '../../animation/script.js';
import { facing, fitHands, readStance, blendStance, release, walkAlong, type Grip } from '../../home/gestures.js';
import type { Vec2 } from '../../movement.js';
import { aimLine, BALL, canPlace, isMoving, judge, left, newGame, newShot, planShot, PoolPhysics, TABLE, type Group, type PoolGame, type Shot } from '../games/billiards.js';
import type { InteriorPlan } from '../interiors.js';
import { Glow, onPlane } from './plane.js';
import type { Prop } from './props.js';
import { look, type LifeWorld } from './world.js';

const TOP = 0.88;
const CUE = 1.42;
/** Ścieżka Pixa wokół stołu: odległość środka ciała od brzegu pola gry. */
const WALK = 0.86;
/** Krótkie dotknięcie tylko celuje. Siła rośnie dopiero po tylu sekundach trzymania. */
const AIM_ONLY = 0.22;
/** Przyrost siły na sekundę i drgnięcie celu, które jeszcze jej nie kasuje, w radianach. */
const CHARGE = 0.7;
const STEADY = 0.06;

/** Bilard w świecie: Pix chodzi wokół stołu i uderza kijem, a bile liczy `billiards.ts`. */
export class PoolTable {
  readonly #world: LifeWorld;
  readonly #plan: InteriorPlan;
  readonly #centre: readonly [number, number, number];
  readonly #balls: Prop[];
  readonly #cue: Prop;
  readonly #aim: Glow;
  readonly #hit: Glow;
  #physics = new PoolPhysics();
  #game: PoolGame = newGame();
  #shot: Shot | undefined;
  #before = 7;
  #angle = 0;
  #power = 0;
  #drag = false;
  /** Czas trzymania od ostatniej zmiany celu. */
  #held = 0;
  #isPlacing = false;
  #isPlaying = false;
  #isStriking = false;
  readonly #keys = new Set<string>();
  /** Bile znikają razem z wnętrzem gospody, więc pod dachem nic nie kosztują. */
  readonly #set: { show: (isShown: boolean) => void };
  #rest = 0;

  constructor(world: LifeWorld) {
    this.#world = world;
    this.#plan = world.interiors.of('budynek-G').plan;
    this.#centre = this.#plan.find('pool', 'bilard').at;
    this.#balls = Array.from({ length: 16 }, (_, id) => world.stage.props.make(`bila_${String(id)}`));
    this.#set = world.stage.props.merge('bile', this.#balls, world.materials.room);
    this.#cue = world.stage.props.make('kij');
    this.#cue.isShown = false;
    this.#aim = new Glow(world.scene, [0.5, 0.9, 1], 0.7);
    this.#hit = new Glow(world.scene, [1, 0.8, 0.3], 0.8);
    this.#show();
    const spot = this.#plan.use('bilard');
    const at = this.#at(0, 0);
    world.interactions.add({
      id: 'bilard zagraj', kind: 'other', subject: { id: 'bilard', name: 'object.pool' }, x: at.x, y: at.y, z: at.z, pickRadius: 1.2, reach: 2.6, approach: spot,
      label: () => (world.stage.isBusy || !world.interiors.of('budynek-G').isShown ? undefined : 'prompt.playGame'),
      perform: () => {
        this.play();
      },
    });
  }

  /** Punkt stołu w świecie. */
  #at(x: number, z: number, y = TOP + BALL): Vector3 {
    const spot = this.#plan.place([this.#centre[0] + x, y, this.#centre[2] + z]);
    return new Vector3(spot.x, spot.y, spot.z);
  }

  #toTable(point: Vector3): Vec2 {
    const { x, z, yaw } = this.#plan.origin;
    const dx = point.x - x;
    const dz = point.z - z;
    return { x: dx * Math.cos(yaw) - dz * Math.sin(yaw) - this.#centre[0], z: dx * Math.sin(yaw) + dz * Math.cos(yaw) - this.#centre[2] };
  }

  play(): void {
    const { stage, ui } = this.#world;
    if (!stage.begin('bilard', (dt) => {
      this.#update(dt);
    })) {
      return;
    }
    this.#isPlaying = true;
    this.#cue.isShown = true;
    stage.pix.hasSilhouette = false;
    if (this.#game.winner !== undefined) {
      this.#reset();
    }
    ui.openPad({
      pointer: (type, x, y) => {
        this.#pointer(type, x, y);
      },
      key: (code, isDown) => this.#key(code, isDown),
      press: (id) => {
        if (id === 'again') {
          this.#reset();
        } else if (!this.#isStriking) {
          this.#leave();
        }
      },
    });
    this.#hold();
    this.#frame();
    this.#refresh();
  }

  #reset(): void {
    this.#physics = new PoolPhysics();
    this.#game = newGame();
    this.#shot = undefined;
    this.#angle = 0;
    this.#show();
  }

  #leave(): void {
    const { stage, ui } = this.#world;
    // Bile dotaczają się same, zanim gracz wróci, więc partia nie zatrzymuje się w pół ruchu.
    if (this.#shot !== undefined) {
      this.#physics.settle(this.#shot);
      this.#finish();
    }
    this.#isPlaying = false;
    this.#drag = false;
    this.#keys.clear();
    this.#cue.isShown = false;
    this.#aim.hide();
    this.#hit.hide();
    ui.closePad();
    stage.end();
  }

  get #view(): { yaw: number; pitch: number } {
    // Na telefonie w pionie dłuższy bok stołu idzie w górę ekranu, więc bile są dwa razy większe.
    return { yaw: this.#plan.origin.yaw + (this.#world.aspect() < 0.9 ? Math.PI / 2 : 0), pitch: 1.02 };
  }

  #frame(): void {
    const corners = [-1, 1].flatMap((x) => [-1, 1].map((z) => this.#at(x * (TABLE.halfX + 0.5), z * (TABLE.halfZ + 0.55))));
    look(this.#world, corners, this.#view, this.#world.ui.pad.area, 2, 0.06);
  }

  get #isMine(): boolean {
    return this.#game.turn === 0 && this.#game.winner === undefined;
  }

  get #canAim(): boolean {
    return this.#isPlaying && this.#isMine && this.#shot === undefined && !this.#isStriking;
  }

  #pointer(type: 'down' | 'move' | 'up' | 'cancel', x: number, y: number): void {
    if (type === 'cancel') {
      this.#drag = false;
      this.#power = 0;
      return;
    }
    if (!this.#canAim) {
      return;
    }
    const at = this.#toTable(onPlane(this.#world.stage.rig, this.#view, x, y, this.#at(0, 0).y));
    const cue = this.#physics.balls[0];
    if (cue === undefined) {
      return;
    }
    if (this.#isPlacing) {
      if (canPlace(this.#physics.balls, at.x, at.z)) {
        cue.x = at.x;
        cue.z = at.z;
        this.#show();
      }
      if (type === 'up') {
        this.#isPlacing = false;
        this.#refresh();
      }
      return;
    }
    const dx = at.x - cue.x;
    const dz = at.z - cue.z;
    const angle = Math.atan2(dz, dx);
    const turn = Math.abs(Math.atan2(Math.sin(angle - this.#angle), Math.cos(angle - this.#angle)));
    if (type === 'down') {
      this.#drag = true;
      this.#held = 0;
      this.#power = 0;
    }
    // Bila leci w stronę wskazanego miejsca. Podczas nabierania siły drobne drgnięcie nie rusza celu,
    // a wyraźny ruch celuje od nowa.
    if (Math.hypot(dx, dz) > BALL * 1.5 && (this.#power === 0 || turn > STEADY)) {
      this.#angle = angle;
      this.#held = 0;
      this.#power = 0;
    }
    if (type === 'up' && this.#drag) {
      this.#drag = false;
      if (this.#power > 0.03) {
        void this.#strike(this.#angle, this.#power);
      }
    }
  }

  #key(code: string, isDown: boolean): boolean {
    if (!['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'Space'].includes(code)) {
      return false;
    }
    if (isDown) {
      this.#keys.add(code);
      this.#isPlacing = false;
    } else {
      this.#keys.delete(code);
      if (code === 'Space' && this.#canAim && this.#power > 0.03) {
        void this.#strike(this.#angle, this.#power);
      }
    }
    return true;
  }

  /** Miejsce Pixa za białą bilą, przy brzegu stołu. */
  #stand(angle: number): Vec2 {
    const cue = this.#physics.balls[0] ?? { x: 0, z: 0 };
    const dx = -Math.cos(angle);
    const dz = -Math.sin(angle);
    const wide = { x: TABLE.halfX + 0.19 + 0.36, z: TABLE.halfZ + 0.19 + 0.36 };
    const reach = Math.min(
      dx === 0 ? Infinity : (Math.sign(dx) * wide.x - cue.x) / dx,
      dz === 0 ? Infinity : (Math.sign(dz) * wide.z - cue.z) / dz,
    );
    return { x: cue.x + dx * Math.max(0.95, reach), z: cue.z + dz * Math.max(0.95, reach) };
  }

  /** Droga wokół stołu krótszą stroną, przez jego narożniki. */
  #around(from: Vec2, to: Vec2): Vec2[] {
    const hx = TABLE.halfX + WALK;
    const hz = TABLE.halfZ + WALK;
    const total = 4 * (hx + hz);
    const point = (s: number): Vec2 => {
      const p = ((s % total) + total) % total;
      if (p < hx) {
        return { x: p, z: -hz };
      }
      if (p < hx + 2 * hz) {
        return { x: hx, z: p - hx - hz };
      }
      if (p < 3 * hx + 2 * hz) {
        return { x: 2 * hx + 2 * hz - p, z: hz };
      }
      if (p < 3 * hx + 4 * hz) {
        return { x: -hx, z: 3 * hx + 3 * hz - p };
      }
      return { x: p - total, z: -hz };
    };
    const near = (spot: Vec2): number => {
      let best = 0;
      let gap = Infinity;
      for (let s = 0; s < total; s += 0.1) {
        const q = point(s);
        const distance = Math.hypot(q.x - spot.x, q.z - spot.z);
        if (distance < gap) {
          gap = distance;
          best = s;
        }
      }
      return best;
    };
    const start = near(from);
    let way = near(to) - start;
    way = way > total / 2 ? way - total : way < -total / 2 ? way + total : way;
    const count = Math.ceil(Math.abs(way) / 0.35);
    return [...Array.from({ length: count + 1 }, (_, k) => point(start + (way * k) / Math.max(1, count))), to];
  }

  /** Kij stoi pionowo w prawej dłoni. */
  #hold(): void {
    const { puppet } = this.#world.stage;
    const foot = new Vector3(puppet.walker.x, puppet.walker.y + 0.02, puppet.walker.z).add(facing(puppet, -1, 0, 0.35).scaleInPlace(0.42));
    this.#cue.put({ position: foot, rotation: Quaternion.Identity() });
    const { right } = puppet.pose;
    right.weight = 1;
    right.point.copyFrom(foot).addInPlaceFromFloats(0, 0.82, 0);
    right.fingers.copyFrom(facing(puppet, -0.45, 0, 1));
    right.thumb.set(0, 1, 0);
    right.curl = 0.95;
  }

  async #strike(angle: number, power: number): Promise<void> {
    if (this.#isStriking) {
      return;
    }
    this.#isStriking = true;
    this.#refresh();
    const { stage } = this.#world;
    const { actor } = stage;
    const { walker } = actor.puppet;
    const spot = this.#stand(angle);
    const place = (at: Vec2): Vec2 => {
      const { x, z } = this.#at(at.x, at.z);
      return { x, z };
    };
    const yaw = this.#plan.origin.yaw + Math.PI / 2 - angle;
    const path = this.#around(this.#toTable(new Vector3(walker.x, 0, walker.z)), spot).map(place);
    await stage.play(this.#stroke(path, yaw, angle, power));
    this.#isStriking = false;
    this.#power = 0;
    this.#refresh();
  }

  *#stroke(path: readonly Vec2[], yaw: number, angle: number, power: number): Script {
    const { actor } = this.#world.stage;
    const { puppet } = actor;
    const walk = walkAlong(actor, path, yaw);
    for (let step = walk.next(0); step.done !== true; ) {
      const dt = yield;
      step = walk.next(dt);
      this.#hold();
    }
    halt(puppet.walker);
    const cue = this.#physics.balls[0];
    if (cue === undefined) {
      return;
    }
    const direction = this.#at(Math.cos(angle), Math.sin(angle)).subtract(this.#at(0, 0)).normalize();
    const ball = this.#at(cue.x, cue.z);
    // Kij jest teleskopowy: przy dalekiej bili wydłuża się, zamiast odrywać od dłoni.
    const far = Vector3.Distance(ball, new Vector3(puppet.walker.x, ball.y, puppet.walker.z));
    const stretch = Math.max(1, (far + 0.25) / CUE);
    this.#cue.node.scaling.y = stretch;
    const tilt = 0.05;
    const axis = direction.scale(Math.cos(tilt)).addInPlaceFromFloats(0, -Math.sin(tilt), 0);
    const from = this.#cue.pose;
    const lay = (back: number): { position: Vector3; rotation: Quaternion } => {
      const tip = ball.subtract(axis.scale(BALL + 0.012 + back));
      const rotation = new Quaternion();
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis, rotation);
      return { position: tip.subtract(axis.scale(CUE * stretch)), rotation };
    };
    const grips = (back: number): { left: Grip; right: Grip } => {
      const { position } = lay(back);
      const body = new Vector3(puppet.walker.x, 0, puppet.walker.z);
      const onCue = (ahead: number): Vector3 => {
        const along = Vector3.Dot(body.add(direction.scale(ahead)).subtract(position), direction) / Math.cos(tilt);
        return position.add(axis.scale(Math.max(0.08, along)));
      };
      return {
        right: { point: onCue(0.16), fingers: facing(puppet, 0.75, -0.5, 0.35), thumb: facing(puppet, 0.2, 0.3, 1), curl: 0.95 },
        left: { point: onCue(0.52).addInPlaceFromFloats(0, -0.012, 0), fingers: facing(puppet, -0.2, -0.25, 1), thumb: facing(puppet, -0.4, 1, 0.2), curl: 0.35 },
      };
    };
    const { pose } = puppet;
    const apply = (back: number, share: number): void => {
      const g = grips(back);
      for (const side of ['left', 'right'] as const) {
        const hand = pose[side];
        hand.point.copyFrom(Vector3.Lerp(hand.point, g[side].point, side === 'left' && hand.weight < 0.05 ? 1 : share));
        hand.fingers.copyFrom(Vector3.Lerp(hand.fingers, g[side].fingers, share));
        hand.thumb.copyFrom(Vector3.Lerp(hand.thumb, g[side].thumb, share));
        hand.curl = mix(hand.curl, g[side].curl, share);
      }
      pose.left.weight = Math.max(pose.left.weight, share);
      pose.right.weight = 1;
    };
    const start = readStance(pose);
    const stance = fitHands(actor, grips(0));
    yield* during(0.7, (share) => {
      const part = ease(share);
      const goal = lay(0.03);
      this.#cue.put({ position: Vector3.Lerp(from.position, goal.position, part), rotation: Quaternion.Slerp(from.rotation, goal.rotation, part) });
      blendStance(pose, start, stance, part);
      apply(0.03, part);
    });
    const pull = 0.07 + 0.2 * power;
    yield* during(0.55 + 0.25 * power, (share) => {
      const back = 0.03 + pull * ease(share);
      this.#cue.put(lay(back));
      apply(back, 1);
    });
    yield* during(0.16 - 0.08 * power, (share) => {
      const back = (0.03 + pull) * (1 - share);
      this.#cue.put(lay(back));
      apply(back, 1);
    });
    // Bila rusza dokładnie w chwili, gdy dotyka jej czubek kija.
    this.#before = left(this.#physics.balls, this.#game.groups[this.#game.turn]);
    this.#shot = newShot();
    this.#physics.strike(angle, power);
    yield* during(0.22, (share) => {
      const back = -0.07 * Math.sin(Math.PI * 0.5 * share);
      this.#cue.put(lay(back));
      apply(back, 1);
    });
    yield* during(0.3);
    const end = this.#cue.pose;
    yield* release(actor, 0.45, ['left'], true);
    const bent = readStance(pose);
    yield* during(0.55, (share) => {
      const part = ease(share);
      blendStance(pose, bent, { tilt: 0, push: 0, crouch: 0, lean: 0, twist: 0 }, part);
      this.#cue.node.scaling.y = mix(stretch, 1, part);
      this.#hold();
      const goal = this.#cue.pose;
      this.#cue.put({ position: Vector3.Lerp(end.position, goal.position, part), rotation: Quaternion.Slerp(end.rotation, goal.rotation, part) });
      const { right } = pose;
      right.point.copyFrom(this.#cue.node.position.add(new Vector3(0, 0.6 * CUE, 0).applyRotationQuaternionInPlace(this.#cue.pose.rotation)));
    });
  }

  #finish(): void {
    const shot = this.#shot;
    if (shot === undefined) {
      return;
    }
    this.#shot = undefined;
    judge(this.#game, this.#physics.balls, shot, this.#before);
    this.#isPlacing = this.#game.isBallInHand && this.#isMine;
    this.#rest = 0.9;
    this.#show();
    this.#refresh();
  }

  #update(dt: number): void {
    const shot = this.#shot;
    if (shot !== undefined) {
      this.#roll(dt);
      this.#physics.update(dt, shot);
      this.#show();
      if (!isMoving(this.#physics.balls) && !this.#isStriking) {
        this.#finish();
      }
    }
    if (this.#canAim) {
      const turn = Number(this.#keys.has('ArrowRight') || this.#keys.has('KeyD')) - Number(this.#keys.has('ArrowLeft') || this.#keys.has('KeyA'));
      this.#angle += turn * dt * 0.7;
      if (this.#drag) {
        this.#held += dt;
      }
      if (this.#keys.has('Space') || (this.#drag && this.#held > AIM_ONLY)) {
        this.#power = Math.min(1, this.#power + dt * CHARGE);
      }
    } else if (!this.#isMine && this.#game.winner === undefined && this.#shot === undefined && !this.#isStriking) {
      this.#rest -= dt;
      if (this.#rest <= 0) {
        const { angle, power } = planShot(this.#game, this.#physics.balls, Math.random);
        this.#angle = angle;
        void this.#strike(angle, power);
      }
    }
    this.#drawAim();
    if (this.#drag || this.#keys.has('Space')) {
      this.#refresh();
    }
  }

  #drawAim(): void {
    const cue = this.#physics.balls[0];
    if (!this.#canAim || this.#isPlacing || cue === undefined) {
      this.#aim.hide();
      this.#hit.hide();
      return;
    }
    const line = aimLine(this.#physics.balls, this.#angle);
    this.#aim.line(this.#at(cue.x, cue.z), this.#at(line.x, line.z), 0.012);
    if (line.hit === undefined) {
      this.#hit.hide();
    } else {
      const { x, z, dx, dz } = line.hit;
      this.#hit.line(this.#at(x, z), this.#at(x + dx * 0.3, z + dz * 0.3), 0.012);
    }
  }

  /** Bile toczą się po suknie, a nie suną. */
  #roll(dt: number): void {
    for (const { id, vx, vz, isDown } of this.#physics.balls) {
      const speed = Math.hypot(vx, vz);
      const prop = this.#balls[id];
      if (!isDown && speed > 0 && prop !== undefined) {
        const axis = this.#at(vz / speed, -vx / speed).subtract(this.#at(0, 0));
        const turn = Quaternion.RotationAxis(axis, (speed * dt) / BALL);
        prop.put({ position: prop.node.position, rotation: turn.multiply(prop.pose.rotation).normalize() });
      }
    }
  }

  #show(): void {
    for (const { id, x, z, isDown } of this.#physics.balls) {
      const prop = this.#balls[id];
      if (prop !== undefined) {
        // Wbita bila leży w siatce łuzy, niżej niż sukno.
        prop.put({ position: this.#at(x, z, isDown ? TOP - 0.17 : TOP + BALL), rotation: prop.pose.rotation });
      }
    }
  }

  #refresh(): void {
    if (!this.#isPlaying) {
      return;
    }
    const { groups, winner, last } = this.#game;
    const name = (group: Group | undefined): string => (group === undefined ? say('pool.open') : say(`pool.${group}`));
    const status = (who: 0 | 1): string => {
      const group = groups[who];
      return `${say(who === 0 ? 'game.you' : 'game.rival')}: ${name(group)}${group === undefined ? '' : ` ${String(left(this.#physics.balls, group))}`}`;
    };
    const hint = winner !== undefined
      ? say(winner === 0 ? 'pool.won' : 'pool.lost')
      : this.#isPlacing
        ? say('pool.yourBall')
        : !this.#isMine
          ? say(last === 'foul' ? 'pool.foul' : 'pool.rivalTurn')
          : say(last === 'again' ? 'pool.again' : last === 'break' ? 'pool.rules' : 'pool.turn');
    const view: PadView = {
      title: say('object.pool'),
      score: `${status(0)} · ${status(1)}`,
      hint,
      bar: this.#isMine && winner === undefined ? { label: say('pool.power'), value: this.#power } : undefined,
      buttons: [
        ...(winner !== undefined || last !== 'break' ? [{ id: 'again', label: say('game.again') }] : []),
        { id: 'exit', label: say('game.exit'), tone: 'main' as const },
      ],
    };
    this.#world.ui.pad.show(view);
  }

  /** Stan partii do testów w przeglądarce. */
  get debug(): { game: PoolGame; physics: PoolPhysics; strike: (angle: number, power: number) => Promise<void> } {
    return { game: this.#game, physics: this.#physics, strike: (angle, power) => this.#strike(angle, power) };
  }

  set isOpen(isOpen: boolean) {
    this.#set.show(isOpen);
  }

  dispose(): void {
    this.#aim.dispose();
    this.#hit.dispose();
  }
}
