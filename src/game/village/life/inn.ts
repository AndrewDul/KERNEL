import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { say } from '../../../ui/villagePanel.js';
import { during, ease, stepTo, type Script } from '../../animation/script.js';
import { before, facing, reach, release, type Grip, type ItemPose } from '../../home/gestures.js';
import type { Obstacle } from '../../movement.js';
import type { StoryCharacter } from '../../npc/characters/storyCharacter.js';
import type { Interior } from '../interiors.js';
import { Agent, handleYaw } from './agent.js';
import { gripOf, Host, makeDish, showDish } from './host.js';
import { bite, cancel, DISHES, follow, MENU, place, seatOrders, tableOf, type Dish, type Order } from './orders.js';
import type { Prop } from './props.js';
import { Chair, sitDown, standUp } from './sitting.js';
import { distance } from './stage.js';
import { Steam } from './steam.js';
import { Television } from './television.js';
import { look, type LifeWorld } from './world.js';

const GUEST = 'pix';
/** Miejsca przy ladzie w osiach domu: przednia krawędź blatu, Pix tuż przy niej i naczynie między nim a Hostem. */
const BAR = { edge: -8.36, pix: -7.98, dish: -8.56 } as const;
/** Pix pije przy ladzie z tej odległości. */
const COUNTER = 1.9;
/** Powiększenie widelca w dłoni. Prawdziwy rozmiar ginie w palcach Pixa. */
const FORK = 1.5;

/** Gospoda „Pod Hubem”: miejsca, zamówienia, jedzenie, telewizor, radio, zegar i kominek. */
export class Inn {
  readonly interior: Interior;
  readonly chairs: readonly Chair[];
  readonly dishes = new Map<number, Prop>();
  readonly #world: LifeWorld;
  readonly #tv: Television;
  readonly #steam: Steam;
  #host: Host | undefined;
  /** Krzesło, na którym siedzi Pix. */
  seat: Chair | undefined;
  #isPanelOpen = false;
  /** Zamówienie z tego miejsca jeszcze powstaje. */
  #isWaiting = false;
  #time = 0;
  #reading = '';

  constructor(world: LifeWorld) {
    this.#world = world;
    this.interior = world.interiors.of('budynek-G');
    this.chairs = this.interior.plan.all('seat').map((anchor) => new Chair(this.interior, anchor));
    this.#tv = new Television(world.scene, this.interior);
    this.#tv.isOn = world.life.isTvOn;
    this.#steam = new Steam(world.scene, Vector3.Zero());
    this.interior.onLoad = (isLoaded) => {
      if (isLoaded) {
        for (const chair of this.chairs) {
          chair.set(chair.shift);
        }
      }
    };
    for (const order of world.life.orders.all) {
      if (order.stage === 'served' || order.stage === 'empty') {
        this.#serveNow(order);
      }
    }
    this.#addInteractions();
  }

  get host(): Host | undefined {
    return this.#host;
  }

  /** Host przejmuje postać karczmarza, gdy jej modele są już gotowe. */
  employ(character: StoryCharacter, others: () => readonly Obstacle[]): Agent {
    const { grid, pathfinder, stage, life, save } = this.#world;
    const { plan } = this.interior;
    const agent = new Agent(character, { grid, pathfinder, others }, plan.use('lada'), { speed: 1.5, radius: 0.5, depth: 0.2 });
    this.#host = new Host(agent, {
      plan,
      grid,
      props: stage.props,
      steam: this.#steam,
      book: () => life.orders,
      dishAt: (order) => this.dishAt(order),
      isPresent: (seat) => this.isPresent(seat),
      seatOf: () => this.seat?.id,
      dishes: this.dishes,
      onChange: () => {
        save();
        this.#refresh();
      },
      open: (part, share) => {
        this.interior.move(part, (mesh) => {
          mesh.rotation.y = (part === 'lodowka' ? 1.75 : 1.9) * -share;
        });
      },
      guest: () => {
        const { walker } = stage.puppet;
        const [minX, minZ, maxX, maxZ] = this.#area;
        return walker.x > minX && walker.x < maxX && walker.z > minZ && walker.z < maxZ
          ? { x: walker.x, z: walker.z, isSeated: this.seat !== undefined }
          : undefined;
      },
    });
    return agent;
  }

  get #area(): [number, number, number, number] {
    const { solids } = this.interior.plan;
    return [
      Math.min(...solids.map(({ x }) => x)), Math.min(...solids.map(({ z }) => z)),
      Math.max(...solids.map(({ x }) => x)), Math.max(...solids.map(({ z }) => z)),
    ];
  }

  /** Gość jest przy swoim miejscu: siedzi na nim albo stoi przy ladzie. */
  isPresent(seat: string): boolean {
    if (seat === 'lada') {
      return distance(this.#world.stage.puppet.walker, this.interior.plan.use('lada-gosc')) < COUNTER;
    }
    return this.seat?.id === seat;
  }

  dishAt({ seat, slot }: Pick<Order, 'seat' | 'slot'>): Vector3 {
    const chair = this.chairs.find(({ id }) => id === seat);
    if (chair !== undefined) {
      return chair.dish(slot, seat.startsWith('szachy') ? 0.967 : 0.941);
    }
    const [x] = this.interior.plan.find('use', 'lada-gosc').at;
    const spot = this.interior.plan.place([x + ([0, 0.27, -0.27][slot] ?? 0), 0.941, BAR.dish]);
    return new Vector3(spot.x, spot.y, spot.z);
  }

  /** Stawia naczynie od razu, po wczytaniu zapisu. */
  #serveNow(order: Order): void {
    const prop = makeDish(this.#world.stage.props, order.dish);
    const chair = this.chairs.find(({ id }) => id === order.seat);
    prop.at(this.dishAt(order), handleYaw(chair?.yaw ?? this.interior.plan.origin.yaw + Math.PI));
    showDish(prop, order, MENU[order.dish].bites);
    this.dishes.set(order.id, prop);
  }

  #addInteractions(): void {
    const { interactions, stage, life, ui, save } = this.#world;
    const { plan } = this.interior;
    const free = (): boolean => !stage.isBusy && this.interior.isShown;
    for (const chair of this.chairs) {
      const spot = chair.point(1.32);
      const at = chair.point(0, 0, 0.6);
      const table = tableOf(chair.id);
      interactions.add({
        id: `krzesło ${chair.id}`,
        kind: 'other',
        subject: { id: `stół ${table}`, name: table === 'szachy' ? 'object.chess' : 'object.table' },
        x: at.x,
        y: at.y,
        z: at.z,
        pickRadius: 0.55,
        reach: 1.9,
        approach: { x: spot.x, z: spot.z, yaw: chair.yaw },
        label: () => (free() && table !== 'szachy' && this.#isNearest(chair) ? 'prompt.sit' : undefined),
        perform: () => {
          void this.sit(chair);
        },
      });
    }
    const add = (id: string, use: string, subject: 'object.counter' | 'object.tv' | 'object.radio' | 'object.wallClock' | 'object.fireplace', label: () => Parameters<typeof say>[0] | undefined, perform: () => void): void => {
      const spot = plan.use(use);
      interactions.add({
        id,
        kind: 'other',
        subject: { id: subject, name: subject },
        x: spot.x + Math.sin(spot.yaw) * 0.9,
        y: spot.y + 1,
        z: spot.z + Math.cos(spot.yaw) * 0.9,
        pickRadius: 0.8,
        reach: 1.7,
        approach: spot,
        label: () => (free() ? label() : undefined),
        perform,
      });
    };
    add('lada zamów', 'lada-gosc', 'object.counter', () => 'prompt.orderFood', () => {
      this.#open('lada');
    });
    add('telewizor oglądaj', 'telewizor', 'object.tv', () => (life.isTvOn ? 'prompt.watch' : undefined), () => {
      this.watch(() => undefined);
    });
    add('telewizor przełącz', 'telewizor', 'object.tv', () => (life.isTvOn ? 'prompt.turnOff' : 'prompt.turnOn'), () => {
      life.isTvOn = !life.isTvOn;
      this.#tv.isOn = life.isTvOn;
      save();
    });
    add('radio przełącz', 'radio', 'object.radio', () => (life.isRadioOn ? 'prompt.turnOff' : 'prompt.turnOn'), () => {
      void this.#switchRadio();
    });
    add('zegar sprawdź', 'zegar', 'object.wallClock', () => 'prompt.checkTime', () => {
      const { hour } = this.#world.clock;
      ui.toast('toast.time', 'info', { time: `${String(Math.floor(hour))}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}` });
    });
    add('kominek ogrzej', 'kominek', 'object.fireplace', () => 'prompt.warm', () => {
      void this.#warm();
    });
  }

  /** Kafelek pokazuje jedno krzesło: najbliższe wolne przy tym stole. */
  #isNearest(chair: Chair): boolean {
    const { walker } = this.#world.stage.puppet;
    const table = tableOf(chair.id);
    const gap = (other: Chair): number => distance(walker, other.point(1.32));
    return this.chairs.every((other) => tableOf(other.id) !== table || other === chair || gap(other) > gap(chair) || (gap(other) === gap(chair) && other.id > chair.id));
  }

  async sit(chair: Chair): Promise<void> {
    const { stage, life } = this.#world;
    if (!stage.begin('siedzi')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    look(this.#world, [chair.point(0.6), chair.point(-0.8, 0, 1.9)], undefined, undefined, 4.6);
    await stage.play(sitDown(stage.actor, chair));
    this.seat = chair;
    follow(life.orders, GUEST, chair.id);
    this.#world.save();
    this.#open(chair.id);
  }

  async stand(): Promise<void> {
    const { stage, ui, save } = this.#world;
    const { seat } = this;
    ui.hidePanel();
    this.#isPanelOpen = false;
    if (seat !== undefined) {
      await stage.play(standUp(stage.actor, seat));
      this.seat = undefined;
    }
    stage.end();
    save();
  }

  /** Karta gospody: menu, złożone zamówienia i to, co stoi przed Pixem. */
  #open(seat: string): void {
    this.#isPanelOpen = true;
    this.#reading = seat;
    if (seat === 'lada') {
      const { stage } = this.#world;
      stage.begin('lada');
      // Podchodzi do samego blatu, żeby sięgać naczyń.
      const [x] = this.interior.plan.find('use', 'lada-gosc').at;
      const spot = this.interior.plan.place([x, 0, BAR.pix], Math.PI);
      void stage.play(stepTo(stage.puppet, spot, spot.yaw, 0.9)).then(() => {
        this.#refresh();
        this.#frame();
      });
    }
    this.#refresh();
    this.#frame();
  }

  #frame(): void {
    const { stage, ui } = this.#world;
    const { walker } = stage.puppet;
    const spot = this.seat;
    const { plan } = this.interior;
    // Gdy Host pracuje, kadr obejmuje też ladę, żeby było widać, że zamówienie powstaje.
    const work = spot !== undefined && this.#isWaiting
      ? [plan.use('lada'), plan.use('ekspres')].flatMap(({ x, y, z }) => [new Vector3(x, y, z), new Vector3(x, y + 2.2, z)])
      : [];
    const points = spot === undefined
      ? [new Vector3(walker.x, walker.y, walker.z), new Vector3(walker.x, walker.y + 2, walker.z), ...[this.interior.plan.use('lada')].map(({ x, y, z }) => new Vector3(x, y + 2.2, z))]
      : [spot.point(0.6), spot.point(-1.3, 0, 0.9), spot.point(0.2, 0, 2.1), spot.point(-0.4, 1, 0.9), spot.point(-0.4, -1, 0.9), ...work];
    look(this.#world, points, undefined, ui.panelArea(), 4.2);
  }

  #refresh(): void {
    if (!this.#isPanelOpen) {
      return;
    }
    const { life, state, ui } = this.#world;
    const seat = this.#reading;
    const mine = seatOrders(life.orders, seat);
    const isWaiting = mine.some(({ stage }) => stage !== 'served' && stage !== 'empty');
    if (isWaiting !== this.#isWaiting) {
      this.#isWaiting = isWaiting;
      this.#frame();
    }
    const isBusy = this.#world.stage.director.isActive;
    ui.showPanel(
      {
        title: say('inn.title'),
        status: say('inn.bits', { n: state.bits }),
        cards: [
          ...mine.map((order) => ({
            id: `zamówienie ${String(order.id)}`,
            icon: `village/${order.dish}.webp`,
            title: say(`dish.${order.dish}`),
            note: say(`order.${order.stage}`),
            isOn: order.stage === 'served',
            value: order.stage === 'served' ? say(order.dish === 'food' ? 'order.eat' : 'order.drink', { n: order.left }) : order.stage === 'waiting' ? say('order.cancel') : '',
          })),
          ...DISHES.map((dish) => ({
            id: dish,
            icon: `village/${dish}.webp`,
            title: say(`dish.${dish}`),
            note: say(`dish.${dish}.d`),
            value: `${String(MENU[dish].price)} Bits`,
            ...(state.bits < MENU[dish].price ? { off: say('shop.noBits') } : mine.length >= 3 ? { off: say('inn.full') } : {}),
          })),
        ],
        note: say(isWaiting ? 'inn.wait' : 'inn.hint'),
        buttons: [
          ...mine.filter(({ stage, left }) => stage === 'served' && left > 0).map(({ id, dish, left }) => ({
            id: `zamówienie ${String(id)}`, label: say(dish === 'food' ? 'inn.eat' : 'inn.drink', { n: left }), tone: 'main' as const, off: isBusy ? say('inn.moment') : undefined,
          })),
          ...(seat !== 'lada' && life.isTvOn ? [{ id: 'tv', label: say('prompt.watch') }] : []),
          { id: 'close', label: say(seat === 'lada' ? 'hud.close' : 'inn.stand'), tone: 'main' as const, off: isBusy ? say('inn.moment') : undefined },
        ],
      },
      {
        pick: (id) => {
          this.#pick(id, seat);
        },
        press: (id) => {
          if (this.#world.stage.director.isActive) {
            return;
          }
          if (id.startsWith('zamówienie ')) {
            this.#pick(id, seat);
          } else if (id === 'tv') {
            ui.hidePanel();
            this.#isPanelOpen = false;
            this.watch(() => {
              this.#open(seat);
            });
          } else if (seat === 'lada') {
            ui.hidePanel();
            this.#isPanelOpen = false;
            this.#world.stage.end();
          } else {
            void this.stand();
          }
        },
      },
    );
  }

  #pick(id: string, seat: string): void {
    const { life, state, ui, save, stage } = this.#world;
    if (id.startsWith('zamówienie ')) {
      const order = life.orders.all.find((other) => other.id === Number(id.slice(11)));
      if (order?.stage === 'served' && !stage.director.isActive) {
        void this.consume(order);
      } else if (order?.stage === 'waiting' && cancel(life.orders, state, order.id)) {
        ui.toast('toast.orderCancelled');
      }
    } else {
      const result = place(life.orders, state, GUEST, seat, id as Dish);
      if (result === 'bits' || result === 'full') {
        ui.toast(result === 'bits' ? 'shop.noBits' : 'inn.full');
      }
    }
    save();
    ui.refresh();
    this.#refresh();
  }

  /** Jeden łyk albo kęs, z prawdziwym ruchem dłoni. */
  async consume(order: Order): Promise<void> {
    const { stage, save } = this.#world;
    const prop = this.dishes.get(order.id);
    if (prop === undefined) {
      return;
    }
    const done = stage.play(order.dish === 'food' ? this.#eat(prop, order) : this.#drink(prop, order));
    this.#refresh();
    await done;
    save();
    this.#refresh();
  }

  /** Punkt tuż przed ekranem twarzy Pixa. */
  #mouth(): Vector3 {
    const { stage } = this.#world;
    return stage.at('FaceScreen').add(facing(stage.puppet, 0, 0, 1).scaleInPlace(0.12)).addInPlaceFromFloats(0, -0.13, 0);
  }

  *#drink(prop: Prop, order: Order): Script {
    const { actor } = this.#world.stage;
    const { puppet } = actor;
    const grip = gripOf(order.dish);
    const home = prop.pose;
    const yaw = handleYaw(puppet.walker.yaw);
    const height = order.dish === 'beer' ? 0.15 : 0.078;
    /** Naczynie przy ustach, przechylone w stronę twarzy. */
    const lifted = (tip: number): ItemPose => {
      const across = facing(puppet, 1, 0, 0);
      const rotation = Quaternion.RotationAxis(across, -tip).multiply(Quaternion.RotationYawPitchRoll(yaw, 0, 0));
      const rim = facing(puppet, 0, 0, -1).scaleInPlace(order.dish === 'beer' ? 0.055 : 0.05).addInPlaceFromFloats(0, height, 0).applyRotationQuaternionInPlace(Quaternion.RotationAxis(across, -tip));
      return { position: this.#mouth().subtract(rim), rotation };
    };
    yield* reach(actor, 'right', 0.5, () => grip(prop.pose));
    yield* this.#carry(prop, 0.85, home, () => lifted(0.1), grip, 0.03);
    yield* during(0.55, (share) => {
      prop.put(lifted(0.1 + 0.5 * ease(share)));
      this.#follow(prop, grip);
    });
    bite(order);
    showDish(prop, order, MENU[order.dish].bites);
    yield* during(0.35);
    yield* during(0.4, (share) => {
      prop.put(lifted(0.6 - 0.5 * ease(share)));
      this.#follow(prop, grip);
    });
    yield* this.#carry(prop, 0.85, prop.pose, () => home, grip, 0.03);
    yield* release(actor, 0.4);
  }

  *#eat(plate: Prop, order: Order): Script {
    const { actor, props, pix } = this.#world.stage;
    const { puppet } = actor;
    const { pose } = puppet;
    const fork = props.make('widelec');
    fork.node.scaling.setAll(FORK);
    const own = plate.part('widelec');
    own?.setEnabled(false);
    /** Widelec zębami w podanym kierunku, w układzie Pixa. */
    const aimed = (x: number, z: number, pitch: number): Quaternion => {
      const way = facing(puppet, x, 0, z);
      return Quaternion.RotationYawPitchRoll(Math.atan2(-way.x, -way.z), 0, 0).multiply(Quaternion.RotationYawPitchRoll(0, pitch, 0));
    };
    const rest = plate.node.position.add(facing(puppet, -1, 0, 0).scaleInPlace(0.18));
    const grip = ({ position, rotation }: ItemPose): Grip => ({
      point: position.add(new Vector3(0, 0, 0.055 * FORK).applyRotationQuaternionInPlace(rotation)),
      fingers: facing(puppet, 0.55, -0.05, 0.8),
      thumb: new Vector3(0, 1, 0),
      curl: 0.9,
    });
    // Pix siedzi prosto i tylko lekko się pochyla, więc widać talerz, widelec i jego ekran.
    const upright = { tilt: 0.05, push: 0, crouch: 0, lean: 0.12, twist: 0.12 };
    fork.put({ position: rest, rotation: aimed(0, 1, 0) });
    yield* reach(actor, 'right', 0.4, () => grip(fork.pose), { stance: upright, isHeadFree: true });
    const piece = plate.part(`pierog_${String(order.left - 1)}`);
    piece?.computeWorldMatrix(true);
    const target = piece?.getBoundingInfo().boundingBox.centerWorld.clone() ?? plate.node.position;
    const over = target.add(facing(puppet, 0, 0, -1).scaleInPlace(0.055 * FORK)).addInPlaceFromFloats(0, 0.04, 0);
    yield* this.#carry(fork, 0.5, fork.pose, () => ({ position: over, rotation: aimed(0, 1, 0.5) }), grip, 0.05, (share) => {
      pose.headPitch = 0.16 * share;
      pose.headYaw = -0.1 * share;
    });
    const taken = props.make(`pierog_${String(order.left - 1)}`);
    const offset = taken.meshes[0]?.getBoundingInfo().boundingBox.center.clone() ?? Vector3.Zero();
    piece?.setEnabled(false);
    let size = 1;
    const stick = (): void => {
      const { position, rotation } = fork.pose;
      const tip = position.add(new Vector3(0, 0.005, -0.07 * FORK).applyRotationQuaternionInPlace(rotation));
      taken.node.scaling.setAll(size);
      taken.put({ position: tip.subtract(offset.scale(size)), rotation: Quaternion.Identity() });
    };
    const mouth = (near: number): ItemPose => ({
      position: this.#world.stage.at('FaceScreen').add(facing(puppet, 0, 0, 1).scaleInPlace(0.17 - near * 0.07)).add(facing(puppet, -1, 0, 0).scaleInPlace(0.17 - near * 0.05)).addInPlaceFromFloats(0, -0.15, 0),
      rotation: aimed(0.85, -0.25, -0.25),
    });
    yield* this.#carry(fork, 0.75, fork.pose, () => mouth(0), grip, 0.05, (share) => {
      pose.headPitch = 0.16 - 0.1 * share;
      stick();
    });
    const { parts } = pix;
    // Kęs znika przy samym ekranie, a oczy mrużą się z zadowolenia.
    yield* this.#carry(fork, 0.35, fork.pose, () => mouth(1), grip, 0, (share) => {
      size = 1 - share;
      stick();
      if (parts !== undefined) {
        parts.eyes = 1 - 0.55 * share;
      }
    });
    props.drop(taken);
    bite(order);
    yield* during(0.7, (share) => {
      pose.headPitch = 0.06 + 0.05 * Math.sin(share * 20);
      this.#follow(fork, grip);
    });
    if (parts !== undefined) {
      parts.eyes = 1;
    }
    yield* this.#carry(fork, 0.7, fork.pose, () => ({ position: rest, rotation: aimed(0, 1, 0) }), grip, 0.04, (share) => {
      pose.headYaw = -0.1 * (1 - share);
    });
    yield* release(actor, 0.35);
    props.drop(fork);
    own?.setEnabled(true);
    showDish(plate, order, MENU.food.bites);
  }

  *#carry(prop: Prop, seconds: number, from: ItemPose, to: () => ItemPose, grip: (item: ItemPose) => Grip, arch: number, onMove?: (share: number) => void): Script {
    yield* during(seconds, (share) => {
      const part = ease(share);
      const goal = to();
      const position = Vector3.Lerp(from.position, goal.position, part);
      position.y += Math.sin(Math.PI * part) * arch;
      prop.put({ position, rotation: Quaternion.Slerp(from.rotation, goal.rotation, part) });
      this.#follow(prop, grip);
      onMove?.(part);
    });
  }

  /** Dłoń zostaje na naczyniu. Tułów siedzącego już się nie przesuwa. */
  #follow(prop: Prop, grip: (item: ItemPose) => Grip): void {
    const { right } = this.#world.stage.puppet.pose;
    const now = grip(prop.pose);
    right.point.copyFrom(now.point);
    right.fingers.copyFrom(now.fingers);
    right.thumb.copyFrom(now.thumb);
    right.curl = now.curl;
    right.weight = 1;
  }

  /** Zbliżenie na telewizor. Potem wraca poprzednia czynność. */
  watch(onEnd: () => void): void {
    const { stage, ui } = this.#world;
    const isSeated = this.seat !== undefined;
    if (!isSeated) {
      stage.begin('telewizor');
    }
    ui.openPad({
      press: () => {
        ui.closePad();
        if (!isSeated) {
          stage.end();
        }
        onEnd();
      },
    });
    ui.pad.show({ title: say('object.tv'), hint: say('tv.hint'), buttons: [{ id: 'exit', label: say('inn.back'), tone: 'main' }] });
    this.#tv.mesh.computeWorldMatrix(true);
    const corners = [[-0.62, -0.62], [0.62, 0.62], [-0.62, 0.62], [0.62, -0.62]].map(([x = 0, y = 0]) => {
      const at = this.interior.plan.place([3.2, 0.95 + y, -4.4 + x]);
      return new Vector3(at.x, at.y, at.z);
    });
    look(this.#world, corners, { yaw: this.interior.plan.origin.yaw - Math.PI / 2 + 0.16, pitch: 0.2 }, ui.pad.area, 1.6);
  }

  async #switchRadio(): Promise<void> {
    const { stage, life, save, ui } = this.#world;
    if (!stage.begin('radio')) {
      return;
    }
    const { actor } = stage;
    const knob = this.interior.plan.place([-3.9 + 0.225, 0.8 + 0.11, -11.64 + 0.18]);
    const at = new Vector3(knob.x, knob.y, knob.z);
    const turn = (angle: number): void => {
      this.interior.move('pokretlo', (mesh) => {
        mesh.rotation.z = angle;
      });
    };
    const from = life.isRadioOn ? -1.6 : 0;
    await stage.play(
      (function* (): Script {
        yield* reach(actor, 'right', 0.55, () => ({ point: at, fingers: facing(actor.puppet, 0, 0, 1), thumb: facing(actor.puppet, 0.4, 1, 0), curl: 0.6 }));
        yield* during(0.4, (share) => {
          turn(from + (life.isRadioOn ? 1.6 : -1.6) * ease(share));
        });
        yield* release(actor, 0.4);
      })(),
    );
    life.isRadioOn = !life.isRadioOn;
    ui.toast(life.isRadioOn ? 'toast.radioOn' : 'toast.radioOff');
    stage.end();
    save();
  }

  async #warm(): Promise<void> {
    const { stage } = this.#world;
    if (!stage.begin('kominek')) {
      return;
    }
    const { actor } = stage;
    await stage.play(
      (function* (): Script {
        const palm = (side: 1 | -1): Grip => ({
          point: before(actor.puppet, 0.17 * side, 0.95, 0.52),
          fingers: facing(actor.puppet, 0, 0.75, 0.6),
          thumb: facing(actor.puppet, -side, 0.1, 0),
          curl: 0.1,
        });
        yield* reach(actor, 'right', 0.6, () => palm(-1), { other: () => palm(1) });
        yield* reach(actor, 'left', 0.25, () => palm(1));
        yield* during(3, (share) => {
          const rub = Math.sin(share * 22) * 0.02 * Math.min(1, share * 5);
          actor.puppet.pose.left.point.copyFrom(palm(1).point).addInPlaceFromFloats(0, rub, 0);
          actor.puppet.pose.right.point.copyFrom(palm(-1).point).addInPlaceFromFloats(0, -rub, 0);
        });
        yield* release(actor, 0.5);
      })(),
    );
    stage.end();
  }

  /** Miejsce Pixa w zapisie: stojący za krzesłem, a nie w meblu. */
  get savedSpot(): { x: number; z: number; yaw: number } | undefined {
    const { seat } = this;
    if (seat === undefined) {
      return undefined;
    }
    const { x, z } = seat.point(1.32);
    return { x, z, yaw: seat.yaw };
  }

  update(dt: number): void {
    const { life, clock, climate, stage } = this.#world;
    this.#time += dt;
    for (const order of life.orders.all) {
      order.age += dt;
    }
    this.#host?.update(dt, stage.puppet.walker);
    const { isShown } = this.interior;
    this.#steam.update(dt, isShown);
    this.#tv.update(dt, isShown, clock.hour, climate.sky);
    if (!isShown) {
      return;
    }
    const { hour } = clock;
    this.interior.move('wskazowka_h', (mesh) => {
      mesh.rotation.z = (-(hour % 12) / 12) * 2 * Math.PI;
    });
    this.interior.move('wskazowka_m', (mesh) => {
      mesh.rotation.z = -(hour % 1) * 2 * Math.PI;
    });
    const time = this.#time;
    this.interior.move('ogien', (mesh) => {
      mesh.scaling.set(1 + 0.05 * Math.sin(time * 7.3), 1 + 0.13 * Math.sin(time * 9.1) + 0.08 * Math.sin(time * 15.7 + 1), 1);
      mesh.rotation.z = 0.04 * Math.sin(time * 5.3);
    });
  }

  dispose(): void {
    this.#tv.dispose();
  }
}
