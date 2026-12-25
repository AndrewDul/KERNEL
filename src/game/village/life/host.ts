import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, type Script } from '../../animation/script.js';
import { before, facing, holdItem, reach, release, type Grip, type ItemPose } from '../../home/gestures.js';
import type { Vec2, WalkGrid } from '../../movement.js';
import type { InteriorPlan, Spot } from '../interiors.js';
import { Agent, handleGrip, handleYaw, rimGrip, transfer } from './agent.js';
import { advance, freeSlot, nextBatch, nextClear, nextMove, remove, tableOf, type Dish, type Order, type OrderBook } from './orders.js';
import type { Prop, Props } from './props.js';
import type { Steam } from './steam.js';

/** Z tej odległości od brzegu blatu klipy i dłonie karczmarza sięgają naczyń. */
const REACH_EDGE = 0.69;
const TOP = 0.945;
/** Najdalsze naczynie, które Host postawi z jednego miejsca. */
const ARM = 1.32;

export interface HostWorld {
  plan: InteriorPlan;
  grid: WalkGrid;
  props: Props;
  steam: Steam;
  book: () => OrderBook;
  /** Miejsce naczynia: stół albo lada. */
  dishAt: (order: Order) => Vector3;
  isPresent: (seat: string) => boolean;
  /** Krzesło, na którym siedzi Pix. */
  seatOf: () => string | undefined;
  /** Naczynia stojące na stołach, według numeru zamówienia. */
  dishes: Map<number, Prop>;
  /** Zmienił się etap zamówienia, więc trzeba zapisać grę. */
  onChange: () => void;
  /** Otwiera i zamyka drzwi lodówki albo pieca, od 0 do 1. */
  open: (part: 'lodowka' | 'drzwiczki', share: number) => void;
  /** Gość, z którym Host może zamienić słowo. */
  guest: () => (Vec2 & { isSeated: boolean }) | undefined;
}

const PARTS: Readonly<Record<Dish, string[]>> = {
  beer: ['kufel', 'piwo'],
  coffee: ['filizanka', 'kawa'],
  food: ['talerz', 'widelec', ...Array.from({ length: 5 }, () => 'pierog')],
};

/** Składa porcję i pokazuje, ile z niej zostało. */
export function makeDish(props: Props, dish: Dish): Prop {
  if (dish !== 'food') {
    return props.make(...PARTS[dish]);
  }
  const plate = props.make('talerz', 'widelec', 'pierog_0', 'pierog_1', 'pierog_2', 'pierog_3', 'pierog_4');
  plate.part('widelec')?.position.set(0.185, 0, 0.01);
  return plate;
}

export function showDish(prop: Prop, order: Pick<Order, 'dish' | 'left'>, bites: number): void {
  const share = order.left / bites;
  if (order.dish === 'food') {
    for (let k = 0; k < 5; k++) {
      prop.part(`pierog_${String(k)}`)?.setEnabled(k < order.left);
    }
    return;
  }
  const liquid = prop.part(order.dish === 'beer' ? 'piwo' : 'kawa');
  if (liquid !== undefined) {
    liquid.setEnabled(order.left > 0);
    // Poziom opada wzdłuż ścianki, a filiżanka zwęża się ku dołowi.
    liquid.position.y = -(1 - share) * (order.dish === 'beer' ? 0.105 : 0.042);
    const narrow = order.dish === 'beer' ? 1 : 0.62 + 0.38 * share;
    liquid.scaling.set(narrow, 1, narrow);
  }
}

/** Chwyt za naczynie zależny od jego kształtu. */
export const gripOf = (dish: Dish): ((item: ItemPose) => Grip) =>
  dish === 'beer' ? handleGrip(0.098, 0.088) : dish === 'coffee' ? handleGrip(0.075, 0.055) : rimGrip(0.147);

/**
 * Host: nalewa, parzy, gotuje, nosi tacę, podaje i sprząta. Gdy nie ma zamówień, zajmuje się lokalem.
 * Każda czynność to jeden generator, więc w każdej chwili robi tylko jedną rzecz.
 */
export class Host {
  readonly agent: Agent;
  readonly #world: HostWorld;
  readonly #tray: Prop;
  readonly #trayHome: ItemPose;
  readonly #random: () => number;
  #last = '';
  /** Rzeczy na tacy, każda ze swoim polem. */
  readonly #load: { order: Order; prop: Prop; slot: number }[] = [];
  #cloth: Prop;
  /** Skrzynka stojąca przy półce, dopóki Host jej nie odniesie. */
  #box: Prop | undefined;
  #greetIn = 0;
  #wasNear = false;
  /** Nazwa bieżącej czynności, do testów i diagnostyki. */
  task = 'spoczynek';

  constructor(agent: Agent, world: HostWorld, random: () => number = Math.random) {
    this.agent = agent;
    this.#world = world;
    this.#random = random;
    const { plan, props } = world;
    this.#tray = props.make('taca');
    const [x, , z] = plan.find('use', 'lada').at;
    const home = plan.place([x + 0.62, TOP, z + REACH_EDGE + 0.29]);
    this.#trayHome = { position: new Vector3(home.x, home.y, home.z), rotation: Quaternion.RotationYawPitchRoll(home.yaw, 0, 0) };
    this.#tray.put(this.#trayHome);
    this.#cloth = props.make('scierka');
    this.#cloth.isShown = false;
  }

  /** Ktoś zamówił, więc zajęcia dla zabicia czasu się kończą. */
  readonly #isWanted = (): boolean => nextBatch(this.#world.book()).length > 0 || this.#toMove().length > 0;
  readonly #toMove = (): Order[] => nextMove(this.#world.book(), 'pix', this.#world.seatOf());

  /** Kolejne zadanie, gdy poprzednie się skończyło. */
  update(dt: number, pix: Vec2): void {
    const { walker } = this.agent.actor.puppet;
    this.#greetIn -= dt;
    const isNear = Math.hypot(pix.x - walker.x, pix.z - walker.z) < 7;
    const arrives = isNear && !this.#wasNear;
    this.#wasNear = isNear;
    if (this.agent.isBusy) {
      return;
    }
    const batch = nextBatch(this.#world.book());
    const clear = nextClear(this.#world.book(), this.#world.isPresent);
    if (batch.length > 0) {
      this.#start('obsługa', this.#serve(batch));
    } else if (this.#toMove().length > 0) {
      this.#start('przenoszenie', this.#relocate(this.#toMove()));
    } else if (clear.length > 0) {
      this.#start('sprzątanie', this.#clear(clear));
    } else if ((arrives || isNear) && this.#greetIn <= 0) {
      this.#greetIn = 90;
      this.#start('powitanie', this.#greet(pix));
    } else {
      this.#start(...this.#idle());
    }
  }

  #start(name: string, script: Script): void {
    this.task = name;
    this.agent.run(script);
  }

  *#greet(pix: Vec2): Script {
    const { walker } = this.agent.actor.puppet;
    yield* this.agent.face(Math.atan2(pix.x - walker.x, pix.z - walker.z));
    yield* this.agent.play('Greet');
  }

  // --- obsługa ---
  *#serve(orders: readonly Order[]): Script {
    const { onChange } = this.#world;
    const batch = [...orders];
    for (let next = batch.shift(); next !== undefined; next = batch.shift()) {
      const order = next;
      // Gość mógł zrezygnować, zanim przyszła jego kolej.
      if (order.stage !== 'waiting' || !this.#world.book().all.includes(order)) {
        continue;
      }
      advance(order, 'making');
      onChange();
      const prop = yield* this.#make(order.dish);
      yield* this.#ontoTray(order, prop);
      advance(order, 'ready');
      onChange();
      // To, co gość domówił w międzyczasie, jedzie na tej samej tacy.
      if (batch.length === 0 && this.#load.length < 3) {
        batch.push(...nextBatch(this.#world.book()).filter(({ seat }) => tableOf(seat) === tableOf(order.seat)).slice(0, 3 - this.#load.length));
      }
    }
    if (this.#load.length === 0) {
      return;
    }
    if (orders.some(({ seat }) => tableOf(seat) === 'lada')) {
      yield* this.#ontoCounter();
      return;
    }
    yield* this.#lift();
    for (const [table, items] of this.#byTable()) {
      yield* this.agent.goTo(this.#sides(table, items.map(({ order }) => this.#world.dishAt(order))));
      for (const item of items) {
        yield* this.#putDown(item);
      }
      yield* during(0.3);
    }
    yield* this.#return();
  }

  *#make(dish: Dish): Generator<undefined, Prop, number> {
    const { plan, props, steam } = this.#world;
    const { agent } = this;
    if (dish === 'beer') {
      yield* agent.goTo(plan.use('lada'));
      const mug = makeDish(props, dish);
      mug.isShown = false;
      // Klip stawia kufel na ladzie w chwili `serve`. Odtąd stoi tam zwykły rekwizyt.
      const { puppet } = agent.actor;
      const spot = (): Vector3 => {
        const at = agent.character.positionOf('Mug', new Vector3());
        return new Vector3(at.x, puppet.walker.y + TOP, at.z);
      };
      let isServed = false;
      yield* agent.play('PourBeer', undefined, (marker) => {
        isServed ||= marker === 'serve';
      });
      mug.at(spot(), handleYaw(puppet.walker.yaw));
      mug.isShown = isServed;
      mug.isShown = true;
      yield* during(0.05);
      return mug;
    }
    if (dish === 'coffee') {
      yield* agent.goTo(plan.use('ekspres'));
      const cup = makeDish(props, dish);
      const liquid = cup.part('kawa');
      liquid?.setEnabled(false);
      const yaw = agent.actor.puppet.walker.yaw;
      const place = (x: number, z: number, y = TOP): ItemPose => ({
        position: before(agent.actor.puppet, x, y, z),
        rotation: Quaternion.RotationYawPitchRoll(handleYaw(yaw), 0, 0),
      });
      cup.put(place(-0.52, 0.86));
      yield* transfer(agent.actor, cup, 'right', () => place(0.0, 0.84, 1.045), gripOf(dish));
      const spout = before(agent.actor.puppet, 0, 1.22, 0.84);
      yield* reach(agent.actor, 'right', 0.4, () => ({
        point: before(agent.actor.puppet, -0.2, 1.36, 0.72),
        fingers: facing(agent.actor.puppet, 0, 0.1, 1),
        thumb: facing(agent.actor.puppet, 1, 0.4, 0),
        curl: 0.35,
      }));
      steam.blow(spout, 3.4);
      yield* release(agent.actor, 0.4);
      yield* during(2.8, (share) => {
        if (liquid !== undefined) {
          liquid.setEnabled(share > 0.12);
          liquid.position.y = -(1 - share) * 0.045;
          liquid.scaling.set(0.62 + 0.38 * share, 1, 0.62 + 0.38 * share);
        }
      });
      yield* this.#fetch(cup, dish);
      return cup;
    }
    yield* agent.goTo(plan.use('lodowka'));
    const doorGrip = (share: number): Grip => ({
      point: before(agent.actor.puppet, -0.34 - 0.2 * share, 1.15, 0.62 - 0.34 * share),
      fingers: facing(agent.actor.puppet, 0.2, 0, 1),
      thumb: facing(agent.actor.puppet, 0, 1, 0),
      curl: 0.9,
    });
    yield* reach(agent.actor, 'right', 0.5, () => doorGrip(0));
    yield* during(0.8, (share) => {
      this.#world.open('lodowka', ease(share));
      agent.actor.puppet.pose.right.point.copyFrom(doorGrip(ease(share)).point);
    });
    yield* reach(agent.actor, 'left', 0.7, () => ({
      point: before(agent.actor.puppet, 0.05, 1.05, 0.95),
      fingers: facing(agent.actor.puppet, 0, -0.1, 1),
      thumb: facing(agent.actor.puppet, -1, 0.3, 0),
      curl: 0.7,
    }));
    yield* release(agent.actor, 0.5, ['left']);
    yield* during(0.7, (share) => {
      this.#world.open('lodowka', 1 - ease(share));
      agent.actor.puppet.pose.right.point.copyFrom(doorGrip(1 - ease(share)).point);
    });
    yield* release(agent.actor, 0.4);
    yield* agent.goTo(plan.use('piec'));
    const plate = makeDish(props, dish);
    for (let k = 0; k < 5; k++) {
      plate.part(`pierog_${String(k)}`)?.setEnabled(false);
    }
    const yaw = agent.actor.puppet.walker.yaw;
    const rest = (): ItemPose => ({ position: before(agent.actor.puppet, 0.52, 0.957, 0.74), rotation: Quaternion.RotationYawPitchRoll(handleYaw(yaw), 0, 0) });
    plate.put(rest());
    steam.blow(before(agent.actor.puppet, 0, 1.12, 0.98), 6);
    const stir = (time: number): Grip => ({
      point: before(agent.actor.puppet, 0.05 * Math.sin(time * 4.4), 1.2 + 0.01 * Math.sin(time * 9), 0.92 + 0.05 * Math.cos(time * 4.4)),
      fingers: facing(agent.actor.puppet, 0, -0.75, 0.65),
      thumb: facing(agent.actor.puppet, 1, 0.3, 0),
      curl: 0.8,
    });
    yield* reach(agent.actor, 'right', 0.5, () => stir(0));
    yield* during(3.4, (share) => {
      const { right } = agent.actor.puppet.pose;
      right.point.copyFrom(stir(share * 3.4).point);
    });
    for (let k = 0; k < 5; k++) {
      // Dłoń przenosi każdą porcję z garnka nad talerz.
      const over = rest().position.add(new Vector3(0, 0.12, 0));
      const from = stir(0).point;
      yield* during(0.42, (share) => {
        const { right } = agent.actor.puppet.pose;
        right.point.copyFrom(Vector3.Lerp(from, over, Math.sin(Math.PI * share)));
        if (share > 0.5) {
          plate.part(`pierog_${String(k)}`)?.setEnabled(true);
        }
      });
    }
    yield* release(agent.actor, 0.35);
    yield* this.#fetch(plate, dish);
    return plate;
  }

  /** Przynosi gotową porcję w prawej dłoni do lady, gdzie leży taca. */
  *#fetch(prop: Prop, dish: Dish): Script {
    const { agent } = this;
    const { puppet } = agent.actor;
    const held = (): ItemPose => ({
      position: before(puppet, -0.3, 1.02, 0.5),
      rotation: Quaternion.RotationYawPitchRoll(handleYaw(puppet.walker.yaw), 0, 0),
    });
    yield* transfer(agent.actor, prop, 'right', held, gripOf(dish), { keeps: true });
    agent.carry = (dt) => {
      const pose = held();
      prop.put(pose);
      holdItem(agent.actor, pose, { right: gripOf(dish) }, dt);
    };
    yield* agent.goTo(this.#world.plan.use('lada'));
    agent.carry = undefined;
  }

  /** Pole na tacy w świecie. */
  #trayPlace(slot: number, dish: Dish): ItemPose {
    const { position, rotation } = this.#tray.pose;
    const angle = (slot / 3) * 2 * Math.PI + 0.5;
    const radius = this.#load.length === 0 && dish === 'food' ? 0.03 : 0.135;
    const offset = new Vector3(Math.cos(angle) * radius, 0.009, Math.sin(angle) * radius).applyRotationQuaternionInPlace(rotation);
    return { position: position.add(offset), rotation: Quaternion.RotationYawPitchRoll(yawOf(rotation) + (dish === 'food' ? 0 : Math.PI), 0, 0) };
  }

  *#ontoTray(order: Order, prop: Prop): Script {
    const taken = new Set(this.#load.map(({ slot }) => slot));
    const slot = [0, 1, 2].find((free) => !taken.has(free)) ?? 0;
    const place = this.#trayPlace(slot, order.dish);
    yield* transfer(this.agent.actor, prop, 'right', () => place, gripOf(order.dish));
    this.#load.push({ order, prop, slot });
  }

  /** Taca w lewej dłoni, zawsze w poziomie, także przy skręcie. */
  #carried(): ItemPose {
    const { puppet } = this.agent.actor;
    return {
      position: before(puppet, 0.3, 1.03, 0.52),
      rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw, 0, 0),
    };
  }

  #trayGrip = ({ position }: ItemPose): Grip => ({
    point: position.add(new Vector3(0, -0.012, 0)).add(facing(this.agent.actor.puppet, 0, 0, 1).scaleInPlace(0.05)),
    fingers: facing(this.agent.actor.puppet, -0.25, 0.05, 1),
    thumb: facing(this.agent.actor.puppet, 1, 0, 0.25),
    curl: 0.12,
  });

  #moveTray(pose: ItemPose): void {
    const before = this.#tray.pose;
    this.#tray.put(pose);
    const turn = yawOf(pose.rotation) - yawOf(before.rotation);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    for (const { prop } of this.#load) {
      const { position, rotation } = prop.pose;
      const dx = position.x - before.position.x;
      const dz = position.z - before.position.z;
      prop.put({
        position: new Vector3(pose.position.x + dx * cos + dz * sin, position.y + pose.position.y - before.position.y, pose.position.z - dx * sin + dz * cos),
        rotation: Quaternion.RotationYawPitchRoll(yawOf(rotation) + turn, 0, 0),
      });
    }
  }

  *#lift(): Script {
    const { actor } = this.agent;
    yield* this.agent.goTo(this.#world.plan.use('lada'));
    yield* reach(actor, 'left', 0.5, () => this.#trayGrip(this.#tray.pose));
    const from = this.#tray.pose;
    yield* during(0.9, (share, dt) => {
      const part = ease(share);
      const to = this.#carried();
      const pose: ItemPose = {
        position: Vector3.Lerp(from.position, to.position, part),
        rotation: Quaternion.RotationYawPitchRoll(yawOf(from.rotation) + short(yawOf(to.rotation) - yawOf(from.rotation)) * part, 0, 0),
      };
      pose.position.y += Math.sin(Math.PI * part) * 0.07;
      this.#moveTray(pose);
      holdItem(actor, pose, { left: this.#trayGrip }, dt);
    });
    this.agent.carry = (dt) => {
      const pose = this.#carried();
      this.#moveTray(pose);
      holdItem(actor, pose, { left: this.#trayGrip }, dt);
    };
  }

  /** Odnosi tacę na ladę. */
  *#return(): Script {
    const { actor } = this.agent;
    yield* this.agent.goTo(this.#world.plan.use('lada'));
    this.agent.carry = undefined;
    const from = this.#tray.pose;
    const { rotation: end } = this.#trayHome;
    yield* during(0.9, (share, dt) => {
      const part = ease(share);
      const pose: ItemPose = {
        position: Vector3.Lerp(from.position, this.#trayHome.position, part),
        rotation: Quaternion.RotationYawPitchRoll(yawOf(from.rotation) + short(yawOf(end) - yawOf(from.rotation)) * part, 0, 0),
      };
      pose.position.y += Math.sin(Math.PI * part) * 0.05;
      this.#moveTray(pose);
      holdItem(actor, pose, { left: this.#trayGrip }, dt);
    });
    yield* release(actor, 0.4);
  }

  *#putDown({ order, prop }: { order: Order; prop: Prop }): Script {
    const { actor } = this.agent;
    const { walker } = actor.puppet;
    const spot = this.#world.dishAt(order);
    // Ucho naczynia zostaje po prawej ręce gościa.
    const end = (): ItemPose => ({ position: spot, rotation: Quaternion.RotationYawPitchRoll(handleYaw(walker.yaw), 0, 0) });
    const index = this.#load.findIndex((item) => item.prop === prop);
    yield* reach(actor, 'right', 0.45, () => gripOf(order.dish)(prop.pose));
    this.#load.splice(index, 1);
    yield* transfer(actor, prop, 'right', end, gripOf(order.dish), { move: 0.85, arch: 0.09 });
    this.#world.dishes.set(order.id, prop);
    advance(order, 'served');
    this.#world.onChange();
  }

  /** Gość bez stołu odbiera zamówienie przy ladzie. */
  *#ontoCounter(): Script {
    yield* this.#lift();
    yield* this.agent.goTo(this.#bar);
    while (this.#load[0] !== undefined) {
      yield* this.#putDown(this.#load[0]);
    }
    yield* this.#return();
  }

  /** Miejsce za ladą naprzeciwko gościa. */
  get #bar(): Spot {
    const { plan } = this.#world;
    const [x] = plan.find('use', 'lada-gosc').at;
    const [, y, z] = plan.find('use', 'lada').at;
    return plan.place([x, y, z]);
  }

  /** Zanosi gościowi to, co zostawił przy ladzie albo przy innym stole. */
  *#relocate(orders: readonly Order[]): Script {
    const { book, dishes, seatOf, onChange, dishAt } = this.#world;
    const table = tableOf(orders[0]?.seat ?? '');
    yield* this.#lift();
    yield* this.agent.goTo(table === 'lada' ? this.#bar : this.#sides(table, orders.map(dishAt)));
    for (const order of orders) {
      const prop = dishes.get(order.id);
      const seat = seatOf();
      const slot = seat === undefined ? undefined : freeSlot(book(), seat);
      // Pix mógł wstać albo wrócić, zanim Host doszedł.
      if (prop === undefined || seat === undefined || seat === order.seat || slot === undefined || order.left <= 0) {
        continue;
      }
      const taken = new Set(this.#load.map((item) => item.slot));
      const field = [0, 1, 2].find((free) => !taken.has(free)) ?? 0;
      Object.assign(order, { seat, slot });
      advance(order, 'ready');
      onChange();
      yield* transfer(this.agent.actor, prop, 'right', () => this.#trayPlace(field, order.dish), gripOf(order.dish));
      dishes.delete(order.id);
      this.#load.push({ order, prop, slot: field });
    }
    for (const [goal, items] of this.#byTable()) {
      yield* this.agent.goTo(this.#sides(goal, items.map(({ order }) => dishAt(order))));
      for (const item of items) {
        yield* this.#putDown(item);
      }
    }
    yield* this.#return();
  }

  #byTable(): Map<string, { order: Order; prop: Prop }[]> {
    const tables = new Map<string, { order: Order; prop: Prop }[]>();
    for (const item of this.#load) {
      const table = tableOf(item.order.seat);
      tables.set(table, [...(tables.get(table) ?? []), item]);
    }
    return tables;
  }

  /** Dostępne boki stołu, z których da się sięgnąć wszystkich miejsc, od najwygodniejszego. */
  #sides(table: string, dishes: readonly Vector3[]): Spot[] {
    const { plan, grid } = this.#world;
    const { at, size = [1.2, 1.2] } = plan.find('table', table);
    const isRound = Math.abs(size[0] - size[1]) < 0.05;
    const { walker } = this.agent.actor.puppet;
    const spots: (Spot & { cost: number })[] = [];
    for (let k = 0; k < 24; k++) {
      const angle = (k / 24) * 2 * Math.PI;
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const edge = isRound ? size[0] / 2 : Math.min(size[0] / 2 / Math.max(1e-3, Math.abs(dx)), size[1] / 2 / Math.max(1e-3, Math.abs(dz)));
      const spot = plan.place([at[0] + dx * (edge + REACH_EDGE), 0, at[2] + dz * (edge + REACH_EDGE)], angle + Math.PI);
      const far = Math.max(...dishes.map(({ x, z }) => Math.hypot(x - spot.x, z - spot.z)));
      if (grid.clearance(spot.x, spot.z) < 0.5 || far > ARM + 0.25) {
        continue;
      }
      const centre = dishes.reduce((sum, { x, z }) => ({ x: sum.x + x / dishes.length, z: sum.z + z / dishes.length }), { x: 0, z: 0 });
      spots.push({ ...spot, yaw: Math.atan2(centre.x - spot.x, centre.z - spot.z), cost: far * 2.2 + Math.hypot(spot.x - walker.x, spot.z - walker.z) * 0.25 + this.#crowding(spot) });
    }
    spots.sort((a, b) => a.cost - b.cost);
    // Kolejne propozycje leżą po innej stronie stołu, żeby dało się obejść stojącego gościa.
    const chosen: Spot[] = [];
    for (const spot of spots) {
      if (chosen.every((other) => Math.hypot(other.x - spot.x, other.z - spot.z) > 0.9)) {
        chosen.push(spot);
      }
    }
    return chosen.slice(0, 4);
  }

  /** Obok siedzącego gościa jest ciasno, więc Host woli stanąć krok dalej. */
  #crowding({ x, z }: Vec2): number {
    const guest = this.#world.guest();
    return guest === undefined ? 0 : Math.max(0, 1.35 - Math.hypot(guest.x - x, guest.z - z)) * 6;
  }

  // --- sprzątanie ---
  *#clear(orders: readonly Order[]): Script {
    const { plan, book, dishes, isPresent, onChange, props } = this.#world;
    const { actor } = this.agent;
    const table = tableOf(orders[0]?.seat ?? '');
    const isCounter = table === 'lada';
    if (!isCounter) {
      yield* this.#lift();
      yield* this.agent.goTo(this.#sides(table, orders.map((order) => this.#world.dishAt(order))));
    } else {
      yield* this.agent.goTo(this.#bar);
    }
    for (const order of orders) {
      const prop = dishes.get(order.id);
      // Gość mógł wrócić do pełnego kubka, zanim Host doszedł do stołu.
      if (prop === undefined || (order.stage === 'served' && isPresent(order.seat))) {
        continue;
      }
      const taken = new Set(this.#load.map(({ slot }) => slot));
      const slot = [0, 1, 2].find((free) => !taken.has(free)) ?? 0;
      yield* transfer(actor, prop, 'right', () => this.#trayPlace(slot, order.dish), gripOf(order.dish));
      dishes.delete(order.id);
      remove(book(), order.id);
      this.#load.push({ order, prop, slot });
      onChange();
    }
    if (!isCounter) {
      yield* this.#wipe(table);
      yield* this.#return();
    }
    const washed = this.#load.splice(0);
    if (washed.length === 0) {
      return;
    }
    // Naczynia po jednym jadą do zlewu, a czysty kufel wraca na półkę.
    for (const { order, prop } of washed) {
      yield* this.agent.goTo(plan.use('lada'));
      const { puppet } = actor;
      const held = (): ItemPose => ({
        position: before(puppet, -0.3, 1.02, 0.5),
        rotation: Quaternion.RotationYawPitchRoll(handleYaw(puppet.walker.yaw), 0, 0),
      });
      yield* transfer(actor, prop, 'right', held, gripOf(order.dish), { keeps: true });
      this.agent.carry = (dt) => {
        prop.put(held());
        holdItem(actor, held(), { right: gripOf(order.dish) }, dt);
      };
      yield* this.agent.goTo(plan.use('zlew'));
      this.agent.carry = undefined;
      const sink = (): ItemPose => ({ position: before(puppet, 0, 0.9, 0.98), rotation: held().rotation });
      yield* transfer(actor, prop, 'right', sink, gripOf(order.dish));
      yield* during(0.4);
      props.drop(prop);
    }
    yield* this.agent.play('RemoveTowel');
    yield* this.agent.play('CleanMug', 4);
    yield* this.agent.play('ReturnTowel');
  }

  /** Przeciera wolny kawałek blatu. */
  *#wipe(table: string): Script {
    const { actor } = this.agent;
    const { plan } = this.#world;
    const { at } = plan.find('table', table);
    const middle = plan.place([at[0], TOP + 0.004, at[2]]);
    const { walker } = actor.puppet;
    const near = new Vector3(middle.x + (walker.x - middle.x) * 0.22, middle.y, middle.z + (walker.z - middle.z) * 0.22);
    const grip = (share: number): Grip => ({
      point: near.add(facing(actor.puppet, Math.sin(share * 12) * 0.16, 0, Math.cos(share * 12) * 0.06).scaleInPlace(0.17)).addInPlaceFromFloats(0, 0.03, 0),
      fingers: facing(actor.puppet, 0, -0.2, 1),
      thumb: facing(actor.puppet, 1, 0, 0),
      curl: 0.12,
    });
    this.#cloth.isShown = true;
    this.#cloth.at(before(actor.puppet, -0.3, 0.95, 0.35), walker.yaw);
    yield* reach(actor, 'right', 0.45, () => grip(0));
    yield* during(1.6, (share) => {
      const now = grip(share);
      actor.puppet.pose.right.point.copyFrom(now.point);
      this.#cloth.at(now.point.add(new Vector3(0, -0.026, 0)), walker.yaw);
    });
    this.#cloth.isShown = false;
    yield* release(actor, 0.4, ['right']);
  }

  // --- wolna chwila ---
  #idle(): [string, Script] {
    const guest = this.#world.guest();
    const options: [string, () => Script][] = [
      ['szklanki', () => this.#polish()],
      ['blat', () => this.#counterWipe()],
      ['oparcie', () => this.#lean()],
      ['zegar', () => this.#lookAtClock()],
      ['skrzynka', () => this.#crate()],
      ['butelki', () => this.#bottle()],
      ['kran', () => this.#one('lada', 'CheckTap')],
      ['rozejrzenie', () => this.#one('odpoczynek', 'Idle_LookAround')],
    ];
    if (guest?.isSeated === true) {
      options.push(['rozmowa', () => this.#visit(guest)]);
    }
    const rest = options.filter(([name]) => name !== this.#last);
    const [name, make] = rest[Math.floor(this.#random() * rest.length)] ?? ['oparcie', () => this.#lean()];
    this.#last = name;
    return [name, make()];
  }

  *#one(spot: string, clip: string): Script {
    yield* this.agent.goTo(this.#world.plan.use(spot), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.play(clip);
    yield* during(1 + this.#random() * 2);
  }

  *#polish(): Script {
    yield* this.agent.goTo(this.#world.plan.use('lada'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.play('RemoveTowel');
    yield* this.agent.play('CleanMug', 6 + this.#random() * 6, undefined, this.#isWanted);
    yield* this.agent.play('ReturnTowel');
  }

  *#counterWipe(): Script {
    yield* this.agent.goTo(this.#world.plan.use('lada'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.play('RemoveTowel');
    yield* this.agent.play('CleanCounter', 5 + this.#random() * 4, undefined, this.#isWanted);
    yield* this.agent.play('ReturnTowel');
  }

  *#lean(): Script {
    yield* this.agent.goTo(this.#world.plan.use('odpoczynek'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.play('LeanOnCounter', 6 + this.#random() * 8, undefined, this.#isWanted);
  }

  *#lookAtClock(): Script {
    const { plan } = this.#world;
    const { walker, pose } = this.agent.actor.puppet;
    yield* this.agent.goTo(plan.use('odpoczynek'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    const clock = plan.use('zegar');
    yield* this.agent.face(Math.atan2(clock.x - walker.x, clock.z - walker.z));
    yield* during(0.5, (share) => {
      pose.headPitch = -0.3 * ease(share);
    });
    yield* during(1.4);
    yield* during(0.4, (share) => {
      pose.headPitch = -0.3 * (1 - ease(share));
    });
    pose.headPitch = 0;
  }

  /** Przenosi skrzynkę z zaplecza za ladę i odnosi ją po rozłożeniu butelek. */
  *#crate(): Script {
    const { plan, props } = this.#world;
    const { actor } = this.agent;
    const { puppet } = actor;
    const held = (): ItemPose => ({ position: before(puppet, 0, 0.78, 0.66), rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw, 0, 0) });
    const sides = (side: 1 | -1) => ({ position, rotation }: ItemPose): Grip => ({
      point: position.add(new Vector3(0.255 * side, 0.12, -0.02).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, -0.25 * side, -0.1, 1),
      thumb: facing(puppet, -0.2 * side, 1, 0),
      curl: 0.35,
    });
    const grips = { left: sides(1), right: sides(-1) };
    const take = function* (box: Prop): Script {
      yield* reach(actor, 'right', 0.6, () => grips.right(box.pose), { other: () => grips.left(box.pose) });
      yield* reach(actor, 'left', 0.3, () => grips.left(box.pose));
      const from = box.pose;
      yield* during(0.9, (share, dt) => {
        const to = held();
        box.put({ position: Vector3.Lerp(from.position, to.position, ease(share)), rotation: to.rotation });
        holdItem(actor, box.pose, grips, dt);
      });
    };
    const carryTo = function* (this: Host, box: Prop, spot: Spot, rest: () => Vector3): Script {
      this.agent.carry = (dt) => {
        box.put(held());
        holdItem(actor, held(), grips, dt);
      };
      // Z pełnymi rękami Host kończy drogę, nawet gdy ktoś go woła.
      yield* this.agent.goTo(spot);
      this.agent.carry = undefined;
      const from = box.pose;
      yield* during(0.8, (share, dt) => {
        box.put({ position: Vector3.Lerp(from.position, rest(), ease(share)), rotation: from.rotation });
        holdItem(actor, box.pose, grips, dt);
      });
      yield* release(actor, 0.5);
    }.bind(this);
    if (this.#box === undefined) {
      yield* this.agent.goTo(plan.use('skrzynie'), this.#isWanted);
      if (this.#isWanted()) {
        return;
      }
      const box = props.make('skrzynka');
      this.#box = box;
      box.put({ position: before(puppet, 0, 0.62, 1.0), rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw, 0, 0) });
      yield* take(box);
      yield* carryTo(box, plan.use('polka'), () => before(puppet, 0, TOP, 0.98));
      yield* during(1.2);
    }
    // Zawołany zostawia skrzynkę na blacie i wróci po nią w wolnej chwili.
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.goTo(plan.use('polka'), this.#isWanted);
    const box = this.#box;
    if (this.#isWanted()) {
      return;
    }
    yield* take(box);
    yield* carryTo(box, plan.use('skrzynie'), () => before(puppet, 0, 0.62, 1.0));
    props.drop(box);
    this.#box = undefined;
  }

  *#bottle(): Script {
    const { plan, props } = this.#world;
    const { actor } = this.agent;
    yield* this.agent.goTo(plan.use('polka'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    const bottle = props.make('butelka');
    const flat = Quaternion.Identity();
    const grip = ({ position }: ItemPose): Grip => ({
      point: position.add(new Vector3(0, 0.1, 0)).add(facing(actor.puppet, -0.4, 0, -1).scaleInPlace(0.03)),
      fingers: facing(actor.puppet, 0.75, 0, 0.7),
      thumb: new Vector3(0, 1, 0),
      curl: 0.85,
    });
    bottle.put({ position: before(actor.puppet, -0.24, TOP, 0.84), rotation: flat });
    yield* transfer(actor, bottle, 'right', () => ({ position: before(actor.puppet, -0.12, 1.2, 0.62), rotation: flat }), grip, { keeps: true });
    yield* during(1.6, (share) => {
      const at = before(actor.puppet, -0.12, 1.2, 0.62);
      bottle.put({ position: at, rotation: Quaternion.RotationYawPitchRoll(Math.sin(share * 6) * 0.5, 0, 0) });
      actor.puppet.pose.right.point.copyFrom(grip(bottle.pose).point);
    });
    yield* transfer(actor, bottle, 'right', () => ({ position: before(actor.puppet, -0.24, TOP, 0.84), rotation: flat }), grip);
    yield* during(0.5);
    props.drop(bottle);
  }

  /** Podchodzi do siedzącego gościa i zamienia kilka gestów. */
  *#visit(guest: Vec2): Script {
    const { walker } = this.agent.actor.puppet;
    const { grid } = this.#world;
    const spots: Spot[] = [];
    for (let k = 0; k < 12; k++) {
      const angle = (k / 12) * 2 * Math.PI;
      const x = guest.x + Math.sin(angle) * 1.75;
      const z = guest.z + Math.cos(angle) * 1.75;
      if (grid.clearance(x, z) > 0.86) {
        spots.push({ x, z, y: 0, yaw: angle + Math.PI });
      }
    }
    spots.sort((a, b) => Math.hypot(a.x - walker.x, a.z - walker.z) - Math.hypot(b.x - walker.x, b.z - walker.z));
    if (spots.length === 0) {
      return;
    }
    yield* this.agent.goTo(spots.slice(0, 3), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
    yield* this.agent.play('Talk', 4.5, undefined, this.#isWanted);
    yield* this.agent.play(this.#random() < 0.5 ? 'Laugh' : 'Listen', 3.4);
    yield* this.agent.goTo(this.#world.plan.use('odpoczynek'), this.#isWanted);
    if (this.#isWanted()) {
      return;
    }
  }
}

const yawOf = ({ x, y, z, w }: Quaternion): number => Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y));
const short = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
