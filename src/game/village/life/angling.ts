import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { t } from '../../../i18n/index.js';
import { say, type PadView } from '../../../ui/villagePanel.js';
import { ease } from '../../animation/script.js';
import { before, facing, type Grip } from '../../home/gestures.js';
import { consume, countOf, createItem, itemsIn } from '../../items/store.js';
import { WATER_LEVEL } from '../climate.js';
import { Strand } from '../strand.js';
import type { Spot as Point } from '../world.js';
import { BAIT_IDS, catchFor, newFight, pull, ROD_IDS, RODS, SAFE, type BaitId, type Fight, type RodId, type Water } from './fishingRules.js';
import { cargoOf } from './boatState.js';
import { iconOf } from './merchant.js';
import type { Prop } from './props.js';
import type { Ripples } from './ripples.js';
import { hasRoomFor } from './shopState.js';
import { look, type LifeWorld } from './world.js';

const ROD = 1.9;
const SEGMENTS = 12;
type Phase = 'idle' | 'charge' | 'flight' | 'wait' | 'bite' | 'fight' | 'land';

export interface Session {
  water: Water;
  /** Kierunek zarzutu. Na łódce obraca się razem z nią. */
  yaw: () => number;
  onEnd: () => void;
}

/** Łowiska na brzegu i pomoście: miejsce Pixa i kierunek wody. */
const SPOTS: readonly { id: string; water: Water; x: number; z: number; yaw: number }[] = [
  { id: 'pomost', water: 'pier', x: 80.2, z: -8.1, yaw: Math.PI / 2 },
  { id: 'brzeg północ', water: 'shore', x: 67.6, z: -20, yaw: Math.PI / 2 },
  { id: 'brzeg południe', water: 'shore', x: 68.5, z: 8, yaw: Math.PI / 2 },
];

/** Wędkowanie: wybór sprzętu, zamach, spławik, branie, hol i zdobycz. Jedna czynność pod jednym palcem. */
export class Angling {
  readonly #world: LifeWorld;
  readonly #ripples: Ripples;
  readonly #line: Strand;
  readonly #float: Prop;
  #session: Session | undefined;
  #rod: Prop | undefined;
  #rodId: RodId = 'rodBasic';
  #baitId: BaitId = 'baitWorm';
  #phase: Phase = 'idle';
  #isHeld = false;
  #power = 0;
  #time = 0;
  #lean = 0.75;
  #bend = 0;
  #reel = 0;
  #goal = new Vector3();
  #from = new Vector3();
  #loot: ReturnType<typeof catchFor> | undefined;
  #fight: Fight = newFight();
  #fish: Prop | undefined;
  #note = '';
  #biteAt = 0;

  constructor(world: LifeWorld, ripples: Ripples) {
    this.#world = world;
    this.#ripples = ripples;
    const flat = Array.from({ length: SEGMENTS + 1 }, (_, k): Point => [k * 0.1, 0, 0]);
    this.#line = new Strand('żyłka', world.scene, world.materials.room, { layer: 'rope', tint: [1.6, 1.6, 1.7], radius: 0.011 }, flat, true);
    // Żyłka przesuwa wierzchołki, a nie węzeł, więc jej pudełko nigdy nie pasuje do kadru.
    this.#line.mesh.alwaysSelectAsActiveMesh = true;
    this.#line.mesh.setEnabled(false);
    this.#float = world.stage.props.make('splawik');
    this.#float.isShown = false;
    for (const spot of SPOTS) {
      const free = this.#stand(spot);
      world.interactions.add({
        id: `łowisko ${spot.id}`, kind: 'other', subject: { id: `łowisko ${spot.id}`, name: 'object.fishing' }, x: free.x + Math.sin(spot.yaw) * 1.6, y: WATER_LEVEL + 0.3, z: free.z + Math.cos(spot.yaw) * 1.6,
        pickRadius: 1.4, reach: 2, approach: { ...free, yaw: spot.yaw },
        label: () => (world.stage.isBusy ? undefined : 'prompt.cast'),
        perform: () => {
          if (world.stage.begin('łowisko')) {
            this.open({ water: spot.water, yaw: () => spot.yaw, onEnd: () => {
              world.stage.end();
              world.save();
            } });
          }
        },
      });
    }
  }

  /** Stanowisko na brzegu cofa się od wody, aż ma pod stopami suchy, wolny grunt. */
  #stand({ x, z, yaw }: { x: number; z: number; yaw: number }): { x: number; z: number } {
    const { grid } = this.#world;
    for (let ahead = 8; ahead > -6; ahead -= 0.25) {
      const spot = { x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead };
      if ((grid.floorHeight(spot.x, spot.z) ?? -9) > WATER_LEVEL + 0.08 && grid.clearance(spot.x, spot.z) > 0.86) {
        return spot;
      }
    }
    return { x, z };
  }

  #count(def: RodId | BaitId): number {
    return countOf(this.#world.state.bin.store, [def], 'bag').ready;
  }

  /** Wybór wędki i przynęty. Bez sprzętu mówi, skąd go wziąć. */
  open(session: Session): void {
    this.#session = session;
    const { ui } = this.#world;
    ui.closePad();
    const rods = ROD_IDS.filter((id) => this.#count(id) > 0);
    const baits = BAIT_IDS.filter((id) => this.#count(id) > 0);
    this.#rodId = rods.includes(this.#rodId) ? this.#rodId : (rods[0] ?? 'rodBasic');
    this.#baitId = baits.includes(this.#baitId) ? this.#baitId : (baits[0] ?? 'baitWorm');
    const { reach, strength, reel } = RODS[this.#rodId];
    const off = rods.length === 0 ? say('fish.noRod') : baits.length === 0 ? say('fish.noBait') : undefined;
    ui.showPanel(
      {
        title: say('fish.title'),
        cards: [...rods, ...baits].map((id) => ({ id, icon: iconOf(id), title: t(`item.${id}`), note: t(`item.${id}.d`), isOn: id === this.#rodId || id === this.#baitId, value: id.startsWith('bait') ? `×${String(this.#count(id))}` : '' })),
        ...(rods.length === 0 ? {} : { facts: [[say('fish.cast', { n: reach }), ''], [say('fish.tension'), `${String(Math.round(strength * 100))}%`], [say('fish.reelIn'), `${String(Math.round(reel * 600))}%`]] as [string, string][] }),
        note: off ?? say('fish.hold'),
        buttons: [{ id: 'start', label: say('fish.start'), tone: 'main', off }, { id: 'close', label: say('hud.close') }],
      },
      {
        pick: (id) => {
          if (id.startsWith('rod')) {
            this.#rodId = id as RodId;
          } else {
            this.#baitId = id as BaitId;
          }
          this.open(session);
        },
        press: (id) => {
          ui.hidePanel();
          if (id === 'start') {
            this.#start();
          } else {
            this.#leave();
          }
        },
      },
    );
    this.#frame();
  }

  #frame(): void {
    const { puppet } = this.#world.stage;
    const { ui } = this.#world;
    const { walker } = puppet;
    const yaw = this.#session?.yaw() ?? walker.yaw;
    const base = walker.y + puppet.lift;
    const far = 5.6;
    look(
      this.#world,
      [new Vector3(walker.x, base, walker.z), new Vector3(walker.x, base + 2.4, walker.z), new Vector3(walker.x + Math.sin(yaw) * far, WATER_LEVEL, walker.z + Math.cos(yaw) * far)],
      undefined,
      ui.pad.isOpen ? ui.pad.area : ui.panelArea(),
      4.6,
      0.06,
    );
  }

  #start(): void {
    const { ui, stage } = this.#world;
    this.#rod = stage.props.make(`wedka_${String(ROD_IDS.indexOf(this.#rodId))}`, 'korbka');
    this.#rod.part('korbka')?.position.set(0, 0.24, 0.1);
    this.#phase = 'idle';
    this.#note = '';
    this.#lean = 0.75;
    ui.openPad({
      pointer: (type) => {
        this.#hold(type === 'down' || (type === 'move' && this.#isHeld));
      },
      key: (code, isDown) => {
        if (code === 'Space' || code === 'KeyE') {
          this.#hold(isDown);
          return true;
        }
        return false;
      },
      press: (id) => {
        if (id === 'exit') {
          this.#leave();
        } else if (id === 'act') {
          // Przycisk na telefonie działa jak krótkie dotknięcie: zacięcie albo średni rzut.
          if (this.#phase === 'idle') {
            this.#power = 0.6;
            this.#cast();
          } else {
            this.#hold(true);
            this.#hold(false);
          }
        }
      },
    });
    this.#frame();
    this.#show();
  }

  #leave(): void {
    const { ui, stage } = this.#world;
    ui.closePad();
    this.#phase = 'idle';
    this.#isHeld = false;
    this.#line.mesh.setEnabled(false);
    this.#float.isShown = false;
    stage.props.drop(this.#rod);
    stage.props.drop(this.#fish);
    this.#rod = undefined;
    this.#fish = undefined;
    stage.puppet.pose.left.weight = 0;
    stage.puppet.pose.right.weight = 0;
    stage.puppet.pose.twist = 0;
    const session = this.#session;
    this.#session = undefined;
    session?.onEnd();
  }

  #hold(isDown: boolean): void {
    const wasHeld = this.#isHeld;
    this.#isHeld = isDown;
    if (isDown && !wasHeld) {
      if (this.#phase === 'idle') {
        this.#phase = 'charge';
        this.#power = 0;
      } else if (this.#phase === 'bite') {
        this.#phase = 'fight';
        this.#fight = newFight();
      } else if (this.#phase === 'wait') {
        this.#miss(say('fish.early'), false);
      }
    } else if (!isDown && wasHeld && this.#phase === 'charge') {
      this.#cast();
    }
    this.#show();
  }

  /** Woda w miejscu lądowania i wolna droga żyłki: bez pomostu, brzegu i burty. */
  #isWater(x: number, z: number): boolean {
    return (this.#world.grid.floorHeight(x, z) ?? 9) < WATER_LEVEL - 0.25;
  }

  #cast(): void {
    const { stage } = this.#world;
    const { walker } = stage.puppet;
    const yaw = this.#session?.yaw() ?? walker.yaw;
    let distance = 2.6 + this.#power * RODS[this.#rodId].reach;
    // Za daleki rzut skraca się do najdalszej wody w tym kierunku.
    while (distance > 2.2 && !this.#isWater(walker.x + Math.sin(yaw) * distance, walker.z + Math.cos(yaw) * distance)) {
      distance -= 0.3;
    }
    if (distance <= 2.2) {
      this.#phase = 'idle';
      this.#note = say('fish.noWater');
      this.#show();
      return;
    }
    this.#goal.set(walker.x + Math.sin(yaw) * distance, WATER_LEVEL, walker.z + Math.cos(yaw) * distance);
    this.#phase = 'flight';
    this.#time = 0;
    this.#note = '';
    this.#loot = catchFor(this.#session?.water ?? 'shore', this.#baitId, this.#world.climate.sky.nightFactor, Math.random());
    this.#biteAt = 3 + Math.random() * 6;
    this.#show();
  }

  #miss(note: string, losesBait: boolean): void {
    const { state, save } = this.#world;
    if (losesBait) {
      consume(state.bin.store, [this.#baitId], 1);
      save();
    }
    this.#phase = 'idle';
    this.#note = this.#count(this.#baitId) > 0 ? note : say('fish.noBait');
    this.#float.isShown = false;
    this.#line.mesh.setEnabled(false);
    this.#power = 0;
    this.#isHeld = false;
    if (this.#count(this.#baitId) === 0) {
      const other = BAIT_IDS.find((id) => this.#count(id) > 0);
      if (other === undefined) {
        this.#leave();
        this.#world.ui.toast('fish.noBait');
        return;
      }
      this.#baitId = other;
    }
    this.#show();
  }

  /** Zdobycz trafia do plecaka albo na łódce do skrzyni. Każda dokładnie raz. */
  #land(): void {
    const { state, life, ui, save, stage } = this.#world;
    const loot = this.#loot;
    this.#loot = undefined;
    if (loot === undefined) {
      return;
    }
    const { store } = state.bin;
    const cargo = itemsIn(store, 'boat').filter(([, { at }]) => at.in === 'boat' && at.slot === undefined).length;
    const isAboard = this.#session?.water === 'boat';
    const hasRoom = isAboard ? cargo < cargoOf(life.boat) : hasRoomFor(store, loot.item);
    if (this.#baitId === 'baitWorm') {
      consume(store, ['baitWorm'], 1);
    }
    if (hasRoom) {
      createItem(store, loot.item, { in: isAboard ? 'boat' : 'bag' }, { wear: loot.item.startsWith('fish') ? 0 : 1 });
    }
    save();
    ui.refresh();
    const fishes = ['fishRoach', 'fishCarp', 'fishPike', 'fishEel'];
    const k = fishes.indexOf(loot.item);
    this.#fish = k >= 0 ? stage.props.make(`ryba_${String(k)}`, `ryba_${String(k)}_ogon`) : stage.props.make('skrzynka');
    if (k >= 0) {
      this.#fish.node.scaling.setAll(1.5);
    } else {
      this.#fish.node.scaling.setAll(0.45);
    }
    this.#phase = 'land';
    this.#time = 0;
    this.#note = hasRoom ? say('fish.caught', { x: t(`item.${loot.item}`) }) : say('fish.full');
    ui.toast(hasRoom ? 'fish.caught' : 'fish.full', hasRoom ? 'reward' : 'info', { x: t(`item.${loot.item}`) });
  }

  /** Czubek wędki z ugięciem. */
  #tip(): Vector3 {
    const rod = this.#rod;
    if (rod === undefined) {
      return Vector3.Zero();
    }
    const { position, rotation } = rod.pose;
    return position.add(new Vector3(0, ROD, 0.036).applyRotationQuaternionInPlace(rotation));
  }

  update(dt: number): void {
    const { stage } = this.#world;
    const rod = this.#rod;
    if (rod === undefined || this.#session === undefined) {
      return;
    }
    const { puppet } = stage;
    this.#time += dt;
    const yaw = this.#session.yaw();
    const turn = Math.atan2(Math.sin(yaw - puppet.walker.yaw), Math.cos(yaw - puppet.walker.yaw));
    const isSeated = puppet.pose.sit > 0.5;
    if (!isSeated) {
      puppet.walker.yaw += turn * Math.min(1, dt * 6);
    }
    let lean = 0.75;
    let bend = 0;
    if (this.#phase === 'charge') {
      this.#power = Math.min(1, this.#power + dt * 0.75);
      lean = 0.75 - 1.35 * this.#power;
      this.#show();
    } else if (this.#phase === 'flight') {
      lean = this.#time < 0.22 ? 1.15 : 0.85;
    } else if (this.#phase === 'fight') {
      lean = 0.42;
      bend = this.#fight.tension;
    } else if (this.#phase === 'land') {
      lean = 0.25;
    }
    this.#lean += (lean - this.#lean) * (1 - Math.exp(-(this.#phase === 'flight' ? 26 : 7) * dt));
    this.#bend += (bend - this.#bend) * (1 - Math.exp(-8 * dt));
    this.#pose(yaw, isSeated);
    this.#moveFloat(dt, yaw);
    this.#drawLine();
  }

  /** Obie dłonie na rękojeści: prawa przy kołowrotku, lewa na korbce podczas zwijania. */
  #pose(yaw: number, isSeated: boolean): void {
    const rod = this.#rod;
    const { puppet } = this.#world.stage;
    if (rod === undefined) {
      return;
    }
    const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const base = before(puppet, isSeated ? 0.02 : -0.13, isSeated ? 0.86 : 0.78, 0.34);
    const rotation = Quaternion.RotationYawPitchRoll(yaw, this.#lean + this.#bend * 0.32, 0);
    rod.put({ position: base.subtract(new Vector3(0, 0.2, 0).applyRotationQuaternionInPlace(rotation)), rotation });
    const handle = rod.part('korbka');
    if (handle !== undefined) {
      handle.rotation.x = this.#reel;
    }
    const on = (y: number, x = 0, z = 0): Vector3 => rod.node.position.add(new Vector3(x, y, z).applyRotationQuaternionInPlace(rotation));
    const { left, right } = puppet.pose;
    const set = (hand: typeof right, grip: Grip): void => {
      hand.point.copyFrom(grip.point);
      hand.fingers.copyFrom(grip.fingers);
      hand.thumb.copyFrom(grip.thumb);
      hand.curl = grip.curl;
      hand.weight = 1;
    };
    set(right, { point: on(0.18), fingers: facing(puppet, 0.6, 0.1, 0.75), thumb: ahead.scale(0.4).addInPlaceFromFloats(0, 0.9, 0), curl: 0.95 });
    set(left, this.#phase === 'fight'
      ? { point: on(0.24 + 0.08 * Math.cos(this.#reel), 0.1, 0.1 + 0.08 * Math.sin(this.#reel)), fingers: facing(puppet, -0.6, -0.1, 0.7), thumb: new Vector3(0, 1, 0), curl: 0.9 }
      : { point: on(0.05), fingers: facing(puppet, -0.6, 0.1, 0.75), thumb: ahead.scale(0.4).addInPlaceFromFloats(0, 0.9, 0), curl: 0.95 });
  }

  #moveFloat(dt: number, yaw: number): void {
    const float = this.#float;
    const tip = this.#tip();
    const { walker } = this.#world.stage.puppet;
    switch (this.#phase) {
      case 'flight': {
        const start = 0.2;
        if (this.#time < start) {
          this.#from.copyFrom(tip);
          float.isShown = false;
          return;
        }
        const share = Math.min(1, (this.#time - start) / 0.75);
        const position = Vector3.Lerp(this.#from, this.#goal, share);
        position.y += Math.sin(Math.PI * share) * 1.5;
        float.isShown = true;
        float.at(position, yaw);
        if (share >= 1) {
          this.#ripples.add(this.#goal.x, this.#goal.z, 1.5, 1.7, 1);
          this.#phase = 'wait';
          this.#time = 0;
          this.#show();
        }
        return;
      }
      case 'wait': {
        const nibble = this.#time > this.#biteAt - 1.6 ? Math.max(0, Math.sin(this.#time * 13)) * 0.02 : 0;
        float.at(new Vector3(this.#goal.x, WATER_LEVEL + 0.02 + Math.sin(this.#time * 1.9) * 0.012 - nibble, this.#goal.z), yaw);
        if (nibble > 0.018) {
          this.#ripples.add(this.#goal.x, this.#goal.z, 0.5, 0.8, 0.5);
        }
        if (this.#time > this.#biteAt) {
          this.#phase = 'bite';
          this.#time = 0;
          this.#ripples.add(this.#goal.x, this.#goal.z, 1.6, 1.3, 1);
          this.#show();
        }
        return;
      }
      case 'bite':
        float.at(new Vector3(this.#goal.x, WATER_LEVEL - 0.07 - Math.min(0.12, this.#time * 0.3), this.#goal.z), yaw);
        if (this.#time > 1.5) {
          this.#miss(say('fish.away'), this.#baitId === 'baitWorm');
        }
        return;
      case 'fight': {
        const power = this.#loot?.pull ?? 0.3;
        const end = pull(this.#fight, this.#isHeld, power, this.#rodId, dt);
        this.#reel += this.#isHeld ? dt * 14 : 0;
        const near = new Vector3(walker.x + Math.sin(yaw) * 2, WATER_LEVEL, walker.z + Math.cos(yaw) * 2);
        const at = Vector3.Lerp(this.#goal, near, this.#fight.progress);
        const side = Math.sin(this.#fight.time * 1.7) * 0.5 * power * (1 - this.#fight.progress);
        at.addInPlaceFromFloats(Math.cos(yaw) * side, -0.05, -Math.sin(yaw) * side);
        if (Math.random() < dt * 5) {
          this.#ripples.add(at.x, at.z, 0.7 + power, 1, 0.8);
        }
        float.at(at, yaw);
        if (end === 'landed') {
          this.#ripples.add(at.x, at.z, 2, 1.6, 1);
          this.#land();
        } else if (end === 'snapped') {
          this.#miss(say('fish.snap'), true);
        } else if (end === 'lost') {
          this.#miss(say('fish.away'), this.#baitId === 'baitWorm');
        }
        this.#show();
        return;
      }
      case 'land': {
        const share = Math.min(1, this.#time / 1.1);
        const from = new Vector3(walker.x + Math.sin(yaw) * 2, WATER_LEVEL, walker.z + Math.cos(yaw) * 2);
        const { puppet } = this.#world.stage;
        const at = Vector3.Lerp(from, before(puppet, 0.1, 1.05, 0.95), ease(share));
        float.isShown = false;
        const swing = Math.sin(this.#time * 9) * 0.35 * Math.max(0, 1 - this.#time / 2.4);
        this.#fish?.put({ position: at, rotation: Quaternion.RotationYawPitchRoll(yaw + Math.PI / 2, 0.15 + swing * 0.4, 0) });
        const tail = this.#fish?.meshes[1];
        if (tail !== undefined) {
          tail.rotation.y = swing;
        }
        if (this.#time > 2.6) {
          this.#world.stage.props.drop(this.#fish);
          this.#fish = undefined;
          this.#phase = 'idle';
          if (this.#count(this.#baitId) === 0) {
            this.#miss('', false);
          }
          this.#show();
        }
        return;
      }
      default:
        float.isShown = false;
    }
  }

  /** Żyłka od przelotki do spławika. Zwisa, gdy jest luźna, i prostuje się pod napięciem. */
  #drawLine(): void {
    const isOut = ['flight', 'wait', 'bite', 'fight', 'land'].includes(this.#phase);
    this.#line.mesh.setEnabled(isOut);
    if (!isOut) {
      return;
    }
    const tip = this.#tip();
    const end = this.#phase === 'land' ? (this.#fish?.node.position ?? tip) : this.#float.node.isEnabled() ? this.#float.node.position.add(new Vector3(0, 0.18, 0)) : tip;
    const slack = this.#phase === 'fight' ? 0.35 * Math.max(0, 0.5 - this.#fight.tension) : this.#phase === 'land' ? 0 : 0.3;
    this.#line.move(Array.from({ length: SEGMENTS + 1 }, (_, k): Point => {
      const share = k / SEGMENTS;
      const at = Vector3.Lerp(tip, end, share);
      const y = at.y - Math.sin(Math.PI * share) * slack;
      return [at.x, this.#phase === 'land' ? y : Math.max(WATER_LEVEL + 0.012, y), at.z];
    }));
  }

  #show(): void {
    const { ui } = this.#world;
    if (!ui.pad.isOpen) {
      return;
    }
    const phase = this.#phase;
    const { tension } = this.#fight;
    const bar: PadView['bar'] = phase === 'charge'
      ? { label: say('fish.power'), value: this.#power }
      : phase === 'fight'
        ? { label: say('fish.tension'), value: tension, safe: SAFE, tone: tension > SAFE[1] || tension < SAFE[0] ? 'bad' : 'good' }
        : undefined;
    ui.pad.show({
      title: say('fish.title'),
      score: `${t(`item.${this.#baitId}`)} ×${String(this.#count(this.#baitId))}`,
      hint: phase === 'bite' ? say('fish.bite') : phase === 'fight' ? say('fish.reel') : phase === 'wait' || phase === 'flight' ? say('fish.wait') : this.#note !== '' ? this.#note : say('fish.hold'),
      bar,
      buttons: [
        ...(phase === 'idle' ? [{ id: 'act', label: say('fish.start') }] : phase === 'bite' || phase === 'wait' ? [{ id: 'act', label: say('fish.strike'), tone: 'main' as const }] : []),
        { id: 'exit', label: say('game.exit') },
      ],
    });
  }

  /** Spławik na wodzie wabi ryby. */
  get bait(): { x: number; z: number } | undefined {
    return ['wait', 'bite', 'fight'].includes(this.#phase) ? this.#goal : undefined;
  }

  get debug(): { phase: Phase; hold: (isDown: boolean) => void; fight: Fight } {
    return {
      phase: this.#phase,
      fight: this.#fight,
      hold: (isDown) => {
        this.#hold(isDown);
      },
    };
  }
}
