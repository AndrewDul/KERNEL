import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { t } from '../../../i18n/index.js';
import { say, type PanelCard, type PanelView } from '../../../ui/villagePanel.js';
import { during, ease, stepTo, type Script } from '../../animation/script.js';
import { before, facing, reach, release, type Grip, type ItemPose } from '../../home/gestures.js';
import { ITEM_DEFS, VILLAGE_ITEMS, type ItemId } from '../../items/defs.js';
import { itemIcon, priceOf, protection } from '../../items/bag.js';
import { itemsIn, type Wear } from '../../items/store.js';
import type { Obstacle } from '../../movement.js';
import type { StoryCharacter } from '../../npc/characters/storyCharacter.js';
import type { Interior } from '../interiors.js';
import { Agent, transfer } from './agent.js';
import type { Prop } from './props.js';
import { addToCart, buyBack, cartTotal, checkout, collect, dropFromCart, offers, orderItem, orderPrice, ORDERABLE, periodAt, sellTo, type Cart, type TradeRefusal } from './shopState.js';
import { look, type LifeWorld } from './world.js';

type Tab = 'buy' | 'sell' | 'back' | 'orders';
const TABS: readonly { id: Tab; key: 'shop.tabBuy' | 'shop.tabSell' | 'shop.tabBack' | 'shop.tabOrders' }[] = [
  { id: 'buy', key: 'shop.tabBuy' }, { id: 'sell', key: 'shop.tabSell' }, { id: 'back', key: 'shop.tabBack' }, { id: 'orders', key: 'shop.tabOrders' },
];
const REFUSALS = { bits: 'shop.noBits', room: 'shop.noRoom', stock: 'shop.sold', gone: 'shop.gone', worn: 'shop.worn', wait: 'shop.delivery' } as const satisfies Record<TradeRefusal, string>;

const ACTIONS = { buy: 'shop.add', sell: 'shop.sell', back: 'shop.back', orders: 'shop.order' } as const;
const WEAR_NAMES = ['wear.0', 'wear.1', 'wear.2'] as const;
const wear = (value: Wear): string => t(WEAR_NAMES[value]);

/** Model pokazywany na macie. Pozostałe rzeczy widać tylko na liście i w koszyku. */
const MODELS: Readonly<Partial<Record<ItemId, readonly string[]>>> = {
  rodBasic: ['wedka_0', 'korbka'], rodFast: ['wedka_1', 'korbka'], rodStrong: ['wedka_2', 'korbka'], baitWorm: ['splawik'], baitSpoon: ['przyneta_1'], baitGlow: ['przyneta_2'],
  boatMotor: ['lodz_silnik', 'lodz_sruba'], boatBattery: ['lodz_akumulator'], boatLight: ['lodz_reflektor'], boatSonar: ['lodz_sonar'], boatChest: ['lodz_skrzynia'], boatWinch: ['lodz_wciagarka'], boatHull: ['lodz_kadlub'],
  strongPack: ['pakiet'], bms: ['modul_bms'], cell: ['modul_ogniwo'], cables: ['modul_kable'], capacitors: ['modul_kondensator'],
};

export const iconOf = (def: ItemId): string => ((VILLAGE_ITEMS as readonly ItemId[]).includes(def) ? `village/${def}.webp` : itemIcon(def));

/** Do czego rzecz pasuje. */
const fitOf = (def: ItemId): 'fit.pix' | 'fit.boat' | 'fit.rod' | 'fit.printer' | 'fit.repair' =>
  def.startsWith('body') ? 'fit.pix' : def.startsWith('boat') ? 'fit.boat' : def.startsWith('rod') || def.startsWith('bait') ? 'fit.rod' : def === 'printResin' ? 'fit.printer' : 'fit.repair';

/** Sklep Hex: rozmowa, handel z obracanym modelem i jej praca przy półkach. */
export class Shop {
  readonly interior: Interior;
  readonly #world: LifeWorld;
  #agent: Agent | undefined;
  #tab: Tab = 'buy';
  #chosen: string | undefined;
  #preview: Prop | undefined;
  #previewDef: ItemId | undefined;
  #turn = 0.6;
  #zoom = 1;
  #isOpen = false;
  readonly #cart: Cart = new Map();
  /** Kupione podczas tej wizyty. */
  readonly #bought = new Map<ItemId, number>();
  #wait = 4;
  #last = '';

  constructor(world: LifeWorld) {
    this.#world = world;
    this.interior = world.interiors.of('budynek-S');
    const { plan } = this.interior;
    const spot = plan.use('lada-gosc');
    const counter = plan.use('lada');
    world.interactions.add({
      id: 'szóstka rozmowa', kind: 'npc', subject: { id: 'merchant', name: 'name.merchant' }, x: counter.x, y: counter.y + 1, z: counter.z, pickRadius: 1.2, reach: 3.2, approach: spot,
      label: () => (world.stage.isBusy || !this.interior.isShown ? undefined : 'prompt.talkMerchant'),
      perform: () => {
        void this.#talk();
      },
    });
    world.interactions.add({
      id: 'szóstka handel', kind: 'npc', subject: { id: 'merchant', name: 'name.merchant' }, x: counter.x, y: counter.y + 1, z: counter.z, pickRadius: 1.2, reach: 3.2, approach: spot,
      label: () => (world.stage.isBusy || !this.interior.isShown ? undefined : 'prompt.sell'),
      perform: () => {
        this.open();
      },
    });
  }

  employ(character: StoryCharacter, others: () => readonly Obstacle[]): Agent {
    const { grid, pathfinder } = this.#world;
    this.#agent = new Agent(character, { grid, pathfinder, others }, this.interior.plan.use('lada'), { speed: 1.35, radius: 0.4, depth: 0.16 });
    return this.#agent;
  }

  get agent(): Agent | undefined {
    return this.#agent;
  }

  async #talk(): Promise<void> {
    const { ui, state, life, stage, save } = this.#world;
    if (!stage.begin('rozmowa')) {
      return;
    }
    const agent = this.#agent;
    agent?.stop();
    agent?.run(this.#attend(agent, 'Smile'));
    this.#watch(true);
    this.#turnPix();
    const { vault } = state.arc;
    const asks = vault.isAwake && !vault.isFree;
    const pick = await ui.ask(
      [{ speaker: 'merchant', key: 'merchant.hello' }],
      [...(asks ? [{ id: 'warden', key: 'choice.warden' as const }] : []), { id: 'trade', key: 'choice.trade' }, { id: 'bye', key: 'choice.bye' }],
    );
    if (pick === 'warden') {
      if (life.knowsPack) {
        await ui.say([{ speaker: 'merchant', key: 'merchant.warden3' }]);
      } else {
        await ui.say([{ speaker: 'pix', key: 'pix.warden' }, { speaker: 'merchant', key: 'merchant.warden' }, { speaker: 'merchant', key: 'merchant.warden2' }]);
        life.knowsPack = true;
        ui.toast('toast.packPlan', 'quest');
        save();
      }
    }
    this.#watch(false);
    stage.end();
    if (pick === 'trade') {
      this.open();
    }
  }

  open(): void {
    const { stage } = this.#world;
    if (!stage.begin('handel')) {
      return;
    }
    this.#isOpen = true;
    this.#chosen = undefined;
    this.#cart.clear();
    this.#bought.clear();
    const agent = this.#agent;
    agent?.stop();
    agent?.run(this.#attend(agent, 'Smile'));
    this.#watch(true);
    this.#turnPix();
    this.#refresh();
    this.#frame();
  }

  /** Kadr z boku: Pix i Hex stoją naprzeciw siebie, a oglądana rzecz leży między nimi. */
  #frame(): void {
    const { stage, ui } = this.#world;
    const mat = this.#mat(0);
    const { x, y, z } = this.interior.plan.use('lada');
    const { walker } = stage.puppet;
    // Zapas za plecami obojga, żeby ogon i przewód nie wchodziły pod panele.
    const apart = Math.hypot(walker.x - x, walker.z - z) || 1;
    const back = { x: ((walker.x - x) / apart) * 0.7, z: ((walker.z - z) / apart) * 0.7 };
    const people = [{ x: x - back.x, y, z: z - back.z }, { x: walker.x + back.x, y: walker.y, z: walker.z + back.z }]
      .flatMap((at) => [new Vector3(at.x, at.y + 0.75, at.z), new Vector3(at.x, at.y + 2.25, at.z)]);
    look(this.#world, [mat, ...people], { yaw: this.interior.plan.origin.yaw + 1.2, pitch: 0.36 }, ui.panelArea(), 2.6, 0.07);
  }

  /** Podchodzi do lady, obraca się do Pixa i dopiero wtedy gra gest. */
  *#attend(agent: Agent, gesture: string): Script {
    const pix = this.interior.plan.use('lada-gosc');
    yield* agent.goTo(this.interior.plan.use('lada'));
    const own = agent.actor.puppet.walker;
    yield* agent.face(Math.atan2(pix.x - own.x, pix.z - own.z));
    yield* agent.play(gesture);
  }

  /** Pix staje przy ladzie i obraca się przodem do Hex. */
  #turnPix(): void {
    const { stage } = this.#world;
    const { plan } = this.interior;
    const spot = plan.use('lada-gosc');
    const her = plan.use('lada');
    void stage.play(stepTo(stage.puppet, spot, Math.atan2(her.x - spot.x, her.z - spot.z), 1));
  }

  /** Podczas rozmowy i handlu Hex nie odrywa wzroku od Pixa. */
  #watch(isAttentive: boolean): void {
    if (this.#agent !== undefined) {
      this.#agent.isAttentive = isAttentive;
    }
  }

  /** Miejsce na macie, na którym leży oglądana rzecz. */
  #mat(up: number): Vector3 {
    const { x, y, z } = this.interior.plan.place(this.interior.plan.find('mat', 'mata').at);
    return new Vector3(x, y + up, z);
  }

  #close(): void {
    this.#isOpen = false;
    this.#show(undefined);
    this.#world.ui.hidePanel();
    this.#world.stage.end();
    this.#world.save();
    this.#agent?.stop();
    this.#agent?.run(this.#attend(this.#agent, 'WaveGoodbye'));
    this.#watch(false);
  }

  #show(def: ItemId | undefined): void {
    if (def === this.#previewDef) {
      return;
    }
    const { props } = this.#world.stage;
    props.drop(this.#preview);
    this.#previewDef = def;
    this.#preview = undefined;
    this.#zoom = 1;
    if (def !== undefined) {
      const names = (MODELS[def] ?? []).filter((name) => props.has(name));
      if (names.length > 0) {
        this.#preview = props.make(...names);
        this.#preview.part('korbka')?.position.set(0.03, 0.24, 0.06);
      }
    }
  }

  #cards(now: number): PanelCard[] {
    const { state, life } = this.#world;
    const { store } = state.bin;
    const name = (def: ItemId): string => t(`item.${def}`);
    switch (this.#tab) {
      case 'buy':
        return offers(life.shop, now).map((offer) => ({
          id: offer.id, icon: iconOf(offer.def), title: name(offer.def), value: `${String(offer.price)} Bits`, isOn: this.#chosen === offer.id,
          note: `${offer.wear === 0 ? wear(0) : say('shop.used')} · ${say('shop.stock')}: ${String(offer.stock - (this.#cart.get(offer.id) ?? 0))}`,
          ...(offer.isRare ? { tone: 'rare' as const } : {}), ...(offer.stock === 0 ? { off: say('shop.sold') } : {}),
        }));
      case 'sell':
        return itemsIn(store, 'bag').map(([uid, item]) => {
          const guard = protection(state, uid);
          return {
            id: uid, icon: iconOf(item.def), title: `${name(item.def)}${item.n > 1 ? ` ×${String(item.n)}` : ''}`, note: wear(item.wear), value: `${String(priceOf(store, uid))} Bits`, isOn: this.#chosen === uid,
            ...(guard === undefined ? {} : { off: t(guard) }),
          };
        });
      case 'back':
        return life.shop.buyback.flatMap(({ uid, price }) => {
          const item = store.all[uid];
          return item === undefined ? [] : [{ id: uid, icon: iconOf(item.def), title: name(item.def), note: wear(item.wear), value: `${String(price)} Bits`, isOn: this.#chosen === uid }];
        });
      case 'orders':
        return [
          ...life.shop.orders.map(({ id, def, readyAt }) => ({
            id: `odbiór ${String(id)}`, icon: iconOf(def), title: name(def), isOn: this.#chosen === `odbiór ${String(id)}`, tone: 'good' as const,
            note: readyAt <= now ? say('shop.ready') : `${say('shop.delivery')}: ${say('shop.minutes', { n: Math.ceil((readyAt - now) / 60_000) })}`,
          })),
          ...ORDERABLE.map((def) => ({ id: `zamów ${def}`, icon: iconOf(def), title: name(def), note: `${say('shop.delivery')}: ${say('shop.minutes', { n: 3 })}`, value: `${String(orderPrice(def))} Bits`, isOn: this.#chosen === `zamów ${def}` })),
        ];
    }
  }

  /** Wybrana rzecz: rodzaj, cena i to, co się stanie po zatwierdzeniu. */
  #deal(now: number): { def: ItemId; wear: Wear; price: number; sign: 1 | -1; action: 'shop.add' | 'shop.sell' | 'shop.back' | 'shop.order' | 'shop.collect'; run: () => TradeRefusal | undefined; done: 'shop.add' | 'shop.bought' | 'toast.sold' | 'shop.returned' | 'shop.ordered' } | undefined {
    const { state, life } = this.#world;
    const { store } = state.bin;
    const id = this.#chosen;
    if (id === undefined) {
      return undefined;
    }
    if (this.#tab === 'buy') {
      const offer = offers(life.shop, now).find((other) => other.id === id);
      return offer && { def: offer.def, wear: offer.wear, price: offer.price, sign: -1, action: 'shop.add', done: 'shop.add', run: () => (addToCart(this.#cart, offer) ? undefined : 'stock') };
    }
    if (this.#tab === 'sell') {
      const item = store.all[id];
      return item?.at.in !== 'bag' ? undefined : { def: item.def, wear: item.wear, price: priceOf(store, id), sign: 1, action: 'shop.sell', done: 'toast.sold', run: () => (sellTo(state, life.shop, id) > 0 ? undefined : 'gone') };
    }
    if (this.#tab === 'back') {
      const item = store.all[id];
      const entry = life.shop.buyback.find(({ uid }) => uid === id);
      return item === undefined || entry === undefined ? undefined : { def: item.def, wear: item.wear, price: entry.price, sign: -1, action: 'shop.back', done: 'shop.returned', run: () => buyBack(state, life.shop, id) };
    }
    const [kind, rest = ''] = id.split(' ');
    if (kind === 'odbiór') {
      const order = life.shop.orders.find((other) => String(other.id) === rest);
      return order && { def: order.def, wear: 0, price: 0, sign: -1, action: 'shop.collect', done: 'shop.bought', run: () => collect(state, life.shop, order.id, Date.now()) };
    }
    const def = rest as ItemId;
    return { def, wear: 0, price: orderPrice(def), sign: -1, action: 'shop.order', done: 'shop.ordered', run: () => orderItem(state, life.shop, def, Date.now()) };
  }

  #refresh(): void {
    if (!this.#isOpen) {
      return;
    }
    const { ui, state, life } = this.#world;
    const { store } = state.bin;
    const now = Date.now();
    const deal = this.#deal(now);
    const shelf = offers(life.shop, now);
    const total = cartTotal(this.#cart, shelf);
    this.#show(deal?.def);
    const order = this.#tab === 'orders' ? life.shop.orders.find(({ id }) => `odbiór ${String(id)}` === this.#chosen) : undefined;
    const off = deal === undefined ? undefined
      : deal.sign < 0 && state.bits < deal.price + (this.#tab === 'buy' ? total : 0) ? say('shop.noBits')
        : order !== undefined && order.readyAt > now ? say('shop.minutes', { n: Math.ceil((order.readyAt - now) / 60_000) })
          : undefined;
    const owned = deal === undefined ? 0 : Object.values(store.all).filter((item) => item.def === deal.def && item.at.in !== 'shop').reduce((sum, { n }) => sum + n, 0);
    const own = deal === undefined ? undefined : itemsIn(store, 'bag').find(([, item]) => item.def === deal.def)?.[1];
    const view: PanelView = {
      title: say('shop.title'),
      status: say('inn.bits', { n: state.bits }),
      tabs: TABS.map(({ id, key }) => ({ id, label: say(key) })),
      tab: this.#tab,
      cards: this.#cards(now),
      ...(deal === undefined ? {} : {
        facts: [
          [say('shop.price'), `${String(deal.price)} Bits`],
          [say('shop.balance'), String(state.bits), String(state.bits + deal.sign * deal.price)],
          [say('shop.condition'), wear(deal.wear), ...(own === undefined || deal.sign > 0 ? [] : [`${say('shop.owned')}: ${wear(own.wear)}`])] as [string, string, string?],
          [say('shop.owned'), String(owned), String(Math.max(0, owned - (deal.action === 'shop.order' ? 0 : deal.sign)))],
          [say('shop.resale'), `${String(Math.max(1, Math.round(ITEM_DEFS[deal.def].price * ([1, 0.6, 0.2][deal.wear] ?? 1))))} Bits`],
          [say('shop.fits'), say(fitOf(deal.def))],
        ],
      }),
      note: deal === undefined ? (this.#cards(now).length === 0 ? say('shop.empty') : say('shop.hint')) : this.#tab === 'orders' ? say('shop.orderNote') : t(`item.${deal.def}.d`),
      trays: [
        {
          title: say('shop.cart'), empty: say('shop.cartEmpty'), isList: true, ...(total > 0 ? { total: [say('shop.total'), `${String(total)} Bits`] as const } : {}),
          items: shelf.flatMap(({ id, def, price }) => {
            const n = this.#cart.get(id) ?? 0;
            return n === 0 ? [] : [{ id, icon: iconOf(def), name: t(`item.${def}`), n, note: n > 1 ? `${String(n)} × ${String(price)} Bits` : say('shop.one'), value: `${String(n * price)} Bits` }];
          }),
        },
        { title: say('shop.justBought'), empty: say('shop.justEmpty'), items: [...this.#bought].map(([def, n]) => ({ icon: iconOf(def), name: t(`item.${def}`), n })) },
        { title: say('shop.bag'), empty: say('shop.bagEmpty'), items: itemsIn(store, 'bag').map(([, { def, n }]) => ({ icon: iconOf(def), name: t(`item.${def}`), n })) },
      ],
      buttons: [
        // Przycisk zostaje także bez wybranej rzeczy. Inaczej drugie kliknięcie trafiałoby w „Zamknij”.
        { id: 'deal', label: say(deal?.action ?? ACTIONS[this.#tab]), tone: 'main' as const, off: deal === undefined ? say('shop.pick') : off },
        ...(total > 0 ? [{ id: 'pay', label: say('shop.pay', { n: total }), tone: 'main' as const, off: total > state.bits ? say('shop.noBits') : undefined }] : []),
        { id: 'close', label: say('hud.close') },
      ],
    };
    ui.showPanel(view, {
      pick: (id) => {
        this.#chosen = id;
        this.#refresh();
      },
      tab: (id) => {
        this.#tab = id as Tab;
        this.#chosen = undefined;
        this.#refresh();
      },
      turn: (dx) => {
        this.#turn += dx * 2;
      },
      zoom: (factor) => {
        this.#zoom = Math.max(0.7, Math.min(1.8, this.#zoom / factor));
      },
      drop: (id) => {
        dropFromCart(this.#cart, id);
        this.#refresh();
      },
      press: (id) => {
        if (id === 'close') {
          this.#close();
        } else if (id === 'pay') {
          this.#pay();
        } else {
          this.#trade();
        }
      },
    });
  }

  /** Jedno naciśnięcie to jedna transakcja: wybór znika od razu, więc drugi klik nic nie kupi. */
  #trade(): void {
    const { ui, save } = this.#world;
    const deal = this.#deal(Date.now());
    if (deal === undefined) {
      return;
    }
    const refusal = deal.run();
    if (deal.action === 'shop.add') {
      // Rzecz zostaje wybrana, więc kolejne naciśnięcie dokłada następną sztukę.
      if (refusal !== undefined) {
        ui.toast(REFUSALS[refusal]);
      }
      this.#refresh();
      return;
    }
    this.#chosen = undefined;
    if (refusal === undefined) {
      if (deal.action === 'shop.collect' || deal.action === 'shop.back') {
        this.#bought.set(deal.def, (this.#bought.get(deal.def) ?? 0) + 1);
      }
      ui.toast(deal.done, 'reward', { x: t(`item.${deal.def}`), n: deal.price });
      this.#answer(deal.sign > 0 ? 'ReceiveItem' : 'ReceiveBits');
    } else {
      ui.toast(REFUSALS[refusal]);
    }
    save();
    ui.refresh();
    this.#refresh();
  }

  #answer(gesture: 'ReceiveItem' | 'ReceiveBits'): void {
    const agent = this.#agent;
    agent?.stop();
    agent?.run(this.#attend(agent, gesture));
  }

  /** Kasa: cały koszyk za jednym razem. */
  #pay(): void {
    const { ui, save, state, life } = this.#world;
    const before = state.bits;
    const { bought, refusal } = checkout(state, life.shop, this.#cart, Date.now());
    for (const def of bought) {
      this.#bought.set(def, (this.#bought.get(def) ?? 0) + 1);
    }
    if (bought.length > 0) {
      this.#chosen = undefined;
      ui.toast('shop.paid', 'reward', { n: before - state.bits });
      this.#answer('ReceiveBits');
    }
    if (refusal !== undefined) {
      ui.toast(REFUSALS[refusal]);
    }
    save();
    ui.refresh();
    this.#refresh();
  }

  update(dt: number): void {
    const preview = this.#preview;
    if (preview !== undefined) {
      const isRod = this.#previewDef?.startsWith('rod') === true;
      const size = (isRod ? 0.75 : 1.5) * this.#zoom;
      preview.node.scaling.setAll(size);
      const tilt = isRod ? Quaternion.RotationYawPitchRoll(this.#turn, 0, 0.9) : Quaternion.RotationYawPitchRoll(this.#turn, 0, 0);
      // Rzecz leży na macie, a wędka opiera się o blat rękojeścią.
      preview.put({ position: this.#mat(this.#previewDef === 'boatMotor' ? 0.62 * size : this.#previewDef?.startsWith('bait') === true ? 0.09 : 0.006), rotation: tilt });
    }
    const agent = this.#agent;
    if (agent === undefined || agent.isBusy || this.#isOpen) {
      return;
    }
    this.#wait -= dt;
    if (this.#wait > 0) {
      return;
    }
    this.#wait = 2 + Math.random() * 5;
    agent.run(this.#work(agent));
  }

  /** Jej praca: szuflada i sprawdzanie części na macie, półka, terminal albo krótka przerwa. */
  #work(agent: Agent): Script {
    const { plan } = this.interior;
    const one = function* (spot: string, clip: string, seconds?: number): Script {
      yield* agent.goTo(plan.use(spot));
      yield* agent.play(clip, seconds);
    };
    const jobs: [string, () => Script][] = [
      ['szuflada', () => this.#drawer(agent)],
      ['terminal', () => this.#type(agent)],
      ['półka', () => one('polka', 'Think', 4)],
      ['bity', () => one('lada', 'CountBits', 5)],
      ['przerwa', () => one('lada', 'HandsOnHips', 5)],
      ['ogon', () => one('lada', 'Idle_TailSwing')],
    ];
    const rest = jobs.filter(([name]) => name !== this.#last);
    const [name, make] = rest[Math.floor(Math.random() * rest.length)] ?? ['przerwa', () => one('lada', 'Idle_LookAround')];
    this.#last = name;
    return make();
  }

  *#type(agent: Agent): Script {
    const { actor } = agent;
    yield* agent.goTo(this.interior.plan.use('terminal'));
    const key = (side: 1 | -1, time = 0): Grip => ({
      point: before(actor.puppet, 0.09 * side, 0.985 + 0.012 * Math.sin(time * 14 + side), 0.86),
      fingers: facing(actor.puppet, -0.1 * side, -0.35, 1),
      thumb: facing(actor.puppet, -side, 0, 0.1),
      curl: 0.45,
    });
    yield* reach(actor, 'right', 0.4, () => key(-1), { other: () => key(1) });
    yield* reach(actor, 'left', 0.2, () => key(1));
    yield* during(3.5, (share) => {
      actor.puppet.pose.left.point.copyFrom(key(1, share * 3.5).point);
      actor.puppet.pose.right.point.copyFrom(key(-1, share * 3.5).point);
    });
    yield* release(actor, 0.4);
  }

  /** Otwiera szufladę, wyjmuje część, ogląda ją na macie i odkłada z powrotem. */
  *#drawer(agent: Agent): Script {
    const { plan } = this.interior;
    const { props } = this.#world.stage;
    const { actor } = agent;
    const { puppet } = actor;
    yield* agent.goTo(plan.use('szuflady'));
    // Druga szuflada od lewej jest dokładnie przed nią, trochę po prawej.
    const slide = (open: number): void => {
      this.interior.move('szuflada_c', (mesh, [x, y, z]) => {
        mesh.position.set(x, y, z + open * 0.3);
      });
    };
    const handle = (open: number): Grip => {
      const at = plan.place([-2.05 + 0.325, 0.87, -5.19 + 0.32 + 0.23 + open * 0.3]);
      return { point: new Vector3(at.x, at.y, at.z), fingers: facing(puppet, 0, -0.15, 1), thumb: facing(puppet, 0.8, 0.4, 0), curl: 0.95 };
    };
    const drag = function* (from: number, to: number): Script {
      yield* during(0.55, (share) => {
        const open = from + (to - from) * ease(share);
        slide(open);
        puppet.pose.right.point.copyFrom(handle(open).point);
      });
    };
    yield* reach(actor, 'right', 0.4, () => handle(0));
    yield* drag(0, 1);
    yield* release(actor, 0.25, ['right']);
    const part = props.make('modul_bms');
    const inside = plan.place([-2.05 + 0.3, 0.79, -4.82]);
    part.at(new Vector3(inside.x, inside.y, inside.z), plan.origin.yaw);
    const grip = ({ position }: ItemPose): Grip => ({ point: position.add(new Vector3(0, 0.03, 0)), fingers: facing(puppet, 0.3, -0.75, 0.6), thumb: facing(puppet, 0.9, 0, 0.2), curl: 0.6 });
    const held = (): ItemPose => ({ position: before(puppet, -0.16, 1.05, 0.42), rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw, 0, 0) });
    yield* transfer(actor, part, 'right', held, grip, { keeps: true });
    agent.carry = () => {
      const pose = held();
      part.put(pose);
      const now = grip(pose);
      puppet.pose.right.point.copyFrom(now.point);
      puppet.pose.right.weight = 1;
    };
    yield* agent.goTo(plan.use('lada'));
    agent.carry = undefined;
    const mat = this.#mat(0.004);
    yield* transfer(actor, part, 'right', () => ({ position: mat, rotation: Quaternion.RotationYawPitchRoll(puppet.walker.yaw, 0, 0) }), grip, { keeps: true });
    yield* during(2.2, (share) => {
      part.at(mat, puppet.walker.yaw + Math.sin(share * 7) * 0.35);
    });
    yield* transfer(actor, part, 'right', held, grip, { keeps: true });
    agent.carry = () => {
      part.put(held());
      puppet.pose.right.point.copyFrom(grip(held()).point);
      puppet.pose.right.weight = 1;
    };
    yield* agent.goTo(plan.use('szuflady'));
    agent.carry = undefined;
    yield* transfer(actor, part, 'right', () => ({ position: new Vector3(inside.x, inside.y, inside.z), rotation: held().rotation }), grip);
    yield* reach(actor, 'right', 0.35, () => handle(1));
    yield* drag(1, 0);
    yield* release(actor, 0.4);
    props.drop(part);
  }

  get debug(): { period: number; tab: Tab } {
    return { period: periodAt(Date.now()), tab: this.#tab };
  }
}
