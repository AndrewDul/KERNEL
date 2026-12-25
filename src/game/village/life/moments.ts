import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { language, type TextKey } from '../../../i18n/index.js';
import { say } from '../../../ui/villagePanel.js';
import { Reflexes } from '../../animation/reflexes.js';
import { during, ease, halt, mix, moveTo, stepTo, type Script } from '../../animation/script.js';
import { before, facing, holdItem as carry, hop, reach, release, type Grip } from '../../home/gestures.js';
import type { Interactable } from '../../interactions.js';
import type { Companion } from '../companion.js';
import type { Gate, Gates } from '../gates.js';
import type { Prop } from './props.js';
import { TextScreen } from './textScreen.js';
import { look, type LifeWorld } from './world.js';

/** Ławki pod lipą: środek i kierunek siedzącego. Miejsca z tools/village/world.py. */
export const BENCHES = [
  { x: -34.62, z: -4.38, yaw: -0.79 }, { x: -35.57, z: -7.96, yaw: -1.83 }, { x: -32.96, z: -10.57, yaw: -2.88 },
  { x: -28.43, z: -6.04, yaw: 1.31 }, { x: -31.04, z: -3.43, yaw: 0.26 }, { x: -29.38, z: -9.62, yaw: -3.93 },
] as const;
const BENCH_SEAT = 0.5;
/** Polany, na których Pix może się położyć. */
export const MEADOW_SPOTS = [{ x: -22.5, z: -12.5, yaw: 0.8 }, { x: -60, z: 50.5, yaw: 0.8 }] as const;
export const WELL = { x: -16, z: 2 } as const;
/** Zagroda: miejsce do oparcia się o płot i niskie przęsła do przeskoczenia. */
export const LEAN_SPOT = { x: 44.2, z: 8.1, yaw: 0, rail: 0.86 } as const;
export const LOW_FENCE = { x: 39.4, z: 9, top: 0.8 } as const;
export const LOOKOUT = { x: 57.5, z: -15.5, deck: 2.2 } as const;
/** Gałąź rośnie z samotnego drzewa na skarpie nad strumieniem. */
export const BRANCH = { x: 14, z: 30, r: 0.5, yaw: 0.6, y: 1.12 } as const;
export const NEST_VIEW = { x: -3.5, z: -15.6 } as const;
/** Drzwi domów, do których się puka. Echo odpowiada, gdy jest blisko. */
export const KNOCK_DOORS = ['budynek-03', 'budynek-10', 'budynek-E'] as const;
export type Mood = 'surprise' | 'think' | 'fear' | 'joy';
export const MOODS: readonly Mood[] = ['surprise', 'think', 'fear', 'joy'];

/** Trzyma rzecz jak zwykle, ale nie opuszcza głowy tak nisko, żeby osłona zakryła to, co Pix czyta. */
const holdItem: typeof carry = (actor, item, grips, dt) => {
  carry(actor, item, grips, dt);
  const { pose } = actor.puppet;
  pose.headPitch = Math.min(pose.headPitch, 0.2);
};
/** Najmniejszy wolny promień, w którym Pix może bezpiecznie wylądować. */
const LANDING = 0.7;
/** Odstęp między reakcjami na pogodę w sekundach. */
const WEATHER_GAP = 38;

interface Doorway {
  id: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  /** Drzwi same otwierają się przed Pixem, więc na czas pukania trzeba je przytrzymać. */
  shut: (isShut: boolean) => void;
}

/**
 * Drobne czynności Pixa w świecie wsi. Każda sprawdza miejsce, zanim się zacznie, ma wejście, działanie
 * i wyjście, a po przerwaniu oddaje sterowanie w wolnym miejscu.
 */
export class Moments {
  readonly #world: LifeWorld;
  readonly #mol: Companion;
  readonly #branch: Prop;
  readonly #branchSpring = { angle: 0, speed: 0 };
  #pushed = 0;
  #weather = 12;
  #glare = 20;
  #startle = 0;
  readonly reflexes: Reflexes;
  readonly #greet: Interactable;

  constructor(world: LifeWorld, mol: Companion, gates: Gates, onToggle: (gate: Gate) => void, doors: readonly Doorway[]) {
    this.#world = world;
    this.#mol = mol;
    this.#branch = world.stage.props.make('galaz');
    this.reflexes = new Reflexes(world.stage.actor, () => world.stage.pix.parts);
    const add = (id: string, name: TextKey, label: TextKey, at: { x: number; y: number; z: number }, spot: { x: number; z: number; yaw: number }, perform: () => void): void => {
      world.interactions.add({
        id, kind: 'other', subject: { id, name }, ...at, pickRadius: 1, reach: 1.6, approach: spot, label: () => (world.stage.isBusy ? undefined : label), perform,
      });
    };
    const floor = (x: number, z: number): number => world.grid.floorHeight(x, z) ?? 0;
    BENCHES.forEach(({ x, z, yaw }, index) => {
      const spot = { x: x + Math.sin(yaw) * 0.98, z: z + Math.cos(yaw) * 0.98, yaw };
      add(`ławka ${String(index)}`, 'object.bench2', 'prompt.sit', { x, y: floor(x, z) + 0.5, z }, spot, () => void this.#sitOnBench(index));
    });
    MEADOW_SPOTS.forEach(({ x, z, yaw }, index) => {
      add(`trawa ${String(index)}`, 'object.grass', 'prompt.lie', { x, y: floor(x, z) + 0.1, z }, { x, z, yaw }, () => void this.#lie());
    });
    add('studnia', 'object.wellLook', 'prompt.peek', { x: WELL.x, y: floor(WELL.x, WELL.z) + 0.8, z: WELL.z }, { x: WELL.x, z: WELL.z + 1.95, yaw: Math.PI }, () => void this.#peek());
    add('płot', 'object.fence', 'prompt.lean', { x: LEAN_SPOT.x, y: floor(LEAN_SPOT.x, 9) + 0.7, z: 9 }, LEAN_SPOT, () => void this.#leanOnFence());
    for (const side of [-1, 1] as const) {
      const { x, z, top } = LOW_FENCE;
      add(`niski płot ${String(side)}`, 'object.fence', 'prompt.hop', { x, y: floor(x, z) + top, z: z + side * 0.35 }, { x, z: z + side * 1.05, yaw: side < 0 ? 0 : Math.PI }, () => void this.#hopOver(side));
    }
    add('drabina', 'object.ladder', 'prompt.climb', { x: LOOKOUT.x, y: floor(LOOKOUT.x, LOOKOUT.z + 1.4) + 1, z: LOOKOUT.z + 1.4 }, { x: LOOKOUT.x, z: LOOKOUT.z + 2.3, yaw: Math.PI }, () => void this.#climb());
    const tip = this.#branchPoint(1.15);
    const beside = { x: tip.x + Math.cos(BRANCH.yaw) * 0.85, z: tip.z - Math.sin(BRANCH.yaw) * 0.85 };
    add('gałąź', 'object.tree', 'prompt.push', { x: tip.x, y: tip.y, z: tip.z }, { ...beside, yaw: BRANCH.yaw - Math.PI / 2 }, () => void this.#pushBranch());
    add('gniazdo bociana', 'name.nest', 'prompt.lookUp', { x: NEST_VIEW.x, y: floor(NEST_VIEW.x, NEST_VIEW.z + 1) + 1, z: -19 }, { ...NEST_VIEW, yaw: Math.PI }, () => void this.#lookUp());
    for (const door of doors) {
      const { id, x, y, z, yaw } = door;
      const spot = { x: x + Math.sin(yaw) * 0.95, z: z + Math.cos(yaw) * 0.95, yaw: yaw + Math.PI };
      add(`pukanie ${id}`, 'object.houseDoor', 'prompt.knock', { x, y: y + 1, z }, spot, () => void this.#knock(door));
    }
    this.#greet = {
      id: 'przywitaj Móla', kind: 'other', subject: { id: 'mol', name: 'name.mol' }, x: 0, y: 1, z: 0, pickRadius: 0.45, reach: 1.7,
      label: () => (world.stage.isBusy || mol.isHeld || Math.hypot(mol.stroller.walker.velocityX, mol.stroller.walker.velocityZ) > 0.2 ? undefined : 'prompt.greetMol'),
      perform: () => void this.#greetMol(),
    };
    world.interactions.add(this.#greet);
    gates.touch = (gate) => {
      void this.#openGate(gate, onToggle);
    };
  }

  // --- wspólne ---
  /** Zajmuje scenkę, odgrywa ją i zawsze oddaje sterowanie. */
  async #run(name: string, script: () => Script, frame?: () => void): Promise<boolean> {
    const { stage } = this.#world;
    if (!stage.begin(name)) {
      return false;
    }
    stage.pix.hasSilhouette = false;
    frame?.();
    await stage.play(script());
    stage.end();
    return true;
  }

  #frame(yaw: number, pitch: number, size: number, high = 2): void {
    const { stage, ui } = this.#world;
    const { x, y, z } = stage.puppet.walker;
    look(this.#world, [new Vector3(x - size * 0.4, y, z), new Vector3(x + size * 0.4, y, z), new Vector3(x, y + high, z)], { yaw, pitch }, ui.pad.isOpen ? ui.pad.area : undefined, size);
  }

  /** Pokazuje przyciski i czeka na wybór. Escape to zawsze wyjście. */
  #choose(title: string, buttons: { id: string; label: string }[]): Promise<string> {
    const { ui } = this.#world;
    return new Promise((done) => {
      ui.openPad({
        press: (id) => {
          ui.closePad();
          done(id);
        },
      });
      ui.pad.show({ title, buttons: buttons.map(({ id, label }, index) => ({ id, label, ...(index === buttons.length - 1 ? { tone: 'main' as const } : {}) })) });
    });
  }

  // --- odpoczynek ---
  async #sitOnBench(index: number): Promise<void> {
    const bench = BENCHES[index];
    const { stage, grid, state } = this.#world;
    if (bench === undefined || this.#mol.isNear(bench, 0.8) || !stage.begin('ławka')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor } = stage;
    const { puppet, body } = actor;
    const { walker, pose } = puppet;
    const floor = grid.floorHeight(bench.x, bench.z) ?? walker.y;
    const front = { x: bench.x + Math.sin(bench.yaw) * 0.62, z: bench.z + Math.cos(bench.yaw) * 0.62 };
    const seat = { x: bench.x + Math.sin(bench.yaw) * 0.06, z: bench.z + Math.cos(bench.yaw) * 0.06 };
    const lift = floor + BENCH_SEAT - body.seatBase * body.size - walker.y;
    this.#frame(bench.yaw + 0.45, 0.42, 3);
    await stage.play((function* (): Script {
      yield* stepTo(puppet, front, bench.yaw, body.walkSpeed);
      yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
        walker.x = mix(front.x, seat.x, share);
        walker.z = mix(front.z, seat.z, share);
        puppet.lift = mix(0, lift, share);
        pose.sit = share;
      });
    })());
    for (;;) {
      this.#frame(bench.yaw + 0.45, 0.42, 3);
      const pick = await this.#choose(say('object.bench2'), [
        { id: 'book', label: say('prompt.readBook') },
        ...(state.arc.docs.includes('mountainMap') ? [{ id: 'map', label: say('prompt.unfoldMap') }] : []),
        { id: 'laptop', label: say('prompt.laptop') },
        { id: 'up', label: say('inn.stand') },
      ]);
      if (pick === 'book') {
        await this.#read(bench.yaw);
      } else if (pick === 'map') {
        await this.#unfold(bench.yaw);
      } else if (pick === 'laptop') {
        await this.#type(bench.yaw);
      } else {
        break;
      }
    }
    await stage.play((function* (): Script {
      yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
        walker.x = mix(seat.x, front.x, share);
        walker.z = mix(seat.z, front.z, share);
        puppet.lift = mix(lift, 0, share);
        pose.sit = 1 - share;
      });
      puppet.lift = 0;
      const away = { x: bench.x + Math.sin(bench.yaw) * 1.0, z: bench.z + Math.cos(bench.yaw) * 1.0 };
      yield* stepTo(puppet, away, bench.yaw, body.walkSpeed);
    })());
    stage.end();
    this.#world.save();
  }

  /** Kładzie się na plecach, zamyka oczy i ogląda chmury. */
  async #lie(): Promise<void> {
    const { stage, grid } = this.#world;
    const { walker, pose } = stage.puppet;
    // Głowa i nogi potrzebują wolnej trawy, więc sprawdza się całą długość ciała.
    const isFree = [-1.2, -0.6, 0, 0.5].every((far) => grid.clearance(walker.x + Math.sin(walker.yaw) * far, walker.z + Math.cos(walker.yaw) * far) > 0.45);
    if (!isFree || !stage.begin('trawa')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { puppet, pix } = stage;
    const { parts } = pix;
    const { body } = stage.actor;
    // Biodra leżą 15 cm nad ziemią. Dłuższe nogi podnoszą je w staniu, więc opuszczają się o więcej.
    const lying = 0.15 - body.hips * body.size;
    this.#frame(walker.yaw + 0.9, 0.75, 3.4, 1);
    await stage.play((function* (): Script {
      yield* during(0.8, (share) => {
        pose.crouch = 0.16 * ease(share);
        pose.lean = 0.35 * ease(share);
      });
      yield* during(1.3, (share) => {
        const part = ease(share);
        pose.recline = 1.42 * part;
        pose.crouch = 0.16 * (1 - part);
        pose.lean = 0.35 * (1 - part);
        puppet.lift = lying * part;
      });
    })());
    const rest = { isOver: false };
    const wait = this.#choose(say('object.grass'), [{ id: 'up', label: say('inn.stand') }]).then(() => {
      rest.isOver = true;
    });
    await stage.play((function* (): Script {
      let time = 0;
      while (!rest.isOver) {
        time += yield;
        pose.headYaw = Math.sin(time * 0.45) * 0.35;
        // Jedna noga kiwa się w rytm, a powieki powoli opadają.
        pose.crouch = 0.004 * Math.sin(time * 1.6);
        if (parts !== undefined) {
          parts.eyes = 0.72 + 0.28 * Math.sin(time * 0.7);
        }
      }
    })());
    await wait;
    await stage.play((function* (): Script {
      if (parts !== undefined) {
        parts.eyes = 1;
      }
      yield* during(1.4, (share) => {
        const part = ease(share);
        pose.recline = 1.42 * (1 - part);
        puppet.lift = lying * (1 - part);
        pose.headYaw *= 1 - part;
        pose.crouch = 0.14 * Math.sin(Math.PI * part);
        pose.lean = 0.3 * Math.sin(Math.PI * part);
      });
    })());
    stage.end();
  }

  /** Opiera oba przedramiona na górnej żerdzi i patrzy na konia. */
  async #leanOnFence(): Promise<void> {
    const { stage, grid } = this.#world;
    if (!stage.begin('płot')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor, puppet } = stage;
    const { pose, walker } = puppet;
    const start = { x: walker.x, z: walker.z };
    const rail = (grid.floorHeight(LEAN_SPOT.x, 9) ?? walker.y) + LEAN_SPOT.rail;
    const grip = (side: 1 | -1) => (): Grip => ({ point: new Vector3(walker.x + side * 0.2, rail + 0.05, 9.02), fingers: facing(puppet, -side * 0.75, -0.1, 0.5), thumb: facing(puppet, 0, 0.8, 0.5), curl: 0.35 });
    this.#frame(2.4, 0.38, 3.4);
    await stage.play((function* (): Script {
      yield* stepTo(puppet, { x: LEAN_SPOT.x, z: 8.52 }, 0, actor.body.walkSpeed);
      yield* reach(actor, 'right', 0.5, grip(-1), { other: grip(1), isHeadFree: true });
      yield* reach(actor, 'left', 0.3, grip(1), { isHeadFree: true });
    })());
    const rest = { isOver: false };
    const wait = this.#choose(say('object.fence'), [{ id: 'up', label: say('hud.close') }]).then(() => {
      rest.isOver = true;
    });
    await stage.play((function* (): Script {
      const lean = pose.tilt;
      let time = 0;
      while (!rest.isOver) {
        time += yield;
        pose.headYaw = Math.sin(time * 0.5) * 0.45;
        pose.tilt = lean + 0.025 * Math.sin(time * 0.9);
        pose.push = 0.01 * Math.sin(time * 0.6);
      }
    })());
    await wait;
    await stage.play((function* (): Script {
      yield* release(actor, 0.5);
      yield* stepTo(puppet, start, 0, actor.body.walkSpeed);
    })());
    stage.end();
  }

  // --- eksploracja ---
  /** Wspina się na palce przy cembrowinie, trzyma ją obiema dłońmi i zagląda w głąb. */
  async #peek(): Promise<void> {
    const { stage, grid } = this.#world;
    const { actor, puppet } = stage;
    const { pose, walker } = puppet;
    const start = { x: walker.x, z: walker.z };
    const rim = (grid.floorHeight(WELL.x, WELL.z + 1.6) ?? walker.y) + 0.98;
    const grip = (side: 1 | -1) => (): Grip => ({ point: new Vector3(WELL.x - side * 0.3, rim, WELL.z + 0.98), fingers: facing(puppet, 0, -0.35, 1), thumb: facing(puppet, -side, 0.2, 0.2), curl: 0.55 });
    const isDone = await this.#run('studnia', function* (): Script {
      yield* stepTo(puppet, { x: WELL.x, z: WELL.z + 1.42 }, Math.PI, actor.body.walkSpeed);
      yield* reach(actor, 'right', 0.5, grip(-1), { other: grip(1) });
      yield* reach(actor, 'left', 0.25, grip(1));
      const { tilt } = pose;
      yield* during(0.8, (share) => {
        pose.tilt = mix(tilt, tilt + 0.2, ease(share));
        pose.headPitch = mix(pose.headPitch, 0.62, share);
      });
      yield* during(2.6, (share) => {
        pose.headYaw = 0.4 * Math.sin(share * 2 * Math.PI);
        pose.headPitch = 0.62 + 0.06 * Math.sin(share * 9);
      });
      yield* release(actor, 0.7);
      yield* stepTo(puppet, start, Math.PI, actor.body.walkSpeed);
    }, () => {
      this.#frame(0.9, 0.62, 3.2);
    });
    if (isDone) {
      this.#world.ui.toast('moment.well');
    }
  }

  /** Zadziera głowę, osłania oczy dłonią i ogląda gniazdo, a potem rozgląda się dookoła. */
  async #lookUp(): Promise<void> {
    const { stage } = this.#world;
    const { actor, puppet } = stage;
    const { pose } = puppet;
    await this.#run('gniazdo', function* (): Script {
      const visor = (): Grip => ({ point: before(puppet, 0.06, 1.66, 0.34), fingers: facing(puppet, 1, 0.1, 0.2), thumb: facing(puppet, 0, -0.2, -1), curl: 0.12 });
      yield* reach(actor, 'right', 0.6, visor, { stance: { tilt: -0.08, push: 0, crouch: 0, lean: -0.12, twist: 0 }, isHeadFree: true });
      yield* during(0.5, (share) => {
        pose.headPitch = -0.55 * ease(share);
      });
      yield* during(2.2, (share) => {
        pose.headYaw = 0.22 * Math.sin(share * 5);
      });
      yield* release(actor, 0.6);
      yield* during(2, (share) => {
        pose.headYaw = 0.65 * Math.sin(share * 2 * Math.PI);
        pose.twist = 0.18 * Math.sin(share * 2 * Math.PI);
      });
      pose.headYaw = 0;
      pose.twist = 0;
    });
  }

  #branchPoint(far: number, angle = 0): Vector3 {
    const { x, z, r, yaw, y } = BRANCH;
    const way = yaw + angle;
    const floor = this.#world.grid.floorHeight(x, z) ?? 0;
    return new Vector3(x + Math.sin(yaw) * r * 0.8 + Math.sin(way) * far, floor + y + 0.1, z + Math.cos(yaw) * r * 0.8 + Math.cos(way) * far);
  }

  /** Dłoń prowadzi gałąź, Pix przechodzi obok, a puszczona gałąź odskakuje i dogasa. */
  async #pushBranch(): Promise<void> {
    const { stage, grid } = this.#world;
    const { actor, puppet } = stage;
    const { walker } = puppet;
    const across = { x: Math.cos(BRANCH.yaw), z: -Math.sin(BRANCH.yaw) };
    const from = { x: walker.x, z: walker.z };
    const goal = { x: from.x - across.x * 1.9, z: from.z - across.z * 1.9 };
    if (grid.clearance(goal.x, goal.z) < LANDING) {
      return;
    }
    await this.#run('gałąź', function* (this: Moments): Script {
      const grip = (): Grip => ({ point: this.#branchPoint(1.05, this.#pushed), fingers: facing(puppet, 0.5, 0.3, 0.8), thumb: facing(puppet, 0.2, 1, 0), curl: 0.7 });
      yield* reach(actor, 'right', 0.5, grip);
      yield* during(1.7, (share, dt) => {
        const part = ease(share);
        this.#pushed = -0.85 * Math.min(1, share * 1.5);
        moveTo(walker, mix(from.x, goal.x, part), mix(from.z, goal.z, part), dt);
        const { right } = puppet.pose;
        const { point } = grip();
        // Dłoń puszcza dopiero wtedy, gdy Pix minął gałąź.
        right.point.copyFrom(point);
        right.weight = share < 0.72 ? 1 : Math.max(0, 1 - (share - 0.72) * 9);
        if (share > 0.74) {
          this.#pushed = 0;
        }
      });
      halt(walker);
      yield* release(actor, 0.4);
      yield* during(0.9);
    }.bind(this), () => {
      this.#frame(BRANCH.yaw + 0.5, 0.5, 4);
    });
    this.#pushed = 0;
  }

  // --- ruch ---
  /** Miejsce lądowania sprawdza się przed odbiciem. Zajęte przez konia albo Patcha przerywa skok. */
  async #hopOver(side: 1 | -1): Promise<void> {
    const { stage, grid, pathfinder, ui } = this.#world;
    const { puppet } = stage;
    const { walker, pose } = puppet;
    const goal = { x: LOW_FENCE.x, z: LOW_FENCE.z - side * 1.15 };
    const isTaken = pathfinder.moving.some(({ x, z, radius }) => Math.hypot(x - goal.x, z - goal.z) < radius + LANDING) || this.#mol.isNear(goal, 1.2);
    if (grid.clearance(goal.x, goal.z) < LANDING || isTaken) {
      ui.toast('moment.noLanding');
      return;
    }
    const from = { x: walker.x, z: walker.z };
    await this.#run('przeskok', function* (): Script {
      yield* during(0.35, (share) => {
        pose.crouch = 0.13 * ease(share);
        pose.lean = 0.3 * ease(share);
      });
      const y = walker.y;
      const end = grid.floorHeight(goal.x, goal.z) ?? y;
      yield* during(0.62, (share) => {
        walker.x = mix(from.x, goal.x, share);
        walker.z = mix(from.z, goal.z, share);
        walker.y = mix(y, end, share);
        // Łuk ma zapas nad górną listwą, a kolana podciągają się nad nią.
        puppet.lift = 4 * 0.92 * share * (1 - share);
        const tuck = Math.sin(Math.PI * share);
        pose.sit = 0.72 * tuck;
        pose.crouch = 0.13 * Math.max(0, 1 - share * 4);
        pose.lean = 0.3 * (1 - share) + 0.12 * tuck;
        for (const [hand, sign] of [[pose.left, 1], [pose.right, -1]] as const) {
          hand.point.copyFrom(before(puppet, sign * 0.62, 1.15, 0.16));
          hand.fingers.copyFrom(facing(puppet, sign, 0.2, 0.2));
          hand.thumb.copyFrom(facing(puppet, 0, 0.2, 1));
          hand.curl = 0.15;
          hand.weight = tuck;
        }
      });
      puppet.lift = 0;
      pose.sit = 0;
      pose.left.weight = 0;
      pose.right.weight = 0;
      yield* during(0.42, (share) => {
        pose.crouch = 0.12 * Math.sin(Math.PI * Math.min(1, share * 1.15));
        pose.lean = 0.2 * (1 - share);
      });
      pose.crouch = 0;
      pose.lean = 0;
    });
  }

  /** Drabina: dłonie i stopy trafiają na kolejne szczeble, a na górze Pix przechodzi na pomost. */
  async #climb(): Promise<void> {
    const { stage, grid } = this.#world;
    if (!stage.begin('drabina')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor, puppet } = stage;
    const { walker, pose } = puppet;
    const { x, z, deck } = LOOKOUT;
    const ground = grid.floorHeight(x, z) ?? walker.y;
    const start = { x: walker.x, z: walker.z };
    const foot = { x, z: z + 1.82 };
    const rung = (k: number): Vector3 => {
      const y = 0.28 * k;
      return new Vector3(x, ground + y, z + 1.36 - (0.16 * (y + 0.1)) / (deck + 0.95));
    };
    const hold = (k: number, side: 1 | -1): Grip => {
      // Powyżej szczebli dłonie trzymają wystające podłużnice.
      const isRail = k > 8;
      const point = isRail ? new Vector3(x - side * 0.3, ground + 0.28 * k, z + 1.24) : rung(k).add(new Vector3(-side * 0.17, 0.02, 0.02));
      return { point, fingers: facing(puppet, 0, isRail ? 0.1 : 0.35, 1), thumb: facing(puppet, -side, 0, 0.2), curl: 1.05 };
    };
    const STEPS = 7;
    /** `climbed` to liczba pokonanych szczebli. Kończyny idą na przemian: lewa ręka z prawą nogą. */
    const show = (climbed: number): void => {
      const height = climbed * 0.28;
      walker.x = foot.x;
      walker.z = foot.z - 0.05 * Math.min(1, climbed);
      walker.y = ground;
      puppet.lift = height;
      const phase = climbed / 2;
      const footOf = (offset: number): number => {
        const p = phase + offset;
        const base = Math.floor(p);
        const part = Math.min(1, Math.max(0, (p - base - 0.45) / 0.55));
        return (base + ease(part) - offset) * 2 * 0.28;
      };
      stage.footing = (fx) => ground + Math.max(0, Math.min(STEPS * 0.28, footOf(fx < x ? 0 : 0.5)));
      for (const [hand, side, offset] of [[pose.left, 1, 0.5], [pose.right, -1, 0]] as const) {
        const p = phase + offset;
        const base = Math.floor(p);
        const part = Math.min(1, Math.max(0, (p - base - 0.45) / 0.55));
        const low = Math.round((base - offset) * 2) + 4;
        const a = hold(low, side);
        const b = hold(low + 2, side);
        const share = ease(part);
        hand.point.copyFrom(Vector3.Lerp(a.point, b.point, share));
        hand.point.z += Math.sin(Math.PI * share) * 0.1;
        hand.fingers.copyFrom(a.fingers);
        hand.thumb.copyFrom(a.thumb);
        hand.curl = 1.05 - 0.6 * Math.sin(Math.PI * share);
        hand.weight = 1;
      }
      pose.tilt = 0.07;
      pose.twist = 0.07 * Math.sin(climbed * Math.PI);
      pose.headPitch = -0.2;
    };
    this.#frame(0.75, 0.42, 4.4, 3.6);
    const top = { x, z: z + 0.25 };
    await stage.play((function* (): Script {
      yield* stepTo(puppet, foot, Math.PI, actor.body.walkSpeed);
      yield* reach(actor, 'right', 0.4, () => hold(4, -1));
      yield* reach(actor, 'left', 0.35, () => hold(5, 1));
      yield* during(4.4, (share) => {
        show(share * STEPS);
      });
      // Przejście na pomost: krok w przód, gdy dłonie trzymają podłużnice nad krawędzią.
      const from = { z: walker.z, lift: puppet.lift };
      yield* during(1.1, (share) => {
        const part = ease(share);
        walker.z = mix(from.z, top.z, part);
        puppet.lift = mix(from.lift, deck, Math.min(1, share * 1.8));
        const feet = ground + puppet.lift;
        stage.footing = () => feet;
        pose.sit = 0.35 * Math.sin(Math.PI * Math.min(1, share * 1.3));
        pose.left.weight = Math.min(1, 2.2 * (1 - share));
        pose.right.weight = Math.min(1, 1.8 * (1 - share));
        pose.tilt = 0.07 * (1 - part);
      });
      stage.footing = undefined;
      yield* stepTo(puppet, { x, z: z - 0.25 }, 0.9, 0.8);
      yield* during(1.6, (share) => {
        pose.headYaw = 0.6 * Math.sin(share * 2 * Math.PI);
      });
    })());
    this.#frame(0.78, 0.5, 9, 3.6);
    await this.#choose(say('object.ladder'), [{ id: 'down', label: say('prompt.climbDown') }]);
    this.#frame(0.75, 0.42, 4.4, 3.6);
    await stage.play((function* (): Script {
      yield* stepTo(puppet, top, Math.PI, 0.8);
      const lift = puppet.lift;
      yield* during(1.1, (share) => {
        const part = ease(share);
        walker.z = mix(top.z, foot.z - 0.05, part);
        puppet.lift = mix(lift, STEPS * 0.28, Math.max(0, share * 1.8 - 0.8));
        const feet = ground + puppet.lift;
        stage.footing = () => feet;
        for (const [hand, side, k] of [[pose.left, 1, 11], [pose.right, -1, 10]] as const) {
          const grip = hold(k, side);
          hand.point.copyFrom(grip.point);
          hand.fingers.copyFrom(grip.fingers);
          hand.thumb.copyFrom(grip.thumb);
          hand.curl = grip.curl;
          hand.weight = Math.min(1, share * 2.5);
        }
      });
      yield* during(4, (share) => {
        show(STEPS * (1 - share));
      });
      stage.footing = undefined;
      puppet.lift = 0;
      yield* release(actor, 0.4);
      yield* stepTo(puppet, start, Math.PI, actor.body.walkSpeed);
    })());
    stage.footing = undefined;
    stage.end();
  }

  // --- kontakty ---
  /** Sięga do klamki, a skrzydło rusza dopiero po dotknięciu. */
  async #openGate(gate: Gate, onToggle: (gate: Gate) => void): Promise<void> {
    const { stage, grid } = this.#world;
    const { actor, puppet } = stage;
    const { walker } = puppet;
    const { plan } = gate;
    const handle = gate.handle();
    const point = new Vector3(handle.x, plan.y + 0.86, handle.z);
    // Miejsce przy klamce, z którego skrzydło nie trafi w Pixa ani w płot.
    let close: { x: number; z: number; far: number } | undefined;
    for (let k = 0; k < 24; k++) {
      const angle = (k / 24) * 2 * Math.PI;
      const spot = { x: point.x + Math.sin(angle) * 0.74, z: point.z + Math.cos(angle) * 0.74 };
      const far = Math.hypot(spot.x - walker.x, spot.z - walker.z);
      if (gate.isFree(spot) && grid.clearance(spot.x, spot.z) > 0.3 && (close === undefined || far < close.far)) {
        close = { ...spot, far };
      }
    }
    if (close === undefined || close.far > 3.2) {
      // Bez miejsca na podejście furtka przestawia się tak jak dawniej.
      if (gate.isFree(walker)) {
        gate.toggle();
        onToggle(gate);
      }
      return;
    }
    const target = close;
    const yaw = Math.atan2(point.x - target.x, point.z - target.z);
    await this.#run('furtka', function* (): Script {
      if (target.far > 0.15) {
        yield* stepTo(puppet, target, Math.atan2(target.x - walker.x, target.z - walker.z), actor.body.walkSpeed * 1.3);
      }
      yield* stepTo(puppet, target, yaw, actor.body.walkSpeed);
      const grip = (): Grip => ({ point, fingers: facing(puppet, 0.2, -0.3, 1), thumb: facing(puppet, 0.9, 0.3, 0), curl: 0.85 });
      yield* reach(actor, 'right', 0.38, grip);
      yield* during(0.16, (share) => {
        puppet.pose.right.point.y = point.y - 0.03 * Math.sin(share * Math.PI);
      });
      if (gate.isFree(walker)) {
        gate.toggle();
        onToggle(gate);
      }
      yield* during(0.22, (share) => {
        const moved = gate.handle();
        puppet.pose.right.point.x = mix(point.x, moved.x, share * 0.4);
        puppet.pose.right.point.z = mix(point.z, moved.z, share * 0.4);
      });
      yield* release(actor, 0.35);
    });
  }

  /** Trzy stuknięcia knykciami i chwila nasłuchiwania z przekrzywioną głową. */
  async #knock(door: Doorway): Promise<void> {
    const { stage, ui, grid } = this.#world;
    const { actor, puppet } = stage;
    const { pose, walker } = puppet;
    /** Pod drzwiami są stopnie, więc wysokość Pixa idzie za gruntem. */
    const step = function* (to: { x: number; z: number }): Script {
      const walk = stepTo(puppet, to, door.yaw + Math.PI, actor.body.walkSpeed);
      for (let next = walk.next(); next.done !== true; next = walk.next(yield)) {
        walker.y = grid.floorHeight(walker.x, walker.z) ?? walker.y;
      }
    };
    const isDone = await this.#run('pukanie', function* (): Script {
      const ahead = (far: number): { x: number; z: number } => ({ x: door.x + Math.sin(door.yaw) * far, z: door.z + Math.cos(door.yaw) * far });
      const spot = ahead(0.5);
      // Tu skrzydła mijają Pixa, gdy się zamykają i otwierają.
      const start = ahead(0.95);
      door.shut(true);
      yield* step(start);
      yield* during(0.45);
      yield* step(spot);
      let back = 0.09;
      // Pięść trafia w deski obok głowy, a nie pod nią, bo wyżej weszłaby w obudowę.
      const grip = (): Grip => ({ point: before(puppet, -0.3, 0.92, 0.46 - back), fingers: facing(puppet, 0.1, 0.35, 1), thumb: facing(puppet, 1, 0.1, 0), curl: 1.25 });
      yield* reach(actor, 'right', 0.5, grip);
      yield* during(0.95, (share) => {
        back = 0.09 * Math.abs(Math.cos(share * 3 * Math.PI));
        pose.right.point.copyFrom(grip().point);
      });
      yield* release(actor, 0.4);
      yield* during(1.5, (share) => {
        const part = Math.sin(Math.PI * share);
        pose.headYaw = 0.5 * part;
        pose.lean = 0.16 * part;
      });
      yield* step(start);
    }, () => {
      this.#frame(door.yaw + 1.25, 0.4, 3.2);
    });
    door.shut(false);
    if (isDone) {
      ui.toast('moment.noAnswer');
    }
  }

  // --- przedmioty w dłoniach ---
  /** Siada z książką, otwiera ją na zawiasie, czyta, przewraca kartkę i zamyka. */
  async #read(yaw: number): Promise<void> {
    const { stage } = this.#world;
    const { actor, puppet, props } = stage;
    const book = props.make('ksiazka_L', 'ksiazka_P', 'ksiazka_kartka');
    const [left, right, leaf] = [book.part('ksiazka_L'), book.part('ksiazka_P'), book.part('ksiazka_kartka')];
    this.#frame(yaw + 1.45, 0.3, 1.9, 1.7);
    const open = (share: number): void => {
      // Obie okładki obracają się wokół grzbietu.
      left?.rotation.set(0, 0, (1 - share) * 1.52 + 0.1);
      right?.rotation.set(0, 0, -(1 - share) * 1.52 - 0.1);
      leaf?.rotation.set(0, 0, (1 - share) * 1.5 + 0.14);
    };
    const pose = (): { position: Vector3; rotation: Quaternion } => ({
      position: before(puppet, 0, 0.86, 0.58),
      rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw + Math.PI, 0, 0).multiply(Quaternion.RotationYawPitchRoll(0, 0.62, 0)),
    });
    const grip = (side: 1 | -1) => ({ position, rotation }: { position: Vector3; rotation: Quaternion }): Grip => ({
      point: position.add(new Vector3(-side * 0.17, -0.005, 0.02).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, -side * 0.55, 0.25, 0.6), thumb: facing(puppet, 0, 0.9, -0.2), curl: 0.5,
    });
    await stage.play((function* (): Script {
      open(0);
      yield* during(0.8, (share, dt) => {
        const item = pose();
        item.position = Vector3.Lerp(before(puppet, -0.32, 0.6, 0.1), item.position, ease(share));
        book.put(item);
        holdItem(actor, item, { left: grip(1), right: grip(-1) }, dt);
      });
      yield* during(0.8, (share, dt) => {
        open(ease(share));
        book.put(pose());
        holdItem(actor, pose(), { left: grip(1), right: grip(-1) }, dt);
      });
      for (let page = 0; page < 2; page++) {
        yield* during(2.4, (share, dt) => {
          book.put(pose());
          holdItem(actor, pose(), { left: grip(1), right: grip(-1) }, dt);
          puppet.pose.headYaw = 0.14 * Math.sin(share * 6 * Math.PI);
        });
        // Prawa dłoń przerzuca kartkę na drugą stronę.
        yield* during(0.9, (share, dt) => {
          const item = pose();
          book.put(item);
          holdItem(actor, item, { left: grip(1) }, dt);
          const turn = ease(share) * Math.PI;
          leaf?.rotation.set(0, 0, 0.14 + turn * 0.91);
          const at = new Vector3(Math.cos(0.14 + turn * 0.91) * 0.16, 0.03 + Math.sin(0.14 + turn * 0.91) * 0.16, 0.06).applyRotationQuaternionInPlace(item.rotation).addInPlace(item.position);
          puppet.pose.right.point.copyFrom(at);
        });
        leaf?.rotation.set(0, 0, 0.14);
      }
      yield* during(0.7, (share, dt) => {
        open(1 - ease(share));
        book.put(pose());
        holdItem(actor, pose(), { left: grip(1), right: grip(-1) }, dt);
      });
      yield* release(actor, 0.4);
    })());
    props.drop(book);
  }

  /** Harmonijka czterech pól rozkłada się od środka. Mapę ma tylko ten, kto ją zdobył. */
  async #unfold(yaw: number): Promise<void> {
    const { stage } = this.#world;
    const { actor, puppet, props } = stage;
    const map = props.make('mapa_0', 'mapa_1', 'mapa_2', 'mapa_3');
    this.#frame(yaw + 1.3, 0.42, 1.9, 1.7);
    let half = 0.05;
    const fold = (share: number): void => {
      const angle = (1 - share) * 1.45 + 0.05;
      const width = 0.178 * Math.cos(angle);
      half = width * 2;
      for (let k = 0; k < 4; k++) {
        const part = map.part(`mapa_${String(k)}`);
        part?.position.set((k - 1.5) * width, 0.089 * Math.sin(angle) * (k % 2 === 0 ? 1 : 1), 0);
        part?.rotation.set(0, 0, k % 2 === 0 ? angle : -angle);
      }
    };
    const pose = (): { position: Vector3; rotation: Quaternion } => ({
      position: before(puppet, 0, 0.8, 0.64),
      rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw + Math.PI, 0, 0).multiply(Quaternion.RotationYawPitchRoll(0, 0.7, 0)),
    });
    const grip = (side: 1 | -1) => ({ position, rotation }: { position: Vector3; rotation: Quaternion }): Grip => ({
      point: position.add(new Vector3(-side * (half - 0.01), 0.005, 0.03).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, -side * 0.35, 0.1, 0.8), thumb: facing(puppet, 0, 1, 0), curl: 0.75,
    });
    const keep = (dt: number): void => {
      map.put(pose());
      holdItem(actor, pose(), { left: grip(1), right: grip(-1) }, dt);
    };
    await stage.play((function* (): Script {
      fold(0);
      yield* during(0.6, (_, dt) => {
        keep(dt);
      });
      yield* during(1.3, (share, dt) => {
        fold(ease(share));
        keep(dt);
      });
      yield* during(4, (share, dt) => {
        keep(dt);
        puppet.pose.headYaw = 0.22 * Math.sin(share * 4 * Math.PI);
      });
      yield* during(1, (share, dt) => {
        fold(1 - ease(share));
        keep(dt);
      });
      yield* release(actor, 0.4);
    })());
    props.drop(map);
  }

  /** Laptop na kolanach: ekran wstaje na zawiasie, a palce trafiają w klawiaturę. */
  async #type(yaw: number): Promise<void> {
    const { stage } = this.#world;
    const { actor, puppet, props } = stage;
    const laptop = props.make('laptop_spod', 'laptop_ekran');
    const lid = laptop.part('laptop_ekran');
    const screen = new TextScreen(this.#world.scene, 0.41, 0.25);
    if (lid !== undefined) {
      screen.mesh.parent = lid;
      screen.mesh.position.set(0, 0.15, 0.012);
    }
    this.#frame(yaw + 1.95, 0.3, 1.9, 1.7);
    const size = actor.body.size;
    const pose = (): { position: Vector3; rotation: Quaternion } => ({
      position: before(puppet, 0, actor.body.seatBase * size + 0.13, 0.54),
      rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw + Math.PI, 0, 0),
    });
    const grip = (side: 1 | -1, reachTo = 0) => ({ position, rotation }: { position: Vector3; rotation: Quaternion }): Grip => ({
      point: position.add(new Vector3(-side * (0.09 + reachTo), 0.04, -0.02).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, -side * 0.12, -0.35, 1), thumb: facing(puppet, -side, 0.1, 0.1), curl: 0.5,
    });
    const { clock, state } = this.#world;
    let drawn = -1;
    const draw = (time: number): void => {
      const step = Math.floor(time * 3);
      if (step === drawn) {
        return;
      }
      drawn = step;
      const hour = `${String(Math.floor(clock.hour)).padStart(2, '0')}:${String(Math.floor((clock.hour % 1) * 60)).padStart(2, '0')}`;
      const isPolish = language() === 'pl';
      const lines = isPolish
        ? ['KERNEL / notatki Pixa', `godzina ${hour}`, `bity ${String(state.bits)}`, 'lipiec. cisza. można oddychać.']
        : ['KERNEL / Pix’s notes', `time ${hour}`, `bits ${String(state.bits)}`, 'July. Quiet. Room to breathe.'];
      let left = Math.floor(time * 14);
      screen.draw(lines.map((line) => {
        const shown = line.slice(0, Math.max(0, left));
        left -= line.length;
        return shown;
      }), step % 2 === 0);
    };
    await stage.play((function* (): Script {
      lid?.rotation.set(1.55, 0, 0);
      yield* during(0.7, (share, dt) => {
        const item = pose();
        item.position = Vector3.Lerp(before(puppet, -0.3, 0.55, 0.15), item.position, ease(share));
        laptop.put(item);
        holdItem(actor, item, { left: grip(1, 0.12), right: grip(-1, 0.12) }, dt);
      });
      yield* during(0.8, (share, dt) => {
        lid?.rotation.set(1.55 - 1.8 * ease(share), 0, 0);
        laptop.put(pose());
        holdItem(actor, pose(), { left: grip(1, 0.12), right: grip(-1) }, dt);
      });
      yield* during(6.4, (share, dt) => {
        const time = share * 6.4;
        draw(time);
        laptop.put(pose());
        holdItem(actor, pose(), { left: grip(1), right: grip(-1) }, dt);
        // Każdy palec ma własny rytm, a dłonie lekko wędrują po rzędach.
        for (const [hand, offset] of [[puppet.pose.left, 0], [puppet.pose.right, 1.3]] as const) {
          hand.taps = [0, 1, 2].map((k) => 0.3 * Math.max(0, Math.sin(time * (9 + k * 1.7) + k * 2 + offset)));
          hand.point.addInPlace(facing(puppet, 0.03 * Math.sin(time * 2.1 + offset), 0, 0));
        }
      });
      puppet.pose.left.taps = [0, 0, 0];
      puppet.pose.right.taps = [0, 0, 0];
      yield* during(0.7, (share, dt) => {
        lid?.rotation.set(-0.25 + 1.8 * ease(share), 0, 0);
        laptop.put(pose());
        holdItem(actor, pose(), { left: grip(1, 0.12), right: grip(-1) }, dt);
      });
      yield* release(actor, 0.4);
    })());
    screen.dispose();
    props.drop(laptop);
  }

  // --- towarzysze i emocje ---
  /** Przybicie dłoni na wysokości, do której sięga Pix i do której sięga Patch na obecnych nogach. */
  async #greetMol(): Promise<void> {
    const { stage } = this.#world;
    const mol = this.#mol;
    const { actor, puppet } = stage;
    const { walker } = puppet;
    if (!stage.begin('powitanie')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const at = mol.position;
    const yaw = Math.atan2(at.x - walker.x, at.z - walker.z);
    mol.hold({ x: at.x, z: at.z, yaw: yaw + Math.PI });
    const gap = 1.62;
    const spot = { x: at.x - Math.sin(yaw) * gap, z: at.z - Math.cos(yaw) * gap };
    if (this.#world.grid.clearance(spot.x, spot.z) > 0.5) {
      await stage.play(stepTo(puppet, spot, yaw, actor.body.walkSpeed));
    }
    // Wspólna wysokość: bark Pixa z zapasem, ale nie wyżej niż bark Patcha na obecnych nogach.
    const reachOf = (who: typeof actor): number => who.puppet.walker.y + who.body.shoulderY * who.body.size * 1.32;
    const high = Math.min(reachOf(actor), reachOf(mol.actor));
    const middle = new Vector3(mix(walker.x, at.x, 0.44), high, mix(walker.z, at.z, 0.44));
    this.#frame(yaw - Math.PI / 2, 0.35, 3.2);
    const clap = (who: typeof actor): Script => (function* (): Script {
      const { puppet: own } = who;
      const palm = (back: number) => (): Grip => ({ point: middle.subtract(facing(own, 0, 0, 1).scale(back)).add(new Vector3(0, 0.06, 0)), fingers: new Vector3(0, 1, 0), thumb: facing(own, 1, 0, 0), curl: 0.08 });
      yield* reach(who, 'right', 0.6, palm(0.22));
      yield* during(0.16, (share) => {
        own.pose.right.point.copyFrom(palm(0.22 * (1 - share) + 0.02)().point);
      });
      yield* during(0.3, (share) => {
        own.pose.right.point.copyFrom(palm(0.02 + 0.12 * share)().point);
      });
      yield* release(who, 0.5);
    })();
    await Promise.all([stage.play(clap(actor)), mol.play(clap(mol.actor))]);
    await stage.play(this.#feel('joy'));
    mol.release();
    stage.end();
  }

  /** Emocja jako krótka scenka. Oczy, głowa, dłonie i środek ciężkości działają razem. */
  *#feel(mood: Mood): Script {
    const { stage } = this.#world;
    const { actor, puppet } = stage;
    const { pose } = puppet;
    const { parts } = stage.pix;
    const eyes = (value: number): void => {
      if (parts !== undefined) {
        parts.eyes = value;
      }
    };
    const both = (x: number, y: number, z: number, curl: number, inward = 0.35): Record<'left' | 'right', () => Grip> => ({
      left: () => ({ point: before(puppet, x, y, z), fingers: facing(puppet, -inward, 1, 0.1), thumb: facing(puppet, -0.4, 0, -1), curl }),
      right: () => ({ point: before(puppet, -x, y, z), fingers: facing(puppet, inward, 1, 0.1), thumb: facing(puppet, 0.4, 0, -1), curl }),
    });
    const calm = { tilt: 0, push: 0, crouch: 0, lean: 0, twist: 0 };
    if (mood === 'surprise') {
      const hands = both(0.36, 1.12, 0.3, 0.1);
      eyes(1.3);
      yield* reach(actor, 'right', 0.16, hands.right, { other: hands.left, stance: { ...calm, tilt: -0.12, lean: -0.18 }, isHeadFree: true });
      yield* reach(actor, 'left', 0.1, hands.left, { stance: { ...calm, tilt: -0.12, lean: -0.18 }, isHeadFree: true });
      yield* during(0.8, (share) => {
        puppet.lift = 0.1 * Math.max(0, Math.sin(share * 5)) * (1 - share);
        pose.headPitch = -0.12;
      });
      puppet.lift = 0;
    } else if (mood === 'think') {
      const chin = (): Grip => ({ point: before(puppet, -0.05, 1.05, 0.38), fingers: facing(puppet, 0.45, 0.8, -0.1), thumb: facing(puppet, 0.5, -0.3, -0.6), curl: 0.7 });
      yield* reach(actor, 'right', 0.6, chin, { stance: { ...calm, tilt: 0.02, twist: 0.1 }, isHeadFree: true });
      yield* during(2, (share) => {
        pose.headPitch = -0.28 * Math.sin(Math.PI * share);
        pose.headYaw = 0.35 * Math.sin(Math.PI * share);
        eyes(0.72);
        pose.right.taps = [0.2 * Math.max(0, Math.sin(share * 20)), 0, 0];
      });
      pose.right.taps = [0, 0, 0];
    } else if (mood === 'fear') {
      const hands = both(0.2, 0.8, 0.52, 0.9);
      eyes(1.25);
      yield* reach(actor, 'right', 0.25, hands.right, { other: hands.left, stance: { ...calm, crouch: 0.1, lean: 0.24, tilt: -0.06 }, isHeadFree: true });
      yield* reach(actor, 'left', 0.12, hands.left, { stance: { ...calm, crouch: 0.1, lean: 0.24, tilt: -0.06 }, isHeadFree: true });
      yield* during(1.5, (share) => {
        const shake = Math.sin(share * 70) * 0.012 * (1 - share * 0.5);
        pose.twist = shake * 2;
        pose.headYaw = 0.45 * Math.sin(share * 7);
        pose.crouch = 0.1 + shake;
      });
    } else {
      // Głowa jest szeroka, więc ręce idą w górę na boki. Bliżej weszłyby w obudowę.
      const hands = both(0.72, 1.3, 0.22, 0.25, -0.5);
      eyes(0.62);
      yield* reach(actor, 'right', 0.3, hands.right, { other: hands.left, stance: calm, isHeadFree: true });
      yield* reach(actor, 'left', 0.12, hands.left, { stance: calm, isHeadFree: true });
      yield* during(1.3, (share) => {
        puppet.lift = 0.16 * Math.abs(Math.sin(share * 3 * Math.PI));
        pose.crouch = 0.04 * (1 - Math.abs(Math.sin(share * 3 * Math.PI)));
        pose.twist = 0.14 * Math.sin(share * 3 * Math.PI);
        pose.headPitch = -0.16;
        for (const side of ['left', 'right'] as const) {
          pose[side].point.copyFrom(hands[side]().point);
        }
      });
      puppet.lift = 0;
    }
    eyes(1);
    yield* release(actor, 0.4);
  }

  /** Emocje na życzenie, na przykład przed lustrem. Trwająca scenka zostaje, a emocja jest jej częścią. */
  feel(mood: Mood): Promise<void> {
    return this.#world.stage.play(this.#feel(mood));
  }

  /** Nagłe zjawisko obok Pixa: galopujący koń przy samym płocie, żaba wskakująca do wody. */
  startle(mood: 'surprise' | 'fear'): void {
    if (this.#startle > 0 || this.reflexes.isActive || this.#world.stage.isBusy || this.#isWalking) {
      return;
    }
    this.#startle = 30;
    this.reflexes.start(mood, this.#feel(mood));
  }

  get #isWalking(): boolean {
    const { velocityX, velocityZ } = this.#world.stage.puppet.walker;
    return Math.hypot(velocityX, velocityZ) > 0.25;
  }

  // --- pogoda ---
  update(dt: number): void {
    const { climate, stage, clock, ui } = this.#world;
    // Gałąź na sprężynie: dłoń ją prowadzi, a puszczona odskakuje i dogasa. Wiatr porusza ją lekko.
    const spring = this.#branchSpring;
    const step = Math.min(dt, 0.04);
    if (this.#pushed !== 0) {
      spring.angle += (this.#pushed - spring.angle) * Math.min(1, dt * 22);
      spring.speed = 0;
    } else {
      spring.speed += (-spring.angle * 46 - spring.speed * 2.6) * step;
      spring.angle += spring.speed * step;
    }
    const wind = Math.sin(climate.time * 1.3) * 0.03 + Math.sin(climate.time * 3.1) * 0.012;
    const root = this.#branchPoint(0);
    root.y -= 0.1;
    this.#branch.put({ position: root, rotation: Quaternion.RotationYawPitchRoll(BRANCH.yaw + spring.angle + wind, wind * 0.6 - 0.04, 0) });
    this.#branch.isShown = Math.hypot(stage.puppet.walker.x - BRANCH.x, stage.puppet.walker.z - BRANCH.z) < 30;
    const { position } = this.#mol;
    Object.assign(this.#greet, { x: position.x, y: position.y + 1.1, z: position.z });
    this.#startle = Math.max(0, this.#startle - dt);
    this.#weather = Math.max(0, this.#weather - dt);
    this.#glare = Math.max(0, this.#glare - dt);
    this.reflexes.update(dt, this.#isWalking, stage.isBusy);
    if (stage.isBusy || this.reflexes.isActive || this.#isWalking || !ui.isPlaying) {
      return;
    }
    // Podmuch: wiatr ma własne fale, a reakcja przychodzi rzadko i tylko podczas stania.
    if (this.#weather === 0 && Math.sin(climate.time * 0.11) > 0.985) {
      this.#weather = WEATHER_GAP;
      this.reflexes.react('gust');
    }
    // Niskie słońce świeci w oczy, gdy Pix patrzy w jego stronę.
    const [sx, sy, sz] = climate.sky.lightDirection;
    const { yaw } = stage.puppet.walker;
    const isFacing = Math.sin(yaw) * -sx + Math.cos(yaw) * -sz > 0.75 || Math.sin(yaw) * sx + Math.cos(yaw) * sz > 0.75;
    if (this.#glare === 0 && climate.sky.nightFactor < 0.2 && Math.abs(sy) < 0.55 && clock.hour > 5.5 && isFacing) {
      this.#glare = WEATHER_GAP * 2;
      this.reflexes.react('glare');
    }
  }
}
