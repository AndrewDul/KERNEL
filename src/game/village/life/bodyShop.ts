import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { t } from '../../../i18n/index.js';
import { say, type PanelView } from '../../../ui/villagePanel.js';
import { OwnEyes } from '../../animation/ownEyes.js';
import { during, ease, mix, stepTo, type Script } from '../../animation/script.js';
import { before, facing, hop, reach, release, type Grip, type ItemPose } from '../../home/gestures.js';
import type { ItemId } from '../../items/defs.js';
import { consume, countOf, createItem, itemsIn, moveItem } from '../../items/store.js';
import type { PixBody } from '../../pixBody.js';
import type { Interior } from '../interiors.js';
import { BODY_SLOTS, PAINTS, VARIANTS, variantOf, type BodySlot, type BodyState } from './bodyState.js';
import { iconOf } from './merchant.js';
import { MOODS, type Mood } from './moments.js';
import type { Prop } from './props.js';
import { hasRoomFor } from './shopState.js';
import { distance } from './stage.js';
import { look, type LifeWorld } from './world.js';

type Needs = readonly (readonly [ItemId, number])[];
/** Wydruki. Tułów i głowa wymagają schematu ciała. Wartości robocze. */
export const PRINTS: readonly { item: ItemId; needs: Needs; isLocked: boolean }[] = [
  { item: 'bodyArmGrip', needs: [['printResin', 2], ['servo', 1]], isLocked: false },
  { item: 'bodyLegTrail', needs: [['printResin', 3], ['servo', 1]], isLocked: false },
  { item: 'bodyTorsoCargo', needs: [['printResin', 4], ['controlBoard', 1]], isLocked: true },
  { item: 'bodyHeadScout', needs: [['printResin', 4], ['robotSensor', 1]], isLocked: true },
];
export const PRINT_TIME = 45_000;
/** Wydajny pakiet: osiem ogniw, sterownik, moduł zasilania i dwa przewody. */
export const PACK_NEEDS: Needs = [['cell', 8], ['bms', 1], ['powerModule', 1], ['cables', 2]];
/** Wymiary ramienia serwisowego z tools/village/gear.py. */
const ARM = { base: 1.03, upper: 0.78, fore: 0.72, grip: 0.2 } as const;
const SEAT = 0.585;

/** Pracownia: fotel z ramionami, drukarka, lakiernia, skaner, lustro, podnośnik, projekty i stół montażowy. */
export class BodyShop {
  readonly interior: Interior;
  /** Miny przed lustrem. Podłącza je VillageLife. */
  feel: ((mood: Mood) => Promise<void>) | undefined;
  readonly #world: LifeWorld;
  readonly #body: PixBody;
  /** Podgląd nie rusza zatwierdzonego stanu. */
  #draft: BodyState;
  #slot: BodySlot = 'head';
  #time = 0;
  #lift = 0;
  #liftGoal = 0;
  #ring = 0;
  #print: Prop | undefined;
  #mirror: { target: RenderTargetTexture; camera: TargetCamera; plane: Mesh } | undefined;
  #arms: { a: Vector3; b: Vector3 };
  #nozzle = 0;

  constructor(world: LifeWorld, body: PixBody) {
    this.#world = world;
    this.#body = body;
    // Założona część ma dokładnie jeden wpis w magazynie. Przerwany zapis uzupełnia brakujący.
    const { store } = world.state.bin;
    for (const slot of BODY_SLOTS) {
      const { item } = variantOf(world.life.body, slot);
      if (item !== undefined && !itemsIn(store, 'pix').some(([, { def }]) => def === item)) {
        createItem(store, item, { in: 'pix' });
      }
    }
    this.#draft = { ...world.life.body };
    this.interior = world.interiors.of('budynek-W');
    this.#arms = { a: this.#rest(-1), b: this.#rest(1) };
    const add = (id: string, use: string, name: 'object.chair' | 'object.printer3d' | 'object.designer' | 'object.booth' | 'object.scanner' | 'object.mirror' | 'object.lift' | 'object.testFloor' | 'object.workbench2', label: () => Parameters<typeof t>[0] | undefined, perform: () => void): void => {
      const spot = this.interior.plan.use(use);
      world.interactions.add({
        id, kind: 'other', subject: { id, name }, x: spot.x + Math.sin(spot.yaw) * 0.8, y: spot.y + 0.9, z: spot.z + Math.cos(spot.yaw) * 0.8, pickRadius: 0.8, reach: 1.5, approach: spot,
        label: () => (world.stage.isBusy || !this.interior.isShown ? undefined : label()),
        perform,
      });
    };
    add('pracownia fotel', 'fotel', 'object.chair', () => 'prompt.modify', () => void this.#sit());
    add('pracownia lakier', 'lakiernia', 'object.booth', () => 'prompt.paint', () => void this.#paint());
    add('pracownia druk', 'drukarka', 'object.printer3d', () => (this.#isPrinted ? 'print.take' : 'prompt.printPart'), () => {
      this.#openPrinter();
    });
    add('pracownia projekt', 'projekt', 'object.designer', () => 'prompt.design', () => {
      this.#openDesigns();
    });
    add('pracownia stół', 'stol', 'object.workbench2', () => (this.#canBuildPack ? 'prompt.assemble' : undefined), () => void this.#assemble());
    add('pracownia skaner', 'skaner', 'object.scanner', () => 'prompt.scanBody', () => void this.#scan());
    add('pracownia lustro', 'lustro', 'object.mirror', () => 'prompt.look', () => {
      this.#look();
    });
    add('pracownia podnośnik', 'podnosnik', 'object.lift', () => (this.#liftGoal === 0 ? 'prompt.raise' : 'prompt.lower'), () => {
      this.#liftGoal = this.#liftGoal === 0 ? 1 : 0;
    });
    add('pracownia próba', 'proba', 'object.testFloor', () => 'prompt.tryBody', () => void this.#test());
  }

  #point(x: number, y: number, z: number): Vector3 {
    const at = this.interior.plan.place([x, y, z]);
    return new Vector3(at.x, at.y, at.z);
  }

  /** Ramię złożone nad fotelem. */
  #rest(side: 1 | -1): Vector3 {
    return this.#point(-1.6 + side * 1.05, 2.15, -3.75);
  }

  // --- magazyn ---
  #has(needs: Needs): boolean {
    const { store } = this.#world.state.bin;
    return needs.every(([def, n]) => countOf(store, [def], 'bag').ready + countOf(store, [def], 'stash').ready >= n);
  }

  #list(needs: Needs): string {
    const { store } = this.#world.state.bin;
    return needs.map(([def, n]) => `${t(`item.${def}`)} ${String(countOf(store, [def], 'bag').ready + countOf(store, [def], 'stash').ready)}/${String(n)}`).join(', ');
  }

  #owned(item: ItemId | undefined): string | undefined {
    return item === undefined ? undefined : itemsIn(this.#world.state.bin.store, 'bag').find(([, { def }]) => def === item)?.[0];
  }

  // --- fotel ---
  async #sit(): Promise<void> {
    const { stage } = this.#world;
    if (!stage.begin('fotel')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor } = stage;
    const { puppet } = actor;
    const seat = this.#point(-1.6, 0, -2.98);
    const yaw = this.interior.plan.origin.yaw;
    const lift = SEAT - actor.body.seatBase * actor.body.size;
    await stage.play((function* (): Script {
      yield* stepTo(puppet, { x: puppet.walker.x + (seat.x - puppet.walker.x) * 0.3, z: puppet.walker.z + (seat.z - puppet.walker.z) * 0.3 }, yaw, actor.body.walkSpeed);
      const from = { x: puppet.walker.x, z: puppet.walker.z };
      yield* hop(actor, 1, 0.14, (share) => {
        puppet.walker.x = mix(from.x, seat.x, share);
        puppet.walker.z = mix(from.z, seat.z, share);
        puppet.lift = mix(0, lift, share);
        puppet.pose.sit = share;
      });
      yield* during(0.4, (share) => {
        puppet.pose.recline = 0.14 * ease(share);
      });
    })());
    this.#draft = { ...this.#world.life.body };
    this.#open();
  }

  #frame(): void {
    const { ui, stage } = this.#world;
    const { x, y, z } = stage.puppet.walker;
    look(this.#world, [new Vector3(x, y, z), new Vector3(x, y + 2.35, z), this.#point(-2.5, 0.4, -2.6), this.#point(-0.7, 0.4, -2.6)], { yaw: this.interior.plan.origin.yaw + 0.4, pitch: 0.36 }, ui.panelArea(), 2.6);
  }

  #facts(): PanelView['facts'] {
    const { body } = this.#world.life;
    const sum = (state: BodyState, key: 'speed' | 'reach'): number => BODY_SLOTS.reduce((all, slot) => all + (variantOf(state, slot)[key] ?? 0), 0);
    const height = (state: BodyState): string => `${(1.73 + (variantOf(state, 'legs').length - 1) * 0.524).toFixed(2)} m`;
    const speed = (state: BodyState): string => `${String(Math.round((1 + sum(state, 'speed')) * 100))}%`;
    const reached = (state: BodyState): string => `${(0.58 + sum(state, 'reach')).toFixed(2)} m`;
    const pair = (name: string, value: (state: BodyState) => string): readonly [string, string, string?] =>
      value(body) === value(this.#draft) ? [name, value(body)] : [name, value(body), value(this.#draft)];
    return [pair(say('body.height'), height), pair(say('body.speed'), speed), pair(say('body.reach'), reached)];
  }

  #open(): void {
    const { ui, life } = this.#world;
    const slot = this.#slot;
    const chosen = variantOf(this.#draft, slot);
    const isApplied = life.body[slot] === chosen.id;
    const isMissing = !isApplied && chosen.item !== undefined && this.#owned(chosen.item) === undefined;
    ui.showPanel(
      {
        title: say('body.title'),
        status: say('body.preview'),
        tabs: BODY_SLOTS.map((id) => ({ id, label: say(`body.${id}`) })),
        tab: slot,
        cards: VARIANTS.filter((variant) => variant.slot === slot).map((variant) => ({
          id: variant.id,
          title: variant.item === undefined ? say('body.original') : t(`item.${variant.item}`),
          ...(variant.item === undefined ? {} : { icon: iconOf(variant.item) }),
          note: variant.item === undefined || life.body[slot] === variant.id || this.#owned(variant.item) !== undefined ? '' : say('body.missing'),
          value: life.body[slot] === variant.id ? say('body.applied') : '',
          isOn: chosen.id === variant.id,
        })),
        facts: this.#facts() ?? [],
        note: chosen.item === undefined ? say('body.plug') : t(`item.${chosen.item}.d`),
        buttons: [
          { id: 'apply', label: say('body.apply'), tone: 'main', off: isApplied ? say('body.applied') : isMissing ? say('body.missing') : undefined },
          { id: 'close', label: say('inn.stand') },
        ],
      },
      {
        pick: (id) => {
          this.#draft = { ...life.body, [slot]: id };
          void this.#body.apply(this.#draft);
          this.#open();
        },
        tab: (id) => {
          this.#slot = id as BodySlot;
          this.#draft = { ...life.body };
          void this.#body.apply(this.#draft);
          this.#open();
        },
        press: (id) => {
          if (this.#world.stage.director.isActive) {
            return;
          }
          if (id === 'apply') {
            void this.#swap(slot, chosen.id);
          } else {
            void this.#stand();
          }
        },
      },
    );
    this.#frame();
  }

  /** Zatwierdza wymianę w jednym kroku: nowa część z plecaka na ciało, a zdjęta z powrotem do plecaka. */
  commit(slot: BodySlot, id: string): boolean {
    const { life, state } = this.#world;
    const { store } = state.bin;
    const next = VARIANTS.find((variant) => variant.id === id && variant.slot === slot);
    if (next === undefined || life.body[slot] === id) {
      return false;
    }
    const uid = this.#owned(next.item);
    if (next.item !== undefined && uid === undefined) {
      return false;
    }
    const old = variantOf(life.body, slot);
    if (uid !== undefined) {
      moveItem(store, uid, { in: 'pix' });
    }
    if (old.item !== undefined) {
      const worn = itemsIn(store, 'pix').find(([, { def }]) => def === old.item)?.[0];
      if (worn !== undefined) {
        // Pełny plecak: część trafia do schowka, więc nigdy nie ginie.
        moveItem(store, worn, { in: hasRoomFor(store, old.item) ? 'bag' : 'stash' });
      }
    }
    life.body = { ...life.body, [slot]: id };
    return true;
  }

  async #swap(slot: BodySlot, id: string): Promise<void> {
    const { stage, ui, life, save } = this.#world;
    ui.hidePanel();
    await this.#body.apply(life.body);
    const { body } = life;
    const next = { ...body, [slot]: id };
    // Pliki nowych części są już wczytane, zanim ramiona ruszą.
    await this.#body.apply(next);
    await this.#body.apply(body);
    await stage.play(this.#operate(slot, () => {
      if (this.commit(slot, id)) {
        save();
      }
      void this.#body.apply(life.body);
    }));
    this.fit();
    this.#draft = { ...life.body };
    const { item } = variantOf(life.body, slot);
    ui.toast('body.done', 'reward', { x: item === undefined ? say('body.original') : t(`item.${item}`) });
    ui.refresh();
    this.#open();
  }

  /** Ramiona podtrzymują moduł, odpinają go, odnoszą nad stojak, wracają z nowym i osadzają go. */
  *#operate(slot: BodySlot, swap: () => void): Script {
    const { stage } = this.#world;
    const parts = stage.pix.parts;
    const names = slot === 'head' ? (['head'] as const) : slot === 'arms' ? (['leftArm', 'rightArm'] as const) : slot === 'legs' ? (['leftLeg', 'rightLeg'] as const) : ([] as const);
    const from = { a: this.#arms.a.clone(), b: this.#arms.b.clone() };
    const chest = this.#point(-1.6, 1.25, -3.05);
    const hold = (side: 1 | -1): Vector3 => {
      if (names.length === 2) {
        const part = parts?.get(names[side === 1 ? 0 : 1]);
        return (part?.natural.position.clone() ?? chest).add(this.#point(side * 0.16, 0.1, 0).subtract(this.#point(0, 0, 0)));
      }
      const middle = slot === 'head' ? (parts?.get('head').natural.position.add(new Vector3(0, 0.36, 0)) ?? chest) : chest;
      return middle.add(this.#point(side * 0.44, 0, -0.06).subtract(this.#point(0, 0, 0)));
    };
    const grab = { a: hold(-1), b: hold(1) };
    yield* during(1.3, (share) => {
      this.#arms.a.copyFrom(Vector3.Lerp(from.a, grab.a, ease(share)));
      this.#arms.b.copyFrom(Vector3.Lerp(from.b, grab.b, ease(share)));
    });
    yield* during(0.4);
    const rack = this.interior.plan.spot('rack', { head: 'glowy', torso: 'tulowie', arms: 'ramiona', legs: 'nogi' }[slot]);
    const shift = new Vector3(rack.x, 0, rack.z).subtract(new Vector3(chest.x, 0, chest.z)).scaleInPlace(0.42).addInPlaceFromFloats(0, 0.55, 0);
    const starts = names.map((name) => parts?.get(name).natural);
    const bases = starts.map((natural) => ({ position: natural?.position.clone() ?? chest, rotation: natural?.rotation.clone() ?? Quaternion.Identity() }));
    /** `away` 0 to część na swoim miejscu, 1 to nad stojakiem. */
    const carry = (away: number): void => {
      const lift = Math.min(1, away * 4);
      const go = Math.max(0, away - 0.25) / 0.75;
      const move = new Vector3(shift.x * go, Math.min(shift.y, 0.4) * lift + (shift.y - 0.4) * go, shift.z * go);
      if (slot === 'legs' || slot === 'arms') {
        // Kończyny schodzą na boki, żeby nie przejść przez fotel.
        move.y *= slot === 'legs' ? 0.35 : 0.7;
      }
      names.forEach((name, index) => {
        const part = parts?.get(name);
        const base = bases[index];
        if (part !== undefined && base !== undefined) {
          const side = names.length === 1 ? 0 : index === 0 ? 1 : -1;
          const aside = this.#point(side * 0.34 * lift, 0, 0).subtract(this.#point(0, 0, 0));
          part.place.position.copyFrom(base.position).addInPlace(move).addInPlace(aside);
          part.place.rotation.copyFrom(base.rotation);
          part.apart = away > 0 ? 1 : 0;
        }
      });
      for (const [key, side] of [['a', -1], ['b', 1]] as const) {
        const aside = names.length === 2 ? this.#point(side * 0.34 * lift, 0, 0).subtract(this.#point(0, 0, 0)) : Vector3.Zero();
        this.#arms[key].copyFrom(grab[key]).addInPlace(move).addInPlace(aside);
      }
    };
    const travel = slot === 'torso' ? 0.12 : 1;
    yield* during(1.7, (share) => {
      carry(travel * ease(share));
    });
    yield* during(0.35);
    swap();
    yield* during(0.6);
    yield* during(1.8, (share) => {
      carry(travel * (1 - ease(share)));
    });
    for (const name of names) {
      const part = parts?.get(name);
      if (part !== undefined) {
        part.apart = 0;
      }
    }
    yield* during(0.45);
    yield* during(1.1, (share) => {
      this.#arms.a.copyFrom(Vector3.Lerp(grab.a, this.#rest(-1), ease(share)));
      this.#arms.b.copyFrom(Vector3.Lerp(grab.b, this.#rest(1), ease(share)));
    });
  }

  /** Dopasowuje zasięg rąk, wysokość bioder i krok do obecnych części. */
  fit(): void {
    const { stage, life } = this.#world;
    const legs = variantOf(life.body, 'legs').length;
    const arms = variantOf(life.body, 'arms').length;
    const rise = (legs - 1) * 0.262;
    Object.assign(stage.actor.body, { shoulderY: 0.448 + rise, hips: 0.326 + rise, waist: 0.362 + rise, seatBase: 0.27 + rise, arm: 0.195 * arms });
  }

  /** Mnożnik prędkości chodu z obecnymi nogami. */
  get pace(): number {
    return 1 + (variantOf(this.#world.life.body, 'legs').speed ?? 0);
  }

  async #stand(): Promise<void> {
    const { stage, ui, life } = this.#world;
    ui.hidePanel();
    await this.#body.apply(life.body);
    const { actor } = stage;
    const { puppet } = actor;
    const goal = this.interior.plan.use('fotel');
    const from = { x: puppet.walker.x, z: puppet.walker.z, lift: puppet.lift };
    await stage.play((function* (): Script {
      yield* during(0.35, (share) => {
        puppet.pose.recline = 0.14 * (1 - ease(share));
      });
      yield* hop(actor, 0.95, 0.12, (share) => {
        puppet.walker.x = mix(from.x, from.x + (goal.x - from.x) * 0.62, share);
        puppet.walker.z = mix(from.z, from.z + (goal.z - from.z) * 0.62, share);
        puppet.lift = mix(from.lift, 0, share);
        puppet.pose.sit = 1 - share;
      });
      puppet.lift = 0;
      yield* stepTo(puppet, goal, puppet.walker.yaw, actor.body.walkSpeed);
    })());
    stage.end();
    this.#world.save();
  }

  // --- lakiernia ---
  async #paint(): Promise<void> {
    const { stage, ui, life } = this.#world;
    if (!stage.begin('lakier')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor } = stage;
    const disc = this.interior.plan.spot('booth', 'obrotnica');
    const { puppet } = actor;
    const from = { x: puppet.walker.x, z: puppet.walker.z };
    await stage.play((function* (): Script {
      yield* hop(actor, 0.95, 0.12, (share) => {
        puppet.walker.x = mix(from.x, disc.x, share);
        puppet.walker.z = mix(from.z, disc.z, share);
        puppet.lift = mix(0, 0.165, share);
      });
      yield* stepTo(puppet, disc, disc.yaw, 0.6);
    })());
    let draft = life.body.paint;
    const show = (): void => {
      ui.showPanel(
        {
          title: say('paint.title'),
          status: say('body.preview'),
          cards: PAINTS.map(({ id }) => ({ id, title: say(`paint.${id}`), isOn: id === draft, value: id === life.body.paint ? say('body.applied') : '' })),
          buttons: [
            { id: 'apply', label: say('paint.apply'), tone: 'main', off: draft === life.body.paint ? say('body.applied') : undefined },
            { id: 'close', label: say('hud.close') },
          ],
        },
        {
          pick: (id) => {
            draft = id as typeof draft;
            void this.#body.apply({ ...life.body, paint: draft });
            show();
          },
          turn: (dx) => {
            puppet.walker.yaw += dx * 2;
          },
          press: (id) => {
            if (stage.director.isActive) {
              return;
            }
            if (id === 'apply') {
              void this.#spray(draft).then(show);
            } else {
              ui.hidePanel();
              void this.#body.apply(life.body);
              const goal = this.interior.plan.use('lakiernia');
              const start = { x: puppet.walker.x, z: puppet.walker.z };
              void stage.play((function* (): Script {
                yield* hop(actor, 0.95, 0.12, (share) => {
                  puppet.walker.x = mix(start.x, goal.x, share);
                  puppet.walker.z = mix(start.z, goal.z, share);
                  puppet.lift = mix(0.165, 0, share);
                });
              })()).then(() => {
                stage.end();
                this.#world.save();
              });
            }
          },
        },
      );
      look(this.#world, [this.#point(3.0, 0.1, -5.6), this.#point(4.5, 2.2, -5.6)], { yaw: this.interior.plan.origin.yaw - 0.2, pitch: 0.3 }, ui.panelArea(), 2.6);
    };
    show();
  }

  /** Dysza jeździ po szynie, a Pix obraca się na tarczy. Kolor zmienia się dopiero w trakcie natrysku. */
  async #spray(paint: BodyState['paint']): Promise<void> {
    const { stage, life, save } = this.#world;
    const { puppet } = stage;
    void this.#body.apply(life.body);
    const start = puppet.walker.yaw;
    let isDone = false;
    await stage.play(during(3.6, (share) => {
      puppet.walker.yaw = start + ease(share) * 2 * Math.PI;
      this.#nozzle = Math.sin(share * 12) * 0.8;
      if (share > 0.5 && !isDone) {
        isDone = true;
        life.body = { ...life.body, paint };
        void this.#body.apply(life.body);
      }
    }));
    this.#nozzle = 0;
    save();
  }

  // --- drukarka ---
  get #isPrinted(): boolean {
    const { print } = this.#world.life;
    return print !== undefined && Date.now() >= print.readyAt;
  }

  #openPrinter(): void {
    const { stage, ui, life, state, save } = this.#world;
    if (this.#isPrinted && life.print !== undefined) {
      const { item } = life.print;
      if (!hasRoomFor(state.bin.store, item)) {
        ui.toast('shop.noRoom');
        return;
      }
      life.print = undefined;
      createItem(state.bin.store, item, { in: 'bag' });
      ui.toast('print.done', 'reward', { x: t(`item.${item}`) });
      ui.refresh();
      save();
      void this.#pickUp();
      return;
    }
    let chosen = 0;
    let wait = 1;
    const isOpen = stage.begin('drukarka', (dt) => {
      wait -= dt;
      if (wait <= 0 && life.print !== undefined) {
        wait = 1;
        show();
      }
    });
    if (!isOpen) {
      return;
    }
    const show = (): void => {
      const print = PRINTS[chosen];
      const isLocked = print?.isLocked === true && !state.bin.knowsBody;
      ui.showPanel(
        {
          title: say('print.title'),
          ...(life.print === undefined ? {} : { status: `${say('print.busy')}: ${t(`item.${life.print.item}`)} ${String(Math.max(0, Math.ceil((life.print.readyAt - Date.now()) / 1000)))} s` }),
          cards: PRINTS.map(({ item, needs, isLocked: locked }, index) => ({
            id: String(index), icon: iconOf(item), title: t(`item.${item}`), isOn: index === chosen, note: this.#list(needs),
            ...(locked && !state.bin.knowsBody ? { off: say('print.locked') } : {}),
          })),
          note: print === undefined ? '' : t(`item.${print.item}.d`),
          buttons: [
            { id: 'print', label: say(this.#isPrinted ? 'print.take' : 'print.start'), tone: 'main', off: this.#isPrinted ? undefined : life.print !== undefined ? say('print.busy') : isLocked ? say('print.locked') : print === undefined || !this.#has(print.needs) ? say('design.missing') : undefined },
            { id: 'close', label: say('hud.close') },
          ],
        },
        {
          pick: (id) => {
            chosen = Number(id);
            show();
          },
          press: (id) => {
            if (id === 'print' && this.#isPrinted) {
              ui.hidePanel();
              stage.end();
              this.#openPrinter();
            } else if (id === 'print' && print !== undefined && life.print === undefined && this.#has(print.needs)) {
              for (const [def, n] of print.needs) {
                consume(state.bin.store, [def], n);
              }
              life.print = { item: print.item, readyAt: Date.now() + PRINT_TIME };
              ui.refresh();
              save();
              show();
            } else if (id === 'close') {
              ui.hidePanel();
              stage.end();
            }
          },
        },
      );
    };
    show();
    look(this.#world, [this.#point(-5.6, 0.2, -1.4), this.#point(-4.5, 1.8, -2.6), new Vector3(stage.puppet.walker.x, stage.puppet.walker.y + 1.9, stage.puppet.walker.z)], { yaw: this.interior.plan.origin.yaw + 0.9, pitch: 0.45 }, ui.panelArea(), 2.4);
  }

  async #pickUp(): Promise<void> {
    const { stage } = this.#world;
    if (!stage.begin('odbiór')) {
      return;
    }
    const { actor } = stage;
    const at = this.#point(-5.09 + 0.2, 0.86, -2.0);
    const { walker } = actor.puppet;
    const back = { x: walker.x, z: walker.z };
    const far = Math.hypot(at.x - walker.x, at.z - walker.z);
    const step = Math.max(0, far - 0.62) / far;
    const close = { x: walker.x + (at.x - walker.x) * step, z: walker.z + (at.z - walker.z) * step };
    await stage.play((function* (): Script {
      yield* stepTo(actor.puppet, close, Math.atan2(at.x - walker.x, at.z - walker.z), 0.9);
      yield* reach(actor, 'right', 0.6, () => ({ point: at, fingers: facing(actor.puppet, 0, -0.4, 1), thumb: facing(actor.puppet, 0.9, 0.2, 0), curl: 0.6 }));
      yield* during(0.3);
      yield* release(actor, 0.5);
      yield* stepTo(actor.puppet, back, walker.yaw, 0.9);
    })());
    stage.end();
  }

  // --- projekty i stół ---
  get #canBuildPack(): boolean {
    const { life, state } = this.#world;
    return life.knowsPack && !this.#hasPack && this.#has(PACK_NEEDS) && !state.arc.vault.isFree;
  }

  get #hasPack(): boolean {
    return Object.values(this.#world.state.bin.store.all).some(({ def }) => def === 'strongPack');
  }

  #openDesigns(): void {
    const { stage, ui, life } = this.#world;
    if (!stage.begin('projekt')) {
      return;
    }
    const isKnown = life.knowsPack;
    ui.showPanel(
      {
        title: say('design.title'),
        cards: [
          { id: 'pack', title: say('design.pack'), icon: 'items/strongPack.webp', isOn: isKnown, note: isKnown ? this.#list(PACK_NEEDS) : say('design.unknown'), value: this.#hasPack ? say('design.built') : '' },
          ...PRINTS.map(({ item, needs, isLocked }) => ({ id: item, icon: iconOf(item), title: t(`item.${item}`), note: isLocked && !this.#world.state.bin.knowsBody ? say('print.locked') : this.#list(needs) })),
        ],
        facts: isKnown ? [[say('shop.fits'), 'VAULT-07'], [say('shop.condition'), '100%']] : [],
        note: isKnown ? say('design.packHint') : say('design.unknown'),
        buttons: [{ id: 'close', label: say('hud.close'), tone: 'main' }],
      },
      {
        pick: () => undefined,
        press: () => {
          ui.hidePanel();
          stage.end();
        },
      },
    );
    look(this.#world, [this.#point(-5.6, 0.9, -5.5), this.#point(-5.3, 1.85, -3.9), new Vector3(stage.puppet.walker.x, stage.puppet.walker.y + 1.9, stage.puppet.walker.z)], { yaw: this.interior.plan.origin.yaw + 1.1, pitch: 0.4 }, ui.panelArea(), 2.2);
  }

  /** Montaż oczami Pixa: widać jego prawdziwe dłonie, ogniwa i obudowę. */
  async #assemble(): Promise<void> {
    const { stage, state, ui, save } = this.#world;
    if (!this.#canBuildPack || !stage.begin('montaż')) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const { actor, props } = stage;
    const { puppet } = actor;
    const eyes = new OwnEyes(stage.pix.meshes);
    const mat = this.interior.plan.spot('bench', 'mata');
    const centre = new Vector3(mat.x, mat.y, mat.z);
    look(this.#world, [centre.add(facing(puppet, 0.5, 0, 0.1).scaleInPlace(0.5)), centre.add(facing(puppet, -0.5, 0, 0.1).scaleInPlace(0.5)), centre.add(new Vector3(0, 0.3, 0))], { yaw: puppet.walker.yaw + Math.PI, pitch: 0.92 }, undefined, 1.15);
    const pack = props.make('pakiet');
    const lid = props.make('modul_bms');
    const cells = Array.from({ length: 2 }, () => props.make('modul_ogniwo'));
    const across = facing(puppet, 1, 0, 0);
    const ahead = facing(puppet, 0, 0, 1);
    const at = (x: number, y: number, z: number): Vector3 => centre.add(across.scale(x)).addInPlace(ahead.scale(z - 0.08)).addInPlaceFromFloats(0, y, 0);
    pack.at(at(0, 0, 0.06), puppet.walker.yaw + Math.PI);
    cells.forEach((cell, k) => {
      cell.at(at(-0.34, 0, -0.02 + k * 0.14), puppet.walker.yaw);
    });
    lid.at(at(0.34, 0, 0.02), puppet.walker.yaw);
    const grip = ({ position }: ItemPose): Grip => ({ point: position.add(new Vector3(0, 0.05, 0)), fingers: facing(puppet, 0, -0.7, 0.7), thumb: facing(puppet, 0, 0.2, -0.4).add(across.scale(0.8)), curl: 0.55 });
    // Podejście kończy się z zapasem na kolizje. Do pracy Pix dosuwa się do krawędzi blatu.
    const back = { x: puppet.walker.x, z: puppet.walker.z };
    const close = centre.subtract(ahead.scale(0.56));
    await stage.play((function* (): Script {
      yield* stepTo(puppet, close, puppet.walker.yaw, 0.8);
      yield* during(0.3);
      eyes.set(true);
      const put = function* (prop: Prop, side: 'left' | 'right', to: Vector3): Script {
        const hand = puppet.pose[side];
        yield* reach(actor, side, 0.5, () => grip(prop.pose));
        const from = prop.pose;
        yield* during(0.9, (share) => {
          const position = Vector3.Lerp(from.position, to, ease(share));
          position.y += Math.sin(Math.PI * share) * 0.14;
          prop.put({ position, rotation: from.rotation });
          hand.point.copyFrom(grip(prop.pose).point);
        });
        yield* during(0.35, (share) => {
          hand.point.copyFrom(grip(prop.pose).point).addInPlaceFromFloats(0, -0.012 * Math.sin(share * Math.PI), 0);
        });
        yield* release(actor, 0.35, [side], true);
      };
      for (const [k, cell] of cells.entries()) {
        yield* put(cell, 'right', at(-0.06 + k * 0.12, 0.2, 0.06));
      }
      yield* put(lid, 'left', at(0, 0.225, 0.06));
      yield* release(actor, 0.4);
      eyes.set(false);
      yield* stepTo(puppet, back, puppet.walker.yaw, 0.8);
    })());
    // Części znikają z plecaka dokładnie wtedy, gdy powstaje pakiet.
    if (this.#has(PACK_NEEDS)) {
      for (const [def, n] of PACK_NEEDS) {
        consume(state.bin.store, [def], n);
      }
      createItem(state.bin.store, 'strongPack', { in: 'bag' });
      ui.toast('toast.packBuilt', 'quest');
      ui.refresh();
    }
    for (const prop of [pack, lid, ...cells]) {
      props.drop(prop);
    }
    stage.end();
    save();
  }

  // --- skaner, lustro, próba ---
  async #scan(): Promise<void> {
    const { stage, ui, life } = this.#world;
    if (!stage.begin('skaner')) {
      return;
    }
    look(this.#world, [this.#point(-3.1, 0, 0.9), this.#point(-1.5, 2.2, 0.9)], undefined, ui.panelArea(), 3);
    await stage.play(during(3.4, (share) => {
      this.#ring = 0.5 - 0.5 * Math.cos(share * 2 * Math.PI);
    }));
    this.#ring = 0;
    ui.showPanel(
      {
        title: say('body.scan'),
        cards: BODY_SLOTS.map((slot) => {
          const { item } = variantOf(life.body, slot);
          return { id: slot, title: say(`body.${slot}`), note: item === undefined ? say('body.original') : t(`item.${item}`), ...(item === undefined ? {} : { icon: iconOf(item) }) };
        }),
        facts: this.#facts() ?? [],
        note: say('body.plug'),
        buttons: [{ id: 'close', label: say('hud.close'), tone: 'main' }],
      },
      {
        pick: () => undefined,
        press: () => {
          ui.hidePanel();
          stage.end();
        },
      },
    );
  }

  #look(): void {
    const { stage, ui } = this.#world;
    if (!stage.begin('lustro')) {
      return;
    }
    ui.openPad({
      press: (id) => {
        const mood = MOODS.find((name) => name === id);
        if (stage.director.isActive) {
          return;
        }
        if (mood === undefined) {
          ui.closePad();
          stage.end();
        } else {
          void this.feel?.(mood);
        }
      },
    });
    ui.pad.show({ title: say('object.mirror'), buttons: [...MOODS.map((id) => ({ id, label: say(`mood.${id}`) })), { id: 'exit', label: say('hud.close'), tone: 'main' }] });
    look(this.#world, [this.#point(-5.5, 0.1, 0.2), this.#point(-5.5, 2.4, 1.8), new Vector3(stage.puppet.walker.x, stage.puppet.walker.y + 1.9, stage.puppet.walker.z)], { yaw: this.interior.plan.origin.yaw + Math.PI / 2 + 0.45, pitch: 0.16 }, ui.pad.area, 2.6);
  }

  /** Próba ciała: rozciąganie, chwyt drążka i wtyczka. */
  async #test(): Promise<void> {
    const { stage } = this.#world;
    if (!stage.begin('próba')) {
      return;
    }
    const { actor } = stage;
    const { puppet } = actor;
    const bar = this.#point(3.72, 0.95, 1.0);
    const spot = this.#point(3.02, 0, 1.0);
    const yaw = this.interior.plan.origin.yaw + Math.PI / 2;
    look(this.#world, [this.#point(1.6, 0, 1.0), this.#point(3.9, 2.5, 1.0)], { yaw: this.interior.plan.origin.yaw + 0.35, pitch: 0.42 }, undefined, 3);
    await stage.play((function* (): Script {
      const up = (side: 1 | -1): Grip => ({ point: before(puppet, 0.32 * side, 1.95, 0.1), fingers: new Vector3(0, 1, 0), thumb: facing(puppet, -side, 0, 0.2), curl: 0.1 });
      yield* reach(actor, 'right', 0.7, () => up(-1), { other: () => up(1), stance: { tilt: 0, push: 0, crouch: 0, lean: 0, twist: 0 } });
      yield* reach(actor, 'left', 0.4, () => up(1), { stance: { tilt: 0, push: 0, crouch: 0, lean: 0, twist: 0 } });
      yield* during(0.8);
      yield* release(actor, 0.6);
      yield* during(1.1, (share) => {
        puppet.pose.crouch = 0.09 * Math.sin(share * Math.PI);
      });
      puppet.pose.crouch = 0;
      yield* stepTo(puppet, spot, yaw, 0.9);
      yield* reach(actor, 'right', 0.6, () => ({ point: bar, fingers: facing(puppet, 0.3, -0.2, 1), thumb: facing(puppet, 0.3, 1, 0), curl: 0.95 }));
      yield* during(0.7, (share) => {
        puppet.pose.twist = 0.2 * Math.sin(share * Math.PI * 2);
      });
      yield* release(actor, 0.5);
    })());
    stage.end();
  }

  // --- ruch maszyn ---
  update(dt: number): void {
    this.#time += dt;
    const { isShown } = this.interior;
    this.#updateMirror(isShown);
    if (!isShown) {
      return;
    }
    this.#lift += Math.sign(this.#liftGoal - this.#lift) * Math.min(Math.abs(this.#liftGoal - this.#lift), dt * 0.35);
    this.interior.move('podnosnik', (mesh, [x, y, z]) => {
      mesh.position.set(x, y + ease(this.#lift) * 1.2, z);
    });
    this.interior.move('skaner', (mesh, [x, y, z]) => {
      mesh.position.set(x, y + this.#ring * 1.65, z);
    });
    this.interior.move('dysza', (mesh, [x, y, z]) => {
      mesh.position.set(x + this.#nozzle, y, z);
    });
    this.#moveArm('ramie_a', -1.6 - 0.85, this.#arms.a);
    this.#moveArm('ramie_b', -1.6 + 0.85, this.#arms.b);
    this.#movePrinter(dt);
  }

  /** Dwuczłonowe ramię: obrót podstawy, bark, łokieć i chwytak skierowany w dół do celu. */
  #moveArm(name: string, x: number, goal: Vector3): void {
    const { x: ox, y: oy, z: oz, yaw } = this.interior.plan.origin;
    const dx = goal.x - ox;
    const dz = goal.z - oz;
    const local = new Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), goal.y - oy, dx * Math.sin(yaw) + dz * Math.cos(yaw));
    const shoulder = new Vector3(x, ARM.base, -4.35);
    const reached = local.subtract(shoulder);
    const flat = Math.hypot(reached.x, reached.z);
    const turn = Math.atan2(reached.x, reached.z);
    const up = reached.y + ARM.grip * 0.6;
    const far = Math.max(0.12, flat - ARM.grip * 0.7);
    const length = Math.min(ARM.upper + ARM.fore - 0.01, Math.max(0.15, Math.hypot(far, up)));
    const slope = Math.atan2(far, up);
    const bend = Math.acos(Math.max(-1, Math.min(1, (ARM.upper ** 2 + length ** 2 - ARM.fore ** 2) / (2 * ARM.upper * length))));
    const first = slope - bend;
    const tip = (angle: number, size: number): Vector3 => new Vector3(Math.sin(turn) * Math.sin(angle) * size, Math.cos(angle) * size, Math.cos(turn) * Math.sin(angle) * size);
    const elbow = shoulder.add(tip(first, ARM.upper));
    const wristGoal = shoulder.add(tip(slope, length));
    const fore = wristGoal.subtract(elbow);
    const second = Math.atan2(Math.sin(turn) * fore.x + Math.cos(turn) * fore.z, fore.y);
    const wrist = elbow.add(tip(second, ARM.fore));
    const hand = reached.subtract(wrist.subtract(shoulder));
    const third = Math.atan2(Math.hypot(hand.x, hand.z), hand.y);
    const set = (part: string, at: Vector3 | undefined, angle: number): void => {
      this.interior.move(part, (mesh, pivot) => {
        mesh.position.set(at?.x ?? pivot[0], at?.y ?? pivot[1], at?.z ?? pivot[2]);
        mesh.rotationQuaternion = Quaternion.RotationYawPitchRoll(turn, angle, 0);
      });
    };
    set(`${name}_0`, undefined, 0);
    set(`${name}_1`, shoulder, first);
    set(`${name}_2`, elbow, second);
    set(`${name}_3`, wrist, third);
  }

  /** Głowica kreśli warstwy, a element na stole rośnie. */
  #movePrinter(dt: number): void {
    const { print } = this.#world.life;
    const share = print === undefined ? 0 : Math.max(0, Math.min(1, 1 - (print.readyAt - Date.now()) / PRINT_TIME));
    const isBusy = print !== undefined && share < 1;
    const height = 0.03 + share * 0.24;
    const x = isBusy ? Math.sin(this.#time * 2.6) * 0.16 : 0;
    const z = isBusy ? Math.sin(this.#time * 0.9) * 0.12 : 0;
    const level = isBusy ? 0.79 + height + 0.16 - 1.2 : 0.2;
    this.interior.move('belka', (mesh, [bx, by, bz]) => {
      mesh.position.y += (by + level - mesh.position.y) * Math.min(1, dt * 4);
      mesh.position.x = bx;
      mesh.position.z = bz;
    });
    this.interior.move('stol', (mesh, [bx, by, bz]) => {
      // Stół jedzie w głąb maszyny, a maszyna stoi bokiem do domu.
      mesh.position.set(bx + z, by, bz);
    });
    this.interior.move('glowica', (mesh, [bx, by, bz]) => {
      mesh.position.y += (by + level - mesh.position.y) * Math.min(1, dt * 4);
      mesh.position.x = bx;
      mesh.position.z = bz - x;
    });
    if (print === undefined) {
      if (this.#print !== undefined) {
        this.#world.stage.props.drop(this.#print);
        this.#print = undefined;
      }
      return;
    }
    const names = { bodyHeadScout: ['cialo_glowa'], bodyTorsoCargo: ['cialo_tulow'], bodyArmGrip: ['cialo_ramie_L'], bodyLegTrail: ['cialo_udo_L'] }[print.item as string] ?? ['modul_bms'];
    this.#print ??= this.#world.stage.props.make(...names);
    this.#print.node.scaling.set(1.5, 1.5 * Math.max(0.04, share), 1.5);
    this.#print.at(this.#point(-5.09 + z, 0.795, -2.0), this.interior.plan.origin.yaw + Math.PI / 2);
    this.#print.isShown = this.interior.isShown;
  }

  /** Lustro rysuje prawdziwą sylwetkę Pixa z drugiej strony tafli. Działa tylko z bliska. */
  #updateMirror(isShown: boolean): void {
    const { scene, stage } = this.#world;
    const isNear = isShown && distance(stage.puppet.walker, this.interior.plan.use('lustro')) < 3.2;
    if (!isNear) {
      if (this.#mirror !== undefined) {
        const { target, camera, plane } = this.#mirror;
        scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(target), 1);
        plane.dispose(false, true);
        target.dispose();
        camera.dispose();
        this.#mirror = undefined;
      }
      return;
    }
    if (this.#mirror === undefined) {
      const target = new RenderTargetTexture('lustro', { width: 384, height: 608 }, scene, false, true, Constants.TEXTURETYPE_HALF_FLOAT);
      const camera = new TargetCamera('lustro', Vector3.Zero(), scene, false);
      camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
      camera.orthoLeft = -0.69;
      camera.orthoRight = 0.69;
      camera.orthoTop = 1.09;
      camera.orthoBottom = -1.09;
      camera.minZ = 0.05;
      camera.maxZ = 4;
      target.activeCamera = camera;
      target.renderList = [];
      target.clearColor = new Color4(0.1, 0.13, 0.15, 1);
      scene.customRenderTargets.push(target);
      const material = new PBRMaterial('lustro', scene);
      material.unlit = true;
      material.albedoTexture = target;
      material.backFaceCulling = false;
      const plane = CreatePlane('lustro', { width: 1.38, height: 2.18 }, scene);
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      plane.material = material;
      plane.isPickable = false;
      plane.position.copyFrom(this.#point(-5.485, 1.25, 1.0));
      plane.rotation.y = this.interior.plan.origin.yaw + Math.PI / 2;
      this.#mirror = { target, camera, plane };
    }
    const { target, camera } = this.#mirror;
    camera.position.copyFrom(this.#point(-5.5, 1.25, 1.0));
    camera.setTarget(this.#point(-3, 1.25, 1.0));
    target.renderList = [...stage.pix.meshes];
  }

  get debug(): { swap: (slot: BodySlot, id: string) => Promise<void>; sit: () => Promise<void>; stand: () => Promise<void>; assemble: () => Promise<void> } {
    return { swap: (slot, id) => this.#swap(slot, id), sit: () => this.#sit(), stand: () => this.#stand(), assemble: () => this.#assemble() };
  }

  dispose(): void {
    this.#updateMirror(false);
  }
}
