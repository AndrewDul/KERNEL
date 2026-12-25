import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { t } from '../../../i18n/index.js';
import { say } from '../../../ui/villagePanel.js';
import { during, ease, mix, stepTo, type Script } from '../../animation/script.js';
import { facing, hop, reach, release, type Actor, type Grip } from '../../home/gestures.js';
import type { Interactable } from '../../interactions.js';
import { createItem, itemsIn, moveItem } from '../../items/store.js';
import type { Boat } from '../boat.js';
import { WATER_LEVEL } from '../climate.js';
import type { Lamp } from '../lamps.js';
import type { Companion } from '../companion.js';
import type { Angling } from './angling.js';
import { hullPoint, isAfloat, nearestSunken, sail, SUNKEN, type Motion, isOnIsland, turnBack } from './boatRules.js';
import { cargoOf, isRowed, NEEDS, rangeOf, speedOf, bumpOf, UPGRADES, UPGRADE_ITEM, type BoatState, type Upgrade } from './boatState.js';
import { iconOf } from './merchant.js';
import type { Prop } from './props.js';
import { sagging, Strand } from '../strand.js';
import type { Ripples } from './ripples.js';
import { look, type LifeWorld } from './world.js';

/** Miejsca w układzie łódki: x w lewo, y nad wodą, z do dziobu. */
/** Przesunięcie i obrót łódki przy odbiciu od pomostu. */
const OFFING = { x: 0.4, z: 4.2, yaw: -0.35 } as const;
const toOrigin = (a: { x: number; z: number }, b: { x: number; z: number }): { x: number; z: number } => ({ x: a.x - b.x, z: a.z - b.z });
const PIX_SEAT = { x: 0.4, y: 0.42, z: -1.95 } as const;
const MOL_SEAT = { x: 0, y: 0.32, z: -0.3 } as const;
const MOUNTS: Readonly<Record<Upgrade, { props: readonly string[]; at: readonly [number, number, number]; yaw: number; size: number }>> = {
  motor: { props: ['lodz_silnik', 'lodz_sruba'], at: [0, 0.8, -2.94], yaw: 0, size: 1.2 },
  battery: { props: ['lodz_akumulator'], at: [0.52, 0.16, -1.05], yaw: Math.PI / 2, size: 1 },
  light: { props: ['lodz_reflektor'], at: [0, 0.72, 2.3], yaw: 0, size: 0.9 },
  sonar: { props: ['lodz_sonar'], at: [-0.88, 0.5, -1.0], yaw: Math.PI, size: 0.8 },
  chest: { props: ['lodz_skrzynia'], at: [0, 0.16, 1.35], yaw: Math.PI / 2, size: 0.8 },
  winch: { props: ['lodz_wciagarka'], at: [0.62, 0.42, 1.15], yaw: Math.PI / 2, size: 0.9 },
  hull: { props: ['lodz_kadlub'], at: [0, 0.42, 0], yaw: 0, size: 1 },
};
const KEYS = { KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' } as const;
/** Wiosłujący Pix siada na środkowej ławce. */
const ROW_SEAT = { x: 0, y: 0.42, z: -0.2 } as const;
/** Chwyt i pióro w metrach od dulki. Szeroki Patch trzyma wiosła bliżej burt niż Pix. */
const GRIP = { mol: -0.68, pix: -0.84 } as const;
const BLADE = 1.9;
/** Sekundy, w których Pix przesiada się między rumplem a wiosłami. */
const MOVE_OVER = 0.7;
const SLOW = 0.55;
const TOUCH = window.matchMedia('(hover: none) and (pointer: coarse)');

/** Łódka Patcha: wsiadanie, żegluga, cumowanie, lądowanie, ulepszenia, sonar i wciągarka. */
export class Sailing {
  readonly #world: LifeWorld;
  readonly #boat: Boat;
  readonly #mol: Companion;
  readonly #ripples: Ripples;
  readonly #angling: Angling;
  readonly #motion: Motion;
  readonly #gear = new Map<Upgrade, Prop[]>();
  readonly #base: Prop[];
  readonly #keys = new Set<string>();
  readonly #items: Interactable[] = [];
  readonly #cable: Strand;
  #isAboard = false;
  #isBusy = false;
  /** Obrót Pixa na ławce przy łowieniu przez burtę: cel i bieżący kąt. */
  #side = 0;
  #turn = 0;
  #isLampOn = true;
  #wake = 0;
  #flank = 1;
  /** Miejsce Pixa: 0 przy rumplu, 1 na ławce wioślarza. */
  #bench = 0;
  /** Dłonie Patcha na wiosłach, od 0 do 1. */
  #molWork = 0;
  /** Prąd na skraju jeziora zapowiada się raz, a nie co klatkę. */
  #isWarned = false;
  #hud = 0;
  #saveIn = 0;
  #chosen: Upgrade = 'motor';

  constructor(world: LifeWorld, boat: Boat, mol: Companion, ripples: Ripples, angling: Angling) {
    this.#world = world;
    this.#boat = boat;
    this.#mol = mol;
    this.#ripples = ripples;
    this.#angling = angling;
    const { state } = this;
    if (state.mooring === 'pier' || !isAfloat({ x: state.x, z: state.z, yaw: state.yaw }, this.#bottom)) {
      // Uszkodzone albo dawne położenie wraca do pomostu.
      Object.assign(state, { x: boat.place.x, z: boat.place.z, yaw: boat.place.yaw, mooring: 'pier', isAboard: false });
    }
    // Zamontowana część jest jedną rzeczą w spisie. Stary albo przerwany zapis uzupełnia brakujący wpis.
    const { store } = world.state.bin;
    for (const name of state.upgrades) {
      if (!itemsIn(store, 'boat').some(([, { at }]) => at.in === 'boat' && at.slot === name)) {
        createItem(store, UPGRADE_ITEM[name], { in: 'boat', slot: name });
      }
    }
    this.#cable = new Strand('lina wciągarki', world.scene, world.materials.room, { layer: 'rope', tint: [0.9, 0.75, 0.5], radius: 0.022 }, sagging([0, 0, 0], [1, 0, 0], 0, 8), true);
    this.#cable.mesh.alwaysSelectAsActiveMesh = true;
    this.#cable.mesh.setEnabled(false);
    this.#motion = { x: state.x, z: state.z, yaw: state.yaw, speed: 0, drift: 0, spin: 0 };
    Object.assign(boat.place, { x: state.x, z: state.z, yaw: state.yaw });
    boat.tied.fill(state.mooring === 'pier');
    this.#base = [world.stage.props.make('lodz_silnik', 'lodz_sruba')];
    this.#dress();
    const add = (id: string, label: () => Parameters<typeof t>[0] | undefined, perform: () => void): void => {
      const spot = this.#boarding();
      const item: Interactable = {
        id, kind: 'other', subject: { id: 'łódka', name: 'object.boat' }, x: boat.place.x, y: WATER_LEVEL + 0.6, z: boat.place.z, pickRadius: 1.8, reach: 2.4, approach: spot,
        label: () => (world.stage.isBusy ? undefined : label()),
        perform,
      };
      this.#items.push(item);
      world.interactions.add(item);
    };
    add('łódka wsiądź', () => 'prompt.board', () => void this.#board());
    add('łódka ulepszenia', () => 'prompt.boatUpgrades', () => {
      this.#openUpgrades();
    });
  }

  get state(): BoatState {
    return this.#world.life.boat;
  }

  get isAboard(): boolean {
    return this.#isAboard;
  }

  get motion(): Readonly<Motion> {
    return this.#motion;
  }

  readonly #bottom = (x: number, z: number): number | undefined => this.#world.grid.floorHeight(x, z);

  /** Punkt łódki w świecie, razem z kołysaniem. */
  point(x: number, y: number, z: number): Vector3 {
    const { node } = this.#boat;
    if (node === undefined) {
      const at = hullPoint(this.#motion, x, z);
      return new Vector3(at.x, WATER_LEVEL + y, at.z);
    }
    return Vector3.TransformCoordinates(new Vector3(x, y, z), node.getWorldMatrix());
  }

  /** Miejsce, z którego się wsiada: pomost albo suchy brzeg obok kadłuba. */
  #boarding(): { x: number; z: number; yaw: number } {
    const { x, z, yaw } = this.#motion;
    if (this.state.mooring === 'pier') {
      return { x: this.#boat.plan.x - 0.9, z: this.#boat.plan.z - 2.72, yaw: 0 };
    }
    const spot = this.#dryLand();
    return spot === undefined ? { x, z, yaw } : { ...spot, yaw: Math.atan2(x - spot.x, z - spot.z) };
  }

  /** Najbliższy suchy, wolny punkt na wyspie albo tam, skąd da się dojść do wsi. */
  #dryLand(): { x: number; z: number } | undefined {
    const { grid, pathfinder } = this.#world;
    const { x, z } = this.#motion;
    const pier = { x: this.#boat.plan.x - 0.9, z: this.#boat.plan.z - 3 };
    for (let radius = 1.8; radius < 6; radius += 0.4) {
      for (let k = 0; k < 20; k++) {
        const spot = { x: x + Math.sin((k / 20) * 2 * Math.PI) * radius, z: z + Math.cos((k / 20) * 2 * Math.PI) * radius };
        if ((grid.floorHeight(spot.x, spot.z) ?? -9) > WATER_LEVEL + 0.12 && grid.clearance(spot.x, spot.z) > 0.86 && (isOnIsland(spot) || pathfinder.connects(spot, pier))) {
          return spot;
        }
      }
    }
    return undefined;
  }

  // --- wsiadanie ---
  async #board(): Promise<void> {
    const { stage, ui } = this.#world;
    if (!stage.begin('wsiadanie')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const isMolHere = this.#mol.isNear(stage.puppet.walker, 9);
    const pick = isMolHere ? await ui.ask([{ speaker: 'system', key: 'boat.crew' }], [{ id: 'solo', key: 'boat.alone' }, { id: 'mol', key: 'boat.withMol' }]) : 'solo';
    this.state.crew = pick === 'mol' ? ['mol'] : [];
    if (pick === 'mol') {
      await this.#boardMol();
    } else {
      // Patch czeka na suchym miejscu, zamiast szukać drogi po wodzie.
      this.#mol.hold({ x: this.#mol.position.x, z: this.#mol.position.z, yaw: this.#mol.stroller.walker.yaw });
    }
    if (this.state.mooring === 'pier') {
      await stage.play(this.#untie());
    }
    const isAtPier = this.state.mooring === 'pier';
    await stage.play(this.#inAndOut(stage.actor, this.#jumpIn(stage.actor, PIX_SEAT)));
    this.#sail();
    await this.#castOff(isAtPier);
  }

  /** Odpycha łódkę od pomostu albo brzegu na otwartą wodę, więc nic nie stoi jej na drodze. */
  async #castOff(isAtPier: boolean): Promise<void> {
    this.#isBusy = true;
    const motion = this.#motion;
    const from = { x: motion.x, z: motion.z, yaw: motion.yaw };
    // Od brzegu łódka cofa się rufą tak daleko, jak pozwala woda.
    const isClear = (far: number): boolean =>
      [0.25, 0.5, 0.75, 1].every((share) => isAfloat({ ...from, ...hullPoint(from, 0, -far * share) }, this.#bottom));
    const back = [4, 3, 2, 1].find(isClear) ?? 0;
    const away = isAtPier ? OFFING : { ...toOrigin(hullPoint(from, 0, -back), from), yaw: 0 };
    await this.#world.stage.play(during(3, (share) => {
      const part = ease(share);
      Object.assign(motion, { x: from.x + away.x * part, z: from.z + away.z * part, yaw: from.yaw + away.yaw * part, speed: 0, drift: 0, spin: 0 });
    }));
    this.#isBusy = false;
  }

  async #boardMol(): Promise<void> {
    const spot = this.#boarding();
    const beside = this.state.mooring === 'pier' ? { x: spot.x + 1.9, z: spot.z, yaw: 0 } : spot;
    this.#mol.hold(beside);
    // Najwyżej dziesięć sekund: gdy ktoś zagradza pomost, Patch wskakuje z miejsca, do którego doszedł.
    const { stage } = this.#world;
    await stage.play((function* (mol: Companion): Script {
      for (let time = 0; time < 10 && !mol.isNear(beside, 0.35); ) {
        time += yield;
      }
    })(this.#mol));
    if (!this.#mol.isNear(beside, 7)) {
      this.state.crew = [];
      return;
    }
    await this.#mol.play(this.#jumpIn(this.#mol.actor, MOL_SEAT));
    this.#mol.ride = this.#molPlace;
  }

  /** Wiosłujący Patch siada na skraju ławki, bo ma krótkie ręce. */
  readonly #molPlace = (): { x: number; y: number; z: number; yaw: number } =>
    this.#seat({ ...MOL_SEAT, z: MOL_SEAT.z + 0.08 * this.#molWork }, this.#mol.actor);

  /** Miejsce siedzącej postaci: stopy tam, gdzie wypadają pod siedziskiem. */
  #seat({ x, y, z }: { x: number; y: number; z: number }, { body, puppet }: Actor): { x: number; y: number; z: number; yaw: number } {
    const at = this.point(x, y, z);
    puppet.lift = 0;
    return { x: at.x, y: at.y - body.seatBase * body.size, z: at.z, yaw: this.#boat.place.yaw };
  }

  /** Schyla się do pachołka i odkłada linę: najpierw rufa, potem dziób. */
  *#untie(): Script {
    const { actor } = this.#world.stage;
    const { puppet } = actor;
    for (const [index, [, post]] of [...this.#boat.plan.cumy.entries()].reverse()) {
      const [px, py, pz] = post;
      yield* stepTo(puppet, { x: px, z: pz - 0.72 }, 0, 1.1);
      const grip = (): Grip => ({ point: new Vector3(px, py + 0.02, pz), fingers: facing(puppet, 0.1, -0.6, 0.8), thumb: facing(puppet, 0.8, 0.3, 0), curl: 0.8 });
      yield* reach(actor, 'right', 0.5, grip);
      yield* during(0.35, (share) => {
        puppet.pose.right.point.copyFrom(grip().point).addInPlaceFromFloats(0.05 * Math.sin(share * 9), 0.04 * share, 0);
      });
      this.#boat.tied[index] = false;
      yield* release(actor, 0.4);
    }
    const { x, z, yaw } = this.#boarding();
    yield* stepTo(puppet, { x, z }, yaw, 1.1);
  }

  /** Gdy łódka stoi dziobem do brzegu, droga prowadzi przez dziób, w dwóch krótszych skokach. */
  *#inAndOut(actor: Actor, last: Script): Script {
    const { puppet, body } = actor;
    const { walker, pose } = puppet;
    const goal = this.point(0, 0.02, 1.05);
    if (this.state.mooring === 'pier' || Math.hypot(goal.x - walker.x, goal.z - walker.z) < 1.2) {
      yield* last;
      return;
    }
    const from = { x: walker.x, y: walker.y + puppet.lift, z: walker.z, yaw: walker.yaw, sit: pose.sit };
    const yaw = Math.atan2(goal.x - from.x, goal.z - from.z);
    const turn = Math.atan2(Math.sin(yaw - from.yaw), Math.cos(yaw - from.yaw));
    yield* hop(actor, body.hopTime * 1.15, body.hopHeight * 1.2, (share) => {
      walker.x = mix(from.x, goal.x, share);
      walker.z = mix(from.z, goal.z, share);
      walker.yaw = from.yaw + turn * Math.min(1, share * 2);
      puppet.lift = mix(from.y, goal.y, share) - walker.y;
      pose.sit = from.sit * (1 - share);
    });
    yield* last;
  }

  *#jumpIn(actor: Actor, seat: { x: number; y: number; z: number }): Script {
    const { puppet, body } = actor;
    const { walker } = puppet;
    const from = { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw, lift: puppet.lift };
    yield* hop(actor, body.hopTime * 1.25, body.hopHeight * 1.2, (share) => {
      const goal = this.#seat(seat, actor);
      walker.x = mix(from.x, goal.x, share);
      walker.z = mix(from.z, goal.z, share);
      const turn = Math.atan2(Math.sin(goal.yaw - from.yaw), Math.cos(goal.yaw - from.yaw));
      walker.yaw = from.yaw + turn * share;
      walker.y = from.y;
      puppet.lift = mix(from.lift, goal.y - from.y, share);
      puppet.pose.sit = share;
    });
  }

  /** Wznawia rejs z zapisu: jedna łódka, ta sama załoga i to samo miejsce. */
  resume(): void {
    const { stage } = this.#world;
    if (!this.state.isAboard || !stage.begin('rejs')) {
      return;
    }
    if (this.state.crew.includes('mol')) {
      this.#mol.ride = this.#molPlace;
    }
    this.#sail();
  }

  // --- rejs ---
  #sail(): void {
    const { stage, ui, save } = this.#world;
    stage.end();
    stage.begin('łódka', (dt) => {
      this.#drive(dt);
    });
    stage.pix.hasSilhouette = false;
    this.#isAboard = true;
    this.state.isAboard = true;
    this.state.mooring = 'none';
    this.#boat.tied.fill(false);
    this.#keys.clear();
    ui.openPad({
      key: (code, isDown) => {
        const name = KEYS[code as keyof typeof KEYS] as string | undefined;
        if (name !== undefined) {
          if (isDown) {
            this.#keys.add(name);
          } else {
            this.#keys.delete(name);
          }
          return true;
        }
        if (isDown && code === 'KeyE') {
          this.#press('moor');
        } else if (isDown && code === 'KeyF') {
          this.#press('fish');
        } else if (isDown && code === 'KeyL') {
          this.#press('light');
        } else if (isDown && code === 'KeyR') {
          this.#press('drive');
        }
        return ['KeyE', 'KeyF', 'KeyL', 'KeyR'].includes(code);
      },
      wheel: (delta) => {
        stage.rig.zoomBy(delta > 0 ? 1.1 : 0.9, this.#world.aspect());
      },
      press: (id) => {
        this.#press(id);
      },
    });
    this.#hud = 0;
    save();
  }

  get #berth(): boolean {
    const { x, z } = this.#motion;
    return Math.hypot(x - this.#boat.plan.x, z - this.#boat.plan.z) < 7.5;
  }

  #press(id: string): void {
    if (this.#isBusy) {
      return;
    }
    const isSlow = Math.abs(this.#motion.speed) < SLOW;
    if ((id === 'moor' || id === 'exit' || id === 'fish' || id === 'lift') && !isSlow) {
      this.#world.ui.toast('boat.slow');
    } else if (id === 'moor' || id === 'exit') {
      if (this.#berth) {
        void this.#moor();
      } else if (this.#dryLand() !== undefined) {
        void this.#land('shore');
      }
    } else if (id === 'fish') {
      this.#fish();
    } else if (id === 'drive') {
      this.#switchDrive();
    } else if (id === 'light') {
      this.#isLampOn = !this.#isLampOn;
    } else if (id === 'lift') {
      void this.#raise();
    }
  }

  /** Silnik albo wiosła, w każdej chwili rejsu. Bez prądu silnik nie ruszy. */
  #switchDrive(): void {
    const { state } = this;
    if (state.charge <= 0) {
      this.#world.ui.toast('boat.oars');
      return;
    }
    state.drive = state.drive === 'motor' ? 'oars' : 'motor';
    this.#hud = 0;
    this.#world.save();
  }

  #held(name: string): boolean {
    return this.#keys.has(name) || this.#world.ui.pad.isHeld(name);
  }

  #drive(dt: number): void {
    const { ui, save } = this.#world;
    const isPlaying = !this.#isBusy && ui.pad.isOpen;
    const gas = isPlaying ? Number(this.#held('gas')) - Number(this.#held('brake')) : 0;
    const rudder = isPlaying ? Number(this.#held('right')) - Number(this.#held('left')) : 0;
    const motion = this.#motion;
    const before = motion.speed;
    const bump = sail(motion, this.state, gas, rudder, dt, this.#bottom);
    if (turnBack(motion, dt)) {
      if (!this.#isWarned) {
        this.#isWarned = true;
        ui.toast('boat.current');
      }
    } else {
      this.#isWarned = false;
    }
    this.#row(dt, gas);
    Object.assign(this.#boat.place, { x: motion.x, z: motion.z, yaw: motion.yaw });
    Object.assign(this.state, { x: motion.x, z: motion.z, yaw: motion.yaw });
    const { lean } = this.#boat;
    const settle = 1 - Math.exp(-3 * dt);
    lean.roll += (motion.spin * motion.speed * 0.035 - lean.roll) * settle;
    lean.pitch += (-0.02 * Math.min(1, Math.abs(motion.speed) / 4) - Math.max(-0.05, Math.min(0.05, (motion.speed - before) * 0.35)) - lean.pitch) * settle;
    if (bump > 0.6) {
      // Krąg rozchodzi się przed dziobem, bo woda nie wchodzi do kadłuba.
      const bow = hullPoint(motion, 0, before > 0 ? 3.7 : -3.7);
      this.#ripples.add(bow.x, bow.z, 1.7, 1.2, 0.9);
    }
    // Smuga: gęstsza i większa przy większej prędkości.
    this.#wake -= dt * Math.abs(motion.speed);
    if (this.#wake <= 0 && Math.abs(motion.speed) > 0.25) {
      this.#wake = 0.4;
      const speed = Math.abs(motion.speed);
      const ahead = motion.speed > 0 ? -1 : 1;
      const size = 0.7 + speed * 0.9;
      const power = Math.min(0.85, 0.2 + speed * 0.2);
      const stern = hullPoint(motion, 0, 3.4 * ahead);
      this.#ripples.add(stern.x, stern.z, size, 2.4, power);
      // Fale rozchodzą się na boki od dzioba na zmianę, więc za łódką zostaje klin.
      this.#flank = -this.#flank;
      const bow = hullPoint(motion, 1.25 * this.#flank, -1.2 * ahead);
      this.#ripples.add(bow.x, bow.z, size * 0.8, 1.8, power * 0.7);
    }
    this.#sit(dt);
    this.#hud -= dt;
    if (this.#hud <= 0 && !this.#isBusy) {
      this.#hud = 0.2;
      this.#show();
    }
    this.#saveIn -= dt;
    if (this.#saveIn <= 0) {
      this.#saveIn = 4;
      save();
    }
  }

  /** Praca wioseł: tempo wynika z prędkości, a pióra zostawiają kręgi tam, gdzie wchodzą w wodę. */
  #row(dt: number, gas: number): void {
    const { oars } = this.#boat;
    const { speed } = this.#motion;
    const isRowing = isRowed(this.state) && !this.#isBusy;
    oars.work += (Number(isRowing) - oars.work) * (1 - Math.exp(-4 * dt));
    if (Math.abs(gas) < 0.05 && Math.abs(speed) < 0.3) {
      // Na postoju pióra spoczywają nad wodą.
      const rest = Math.PI;
      oars.phase += Math.atan2(Math.sin(rest - oars.phase), Math.cos(rest - oars.phase)) * (1 - Math.exp(-3 * dt));
      return;
    }
    const before = Math.cos(oars.phase);
    oars.phase += dt * (1.8 + 0.85 * Math.abs(speed)) * (gas < 0 ? -1 : 1);
    if (isRowing && before <= 0.2 && Math.cos(oars.phase) > 0.2) {
      for (const side of [1, -1] as const) {
        const blade = this.#boat.oar(side, BLADE);
        if (blade !== undefined) {
          this.#ripples.add(blade.x, blade.z, 1.3, 1.3, 0.7);
        }
      }
    }
  }

  /** Dłonie na rękojeściach i praca tułowia w rytmie wioseł. */
  #hold(actor: Actor, share: number): void {
    const { pose } = actor.puppet;
    const { phase } = this.#boat.oars;
    for (const [side, name] of [[1, 'left'], [-1, 'right']] as const) {
      const at = this.#boat.oar(side, actor.who === 'mol' ? GRIP.mol : GRIP.pix);
      const hand = pose[name];
      if (at === undefined) {
        continue;
      }
      hand.point.copyFrom(at);
      hand.fingers.copyFrom(facing(actor.puppet, 0, -0.35, 1));
      hand.thumb.copyFrom(facing(actor.puppet, -side, 0.1, 0));
      hand.curl = 1;
      hand.weight = share;
    }
    // Tułów pcha razem z dłońmi, a głowa zostaje spokojna.
    const [lean, sway] = actor.who === 'mol' ? [0.2, 0.16] : [0.3, 0.26];
    pose.lean = (lean + sway * Math.sin(phase)) * share;
    pose.headPitch = 0;
    pose.headYaw = 0;
  }

  /** Pix siedzi przy rufie, z dłonią na rumplu. */
  #sit(dt: number): void {
    const { actor } = this.#world.stage;
    const { puppet } = actor;
    this.#turn += (this.#side - this.#turn) * (1 - Math.exp(-5 * dt));
    // Przy łowieniu siada po przeciwnej stronie ławki, żeby stopy nie przeszły przez burtę.
    const x = this.#turn > 0 ? PIX_SEAT.x - (0.8 * this.#turn) / (Math.PI / 2) : PIX_SEAT.x;
    const rows = isRowed(this.state) && !this.#isBusy;
    const hasMol = this.#mol.ride !== undefined;
    // Sam na łódce Pix przesiada się do wioseł. Z Patchem zostaje przy sterze, a wiosłuje Patch.
    const goal = Number(rows && !hasMol);
    this.#bench += Math.max(-dt / MOVE_OVER, Math.min(dt / MOVE_OVER, goal - this.#bench));
    const part = ease(this.#bench);
    const at = this.#seat({ x: mix(x, ROW_SEAT.x, part), y: PIX_SEAT.y + 0.3 * Math.sin(Math.PI * part), z: mix(PIX_SEAT.z, ROW_SEAT.z, part) }, actor);
    at.yaw += this.#turn;
    Object.assign(puppet.walker, { x: at.x, z: at.z, yaw: at.yaw, velocityX: 0, velocityZ: 0 });
    puppet.lift = at.y - puppet.walker.y;
    puppet.pose.sit = 1 - 0.6 * Math.sin(Math.PI * part);
    if (hasMol) {
      this.#molWork += (Number(rows) - this.#molWork) * (1 - Math.exp(-4 * dt));
      this.#hold(this.#mol.actor, this.#molWork > 0.02 ? this.#molWork : 0);
    }
    if (this.#isBusy) {
      return;
    }
    const { left, right } = puppet.pose;
    if (this.#bench > 0.02) {
      this.#hold(actor, Math.max(0, this.#bench * 2 - 1));
      return;
    }
    left.weight = 0;
    puppet.pose.lean = 0;
    right.point.copyFrom(this.point(-this.#motion.spin * 0.3, 1.13, -2.08));
    right.fingers.copyFrom(facing(puppet, 0.35, -0.5, -0.8));
    right.thumb.copyFrom(facing(puppet, 0.4, 0.9, 0));
    right.curl = 0.95;
    right.weight = 1;
    puppet.pose.headYaw = this.#motion.spin * -0.35;
  }

  #show(): void {
    const { ui } = this.#world;
    const { state } = this;
    const { x, z, speed } = this.#motion;
    const sunken = nearestSunken(state, x, z);
    const hasSonar = state.upgrades.includes('sonar') && state.charge > 0;
    const sonar = !hasSonar ? '' : sunken !== undefined && sunken.distance < 30 ? say('boat.sonar', { n: Math.round(sunken.distance) }) : say('boat.sonarNone');
    const canLand = this.#berth || (Math.abs(speed) < SLOW && this.#dryLand() !== undefined);
    ui.pad.show({
      title: say('boat.sail'),
      score: [`${Math.abs(speed).toFixed(1)} m/s`, sonar].filter((text) => text !== '').join(' · '),
      hint: state.charge <= 0 ? say('boat.oars') : `${say(state.drive === 'oars' ? 'boat.byOars' : 'boat.byMotor')} ${say(TOUCH.matches ? 'boat.hintTouch' : 'boat.hint')}`,
      bar: { label: say('boat.charge'), value: state.charge / 100, tone: state.charge < 15 ? 'bad' : 'good' },
      buttons: [
        ...(canLand ? [{ id: 'moor', label: say(this.#berth ? 'boat.moor' : 'boat.land'), tone: 'main' as const }] : []),
        { id: 'drive', label: say(isRowed(state) ? 'boat.toMotor' : 'boat.toOars') },
        { id: 'fish', label: say('boat.fish') },
        ...(state.upgrades.includes('light') ? [{ id: 'light', label: say('boat.light') }] : []),
        ...(state.upgrades.includes('winch') && state.charge > 0 && sunken !== undefined && sunken.distance < 2.6 ? [{ id: 'lift', label: say('boat.lift'), tone: 'main' as const }] : []),
      ],
      holds: [
        { id: 'left', label: say('boat.left'), side: 'left' }, { id: 'right', label: say('boat.right'), side: 'left' },
        { id: 'gas', label: say('boat.gas'), side: 'right' }, { id: 'brake', label: say('boat.brake'), side: 'right' },
      ],
    });
  }

  #fish(): void {
    this.#isBusy = true;
    // Zarzuca się przez burtę, za którą jest więcej wody.
    const open = (turn: number): number => {
      const { x, z, yaw } = this.#motion;
      let count = 0;
      for (let far = 2; far < 10; far += 0.5) {
        count += (this.#bottom(x + Math.sin(yaw + turn) * far, z + Math.cos(yaw + turn) * far) ?? 9) < WATER_LEVEL - 0.25 ? 1 : 0;
      }
      return count;
    };
    const side = open(-Math.PI / 2) > open(Math.PI / 2) ? -Math.PI / 2 : Math.PI / 2;
    this.#side = side;
    this.#angling.open({
      water: 'boat',
      yaw: () => this.#boat.place.yaw + side,
      onEnd: () => {
        this.#isBusy = false;
        this.#side = 0;
        this.#sail();
      },
    });
  }

  /** Podnosi ciężką rzecz z dna na pokład. Pełna skrzynia zostawia ją na dnie. */
  async #raise(): Promise<void> {
    const { stage, state, ui, save } = this.#world;
    const boat = this.state;
    const sunken = nearestSunken(boat, this.#motion.x, this.#motion.z);
    if (sunken === undefined || sunken.distance > 2.6) {
      return;
    }
    if (this.#cargo.length >= cargoOf(boat)) {
      ui.toast('boat.cargoFull');
      return;
    }
    this.#isBusy = true;
    const engine = stage.props.make('lodz_silnik');
    const from = new Vector3(SUNKEN[sunken.id]?.x ?? this.#motion.x, WATER_LEVEL - 1.6, SUNKEN[sunken.id]?.z ?? this.#motion.z);
    await stage.play(during(4.2, (share) => {
      const hook = this.point(1.35, 0.35, 1.2);
      const deck = this.point(0.2, 0.52, 1.0);
      const up = Math.min(1, share / 0.7);
      const over = Math.max(0, (share - 0.7) / 0.3);
      const position = share < 0.7 ? Vector3.Lerp(from, hook, ease(up)) : Vector3.Lerp(hook, deck, ease(over));
      const drum = this.point(0.62, 0.62, 1.15);
      this.#cable.mesh.setEnabled(true);
      this.#cable.move(sagging([drum.x, drum.y, drum.z], [position.x, position.y + 0.42, position.z], 0, 8));
      engine.put({ position, rotation: Quaternion.RotationYawPitchRoll(share * 2, 0.4 * (1 - over), 0) });
      this.#boat.lean.roll = 0.09 * Math.sin(Math.PI * Math.min(1, share * 1.2));
      if (Math.abs(position.y - WATER_LEVEL) < 0.05) {
        this.#ripples.add(position.x, position.z, 2.4, 1.6, 1);
      }
    }));
    this.#cable.mesh.setEnabled(false);
    boat.raised.push(sunken.id);
    createItem(state.bin.store, 'sunkenEngine', { in: 'boat' });
    stage.props.drop(engine);
    ui.toast('boat.raised', 'reward', { x: t('item.sunkenEngine') });
    this.#isBusy = false;
    save();
  }

  get #cargo(): string[] {
    return itemsIn(this.#world.state.bin.store, 'boat').filter(([, { at }]) => at.in === 'boat' && at.slot === undefined).map(([uid]) => uid);
  }

  // --- powrót na ląd ---
  async #moor(): Promise<void> {
    this.#isBusy = true;
    const { stage } = this.#world;
    const { plan } = this.#boat;
    const motion = this.#motion;
    const goal = { x: plan.x, z: plan.z, yaw: (plan.yaw * Math.PI) / 180 };
    Object.assign(motion, { speed: 0, drift: 0, spin: 0 });
    // Z daleka łódka najpierw wraca na wodę przed miejscem postoju, żeby nie ocierać się o pale.
    const offing = { x: plan.x + OFFING.x, z: plan.z + OFFING.z, yaw: goal.yaw + OFFING.yaw };
    const isFar = Math.hypot(goal.x - motion.x, goal.z - motion.z) > 3.4;
    for (const next of isFar ? [offing, goal] : [goal]) {
      const from = { ...motion };
      const turn = Math.atan2(Math.sin(next.yaw - from.yaw), Math.cos(next.yaw - from.yaw));
      await stage.play(during(0.8 + Math.max(Math.abs(turn) * 0.9, Math.hypot(next.x - from.x, next.z - from.z) * 0.45), (share) => {
        const part = ease(share);
        Object.assign(motion, { x: mix(from.x, next.x, part), z: mix(from.z, next.z, part), yaw: from.yaw + turn * part, speed: 0, drift: 0, spin: 0 });
      }));
    }
    motion.yaw = goal.yaw;
    await this.#land('pier');
  }

  async #land(mooring: 'pier' | 'shore'): Promise<void> {
    const { stage, ui, save } = this.#world;
    this.#isBusy = true;
    Object.assign(this.#motion, { speed: 0, drift: 0, spin: 0 });
    Object.assign(this.#boat.place, { x: this.#motion.x, z: this.#motion.z, yaw: this.#motion.yaw });
    Object.assign(this.state, { x: this.#motion.x, z: this.#motion.z, yaw: this.#motion.yaw, mooring });
    const spot = this.#boarding();
    ui.closePad();
    this.#boat.oars.work = 0;
    this.#bench = 0;
    this.#isAboard = false;
    this.state.isAboard = false;
    // Scenka kończy rejs, ale Pix wciąż siedzi na ławce, a nie stoi na dnie.
    const { lift, pose: { sit } } = stage.puppet;
    stage.end();
    stage.begin('wysiadanie');
    stage.puppet.lift = lift;
    stage.puppet.pose.sit = sit;
    if (mooring === 'pier') {
      this.#boat.tied.fill(true);
    }
    await stage.play(this.#inAndOut(stage.actor, this.#jumpOut(stage.actor, spot)));
    if (this.#mol.ride !== undefined) {
      this.#mol.ride = undefined;
      this.#molWork = 0;
      this.#hold(this.#mol.actor, 0);
      const beside = mooring === 'pier' ? { x: spot.x + 1.8, z: spot.z } : { x: spot.x + Math.cos(spot.yaw) * 1.5, z: spot.z - Math.sin(spot.yaw) * 1.5 };
      await this.#mol.play(this.#jumpOut(this.#mol.actor, this.#world.grid.clearance(beside.x, beside.z) > 0.6 ? beside : spot));
    }
    this.#mol.release();
    this.#unload();
    this.#isBusy = false;
    stage.end();
    save();
  }

  *#jumpOut(actor: Actor, spot: { x: number; z: number }): Script {
    const { puppet, body } = actor;
    const { walker } = puppet;
    const floor = this.#world.grid.floorHeight(spot.x, spot.z) ?? walker.y;
    const from = { x: walker.x, y: walker.y + puppet.lift, z: walker.z, yaw: walker.yaw, sit: puppet.pose.sit };
    const yaw = Math.atan2(spot.x - from.x, spot.z - from.z);
    const turn = Math.atan2(Math.sin(yaw - from.yaw), Math.cos(yaw - from.yaw));
    yield* hop(actor, body.hopTime * 1.3, body.hopHeight * 1.5, (share) => {
      walker.x = mix(from.x, spot.x, share);
      walker.z = mix(from.z, spot.z, share);
      walker.y = floor;
      walker.yaw = from.yaw + turn * share;
      puppet.lift = (from.y - floor) * (1 - share);
      puppet.pose.sit = from.sit * (1 - share);
    });
    puppet.lift = 0;
    puppet.pose.sit = 0;
  }

  /** Ładunek przechodzi do plecaka. To, co się nie mieści, zostaje w łódce. */
  #unload(): void {
    const { state, ui } = this.#world;
    let count = 0;
    for (const uid of this.#cargo) {
      if (itemsIn(state.bin.store, 'bag').length < 60) {
        moveItem(state.bin.store, uid, { in: 'bag' });
        count++;
      }
    }
    if (count > 0) {
      ui.toast('boat.unloaded', 'reward', { n: count });
      ui.refresh();
    }
  }

  // --- ulepszenia ---
  #openUpgrades(): void {
    const { stage, ui, state, save } = this.#world;
    if (!stage.begin('ulepszenia')) {
      return;
    }
    const boat = this.state;
    const { store } = state.bin;
    const show = (): void => {
      const chosen = this.#chosen;
      const isOn = boat.upgrades.includes(chosen);
      const owned = itemsIn(store, 'bag').find(([, { def }]) => def === UPGRADE_ITEM[chosen])?.[0];
      const need = NEEDS[chosen];
      const after: BoatState = { ...boat, upgrades: isOn ? boat.upgrades.filter((name) => name !== chosen) : [...boat.upgrades, chosen] };
      const dependants = UPGRADES.filter((name) => NEEDS[name] === chosen && boat.upgrades.includes(name));
      const off = isOn
        ? dependants[0] === undefined ? undefined : say('boat.needs', { x: t(`item.${UPGRADE_ITEM[dependants[0]]}`) })
        : owned === undefined ? say('boat.none') : need !== undefined && !boat.upgrades.includes(need) ? say('boat.needs', { x: t(`item.${UPGRADE_ITEM[need]}`) }) : undefined;
      const fact = (name: Parameters<typeof say>[0], value: (of: BoatState) => string): readonly [string, string, string?] =>
        value(boat) === value(after) ? [say(name), value(boat)] : [say(name), value(boat), value(after)];
      ui.showPanel(
        {
          title: say('boat.title'),
          status: `${say('boat.charge')}: ${String(Math.round(boat.charge))}%`,
          cards: UPGRADES.map((name) => {
            const item = UPGRADE_ITEM[name];
            const hasOne = itemsIn(store, 'bag').some(([, { def }]) => def === item);
            return { id: name, icon: iconOf(item), title: t(`item.${item}`), note: t(`item.${item}.d`), isOn: name === chosen, value: boat.upgrades.includes(name) ? say('body.applied') : hasOne ? '✓' : '' };
          }),
          facts: [
            fact('boat.speed', (of) => `${speedOf(of).toFixed(1)} m/s`), fact('boat.range', (of) => `${String(Math.round((rangeOf(of) * speedOf(of)) / 100) / 10)} km`),
            fact('boat.cargo', (of) => String(cargoOf(of))), fact('boat.bump', (of) => `${String(Math.round((1 - bumpOf(of).keeps) * 100))}%`),
          ],
          buttons: [{ id: 'toggle', label: say(isOn ? 'boat.remove' : 'boat.install'), tone: 'main', off }, { id: 'close', label: say('hud.close') }],
        },
        {
          pick: (id) => {
            this.#chosen = id as Upgrade;
            show();
          },
          press: (id) => {
            if (id === 'close') {
              ui.hidePanel();
              stage.end();
              return;
            }
            if (isOn) {
              const fitted = Object.entries(store.all).find(([, { at }]) => at.in === 'boat' && at.slot === chosen)?.[0];
              if (fitted !== undefined) {
                moveItem(store, fitted, { in: 'bag' });
              }
              boat.upgrades = boat.upgrades.filter((name) => name !== chosen);
            } else if (owned !== undefined) {
              moveItem(store, owned, { in: 'boat', slot: chosen });
              boat.upgrades = UPGRADES.filter((name) => name === chosen || boat.upgrades.includes(name));
            }
            this.#dress();
            ui.refresh();
            save();
            show();
          },
        },
      );
    };
    show();
    const { x, z } = this.#motion;
    look(this.#world, [new Vector3(x - 2.8, 0, z), new Vector3(x + 2.8, 0, z), new Vector3(x, 1, z)], undefined, ui.panelArea(), 5);
  }

  #dress(): void {
    const { props } = this.#world.stage;
    for (const name of UPGRADES) {
      const isOn = this.state.upgrades.includes(name);
      const shown = this.#gear.get(name);
      if (isOn && shown === undefined) {
        const { props: parts } = MOUNTS[name];
        const pieces = [props.make(...parts), ...(name === 'hull' ? [props.make(...parts)] : [])];
        this.#gear.set(name, pieces);
      } else if (!isOn && shown !== undefined) {
        for (const prop of shown) {
          props.drop(prop);
        }
        this.#gear.delete(name);
      }
    }
  }

  /** Miejsce do zapisu, gdy Pix jest na wodzie: pomost, żeby uszkodzony zapis nie zostawił go na dnie. */
  get savedSpot(): { x: number; z: number; yaw: number } | undefined {
    return this.#isAboard || this.#isBusy ? { x: this.#boat.plan.x - 0.9, z: this.#boat.plan.z - 3, yaw: 0 } : undefined;
  }

  update(dt: number): void {
    const { state } = this;
    if (state.mooring === 'pier') {
      state.charge = Math.min(100, state.charge + dt * 4);
    }
    if (!this.#isAboard) {
      const spot = this.#items[0]?.x === this.#boat.place.x && this.#items[0].z === this.#boat.place.z ? undefined : this.#boarding();
      if (spot !== undefined) {
        const { x, z } = this.#boat.place;
        for (const [index, item] of this.#items.entries()) {
          // Wsiada się na środku, a ulepszenia ogląda przy rufie.
          Object.assign(item, index === 0 ? { x, z, approach: spot } : { ...hullPoint(this.#motion, 0, -2.6), approach: spot });
        }
      }
    }
    const { node } = this.#boat;
    const isSeen = node?.isEnabled() === true;
    const isStrong = state.upgrades.includes('motor');
    const place = (prop: Prop, at: readonly [number, number, number], yaw: number, size: number): void => {
      prop.isShown = isSeen;
      if (isSeen) {
        prop.node.scaling.setAll(size);
        prop.put({ position: this.point(...at), rotation: node.absoluteRotationQuaternion.multiply(Quaternion.RotationYawPitchRoll(yaw, 0, 0)) });
        const screw = prop.part('lodz_sruba');
        if (screw !== undefined) {
          screw.rotation.z += dt * this.#motion.speed * 9;
        }
      }
    };
    for (const prop of this.#base) {
      place(prop, MOUNTS.motor.at, this.#motion.spin * 0.35, 0.8);
      prop.isShown = isSeen && !isStrong;
    }
    for (const [name, pieces] of this.#gear) {
      const { at, yaw, size } = MOUNTS[name];
      pieces.forEach((prop, index) => {
        place(prop, name === 'hull' ? [index === 0 ? 1.12 : -1.12, at[1], at[2]] : at, name === 'motor' ? this.#motion.spin * 0.35 : yaw, size);
        if (name === 'hull') {
          prop.node.scaling.set(1, 1, 3.2);
        }
      });
    }
  }

  /** Latarnia i reflektor płyną z łódką. Reflektor świeci tylko z ulepszeniem i prądem. */
  shine(lantern: Lamp, beam: Lamp & { power: number }): void {
    const { state } = this;
    const isOn = state.upgrades.includes('light') && this.#isLampOn && this.#isAboard && state.charge > 0;
    beam.power = isOn ? this.#world.climate.sky.nightFactor : 0;
    const { x, z } = hullPoint(this.#motion, 0, 5.5);
    beam.at = [x, WATER_LEVEL + 1.4, z];
    const { plan } = this.#boat;
    const at = plan.points.find(({ kind }) => kind === 'lamp')?.at;
    if (at !== undefined) {
      const yaw = (plan.yaw * Math.PI) / 180;
      const [dx, dz] = [at[0] - plan.x, at[2] - plan.z];
      const spot = hullPoint(this.#motion, dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw));
      lantern.at = [spot.x, at[1], spot.z];
    }
  }
}
