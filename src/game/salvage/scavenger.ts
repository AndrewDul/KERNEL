import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Director } from '../animation/director.js';
import { cue } from '../audioEvents.js';
import type { Shot } from '../cameraRig.js';
import type { Interactions, Subject } from '../interactions.js';
import { stepTo } from '../animation/script.js';
import { before } from '../home/gestures.js';
import { handsBusy } from '../items/bag.js';
import type { BinState } from '../items/binState.js';
import { isDeviceKind, ITEM_DEFS, type ItemId } from '../items/defs.js';
import { learnItem } from '../items/knowledge.js';
import { createItem, hasBagRoom, itemsIn, moveItem, removeItem, type Item } from '../items/store.js';
import type { Obstacle, Vec2 } from '../movement.js';
import type { Random } from '../random.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';
import { t, type TextKey } from '../../i18n/index.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { digInHeap, holdCarried, liftItem, lowerItem, pocket, pressItem, type Debris } from './carry.js';
import type { LooseItem, SalvageLibrary } from './library.js';
import { LOOKS } from './looks.js';
import { contentsOf, crateContents, hasContents, spawnJunk } from './loot.js';
import { Wire } from './salvageModel.js';
import { FIXED_FINDS, SEARCH_SPOTS, type SearchSpot } from './spots.js';
import { diagnose } from './work.js';

/** Odległość Pixa od środka rzeczy, po którą się schyla, bez jej połowy grubości. */
const LIFT_GAP = 0.34;
const SHOT = 6.2;
const GRAVITY = 9.8;
/** Kawałki złomu, które Pix rozrzuca podczas szukania. */
const SCRAPS: readonly ItemId[] = ['chips', 'connectors', 'capacitors'];
/** Rzecz na ziemi blokuje przejście tylko tam, gdzie da się ją obejść. */
const PASSAGE = 1.7;

export interface ScavengerWorld {
  scene: Scene;
  state: StoryState;
  library: SalvageLibrary;
  material: Material;
  director: Director;
  interactions: Interactions;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'>;
  run: (action: () => Promise<void>) => void;
  frame: (shot?: Shot) => void;
  floorAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number) => number;
  clearance: (x: number, z: number) => number;
  /** Nowa siatka dostaje cienie i odbicia. */
  register: (meshes: readonly AbstractMesh[]) => void;
  random: Random;
  save: () => void;
  /** Zdarzenia dla zadań: Pix znalazł albo odłożył rzecz. */
  onFind: (def: ItemId, uid: string) => Promise<void>;
  /** Hałas, który mogą usłyszeć Medusy. */
  noise: (at: Vec2, kind: 'dig' | 'heavyDrop') => void;
  lure: { canStart: (uid: string) => boolean; start: (uid: string, loose: LooseItem) => void };
  /** Sprawne radio ma własne czynności. */
  radio: {
    add: (uid: string, at: Vec2, subject: Subject, press: (action: () => void) => void) => void;
    remove: (uid: string) => void;
  };
}

interface Placed {
  uid: string;
  loose: LooseItem;
  obstacle: Obstacle | undefined;
}

interface Sign {
  spot: SearchSpot;
  meshes: AbstractMesh[];
  wire?: Wire;
  light?: StandardMaterial;
  phase: number;
}

/** Szukanie w stertach, rzeczy leżące w świecie i sprzęt, który Pix niesie oburącz. */
export class Scavenger {
  readonly #world: ScavengerWorld;
  readonly #placed = new Map<string, Placed>();
  readonly #loading = new Set<string>();
  readonly #signs: Sign[] = [];
  #debris: Debris[] = [];
  #carried: { uid: string; loose: LooseItem } | undefined;
  #time = 0;
  #walked = 0;
  /** Zmienia się razem z listą przeszkód, więc trasy liczą się od nowa tylko wtedy. */
  obstacles: readonly Obstacle[] = [];

  constructor(world: ScavengerWorld) {
    this.#world = world;
    for (const spot of SEARCH_SPOTS) {
      this.#addSpot(spot);
      void this.#addSign(spot);
    }
    this.#addFixed();
    for (const [uid] of itemsIn(this.#store, 'world')) {
      void this.show(uid);
    }
    const [held] = itemsIn(this.#store, 'hands');
    if (held !== undefined) {
      void this.#take(held[0]);
    }
    world.interactions.add({
      id: 'carried item',
      kind: 'item',
      subject: { id: 'carried item', name: 'prompt.putDown' },
      get x() {
        return world.director.puppet.walker.x;
      },
      get z() {
        return world.director.puppet.walker.z;
      },
      pickRadius: 0,
      reach: 1,
      label: () => (this.#carried === undefined ? undefined : 'prompt.putDown'),
      perform: () => {
        world.run(() => this.putDown());
      },
    });
  }

  get #bin(): BinState {
    return this.#world.state.bin;
  }

  get #store(): BinState['store'] {
    return this.#bin.store;
  }

  get carried(): { uid: string; loose: LooseItem; def: ItemId } | undefined {
    const carried = this.#carried;
    const def = carried === undefined ? undefined : this.#store.all[carried.uid]?.def;
    return carried === undefined || def === undefined ? undefined : { ...carried, def };
  }

  /** Rzeczy na ziemi, które można usłyszeć albo włączyć. */
  placed(uid: string): LooseItem | undefined {
    return this.#placed.get(uid)?.loose;
  }

  update(dt: number, view: ViewArea, speed: number): void {
    this.#time += dt;
    const { director } = this.#world;
    if (this.#carried !== undefined && !director.isActive) {
      this.#walked += speed * dt * 4.2;
      holdCarried(director.puppet, this.#carried.loose, speed > 0.2 ? Math.sin(this.#walked) : 0);
      director.puppet.pose.lean = 0.05 + 0.03 * Math.min(1, speed);
    }
    this.#fall(dt);
    this.#animateSigns(view);
    for (const { uid, loose } of this.#placed.values()) {
      const isSeen = isNearFrame(view, loose.node.position, 1);
      loose.node.setEnabled(isSeen);
      // Pusta skrzynia znika dopiero wtedy, gdy nikt na nią nie patrzy.
      if (!isSeen && this.#store.all[uid]?.isOpen === true) {
        this.forget(uid);
        removeItem(this.#store, uid);
      }
    }
  }

  // Sterty

  #addSpot(spot: SearchSpot): void {
    const { interactions, run, floorAt, state } = this.#world;
    const { x, z, approach, id } = spot;
    interactions.add({
      id: `search ${id}`,
      kind: 'chest',
      subject: { id: `search ${id}`, name: 'name.search' },
      x,
      y: floorAt(approach.x, approach.z) + 0.5,
      z,
      pickRadius: 1,
      reach: 2.6,
      approach: { ...approach, yaw: Math.atan2(x - approach.x, z - approach.z) },
      label: () => (handsBusy(state) || !hasContents(this.#bin, spot) ? undefined : 'prompt.dig'),
      perform: () => {
        run(() => this.#search(spot));
      },
    });
  }

  async #search(spot: SearchSpot): Promise<void> {
    const { director, frame, library, ui, random, floorAt } = this.#world;
    const { puppet } = director;
    const { walker } = puppet;
    const bin = this.#bin;
    const ids = contentsOf(bin, spot, random);
    const isFirst = !bin.loot.includes(spot.id);
    const target = new Vector3(spot.x, floorAt(spot.approach.x, spot.approach.z) + 0.5, spot.z);
    frame({ center: new Vector3((walker.x + spot.x) / 2, walker.y + 0.8, (walker.z + spot.z) / 2), size: SHOT });
    await library.prepare([...ids, ...SCRAPS]);
    const scraps = await Promise.all(SCRAPS.map((def) => library.sample(def)));
    for (const { node, mesh } of scraps) {
      node.setEnabled(false);
      this.#world.register([mesh]);
    }
    let round = 0;
    await director.play(
      digInHeap(puppet, target, (from, side) => {
        const item = scraps[round++ % scraps.length];
        if (item !== undefined) {
          this.toss(item, from, side);
        }
      }),
    );
    this.#world.noise(spot, 'dig');
    // Zapis znaleziska następuje raz, zanim Pix je obejrzy, więc wczytanie gry go nie powiela.
    const uids = ids.map((id) =>
      spawnJunk(bin, id, ITEM_DEFS[id].isBig === true ? { in: 'hands' } : { in: 'tray' }, random, isFirst),
    );
    bin.searched[spot.id] = bin.clock;
    if (isFirst) {
      bin.loot.push(spot.id);
    }
    if (uids.length === 0) {
      ui.toast('toast.nothing');
      await director.play(rise(puppet.pose));
      return;
    }
    for (const uid of uids) {
      await this.#bring(uid, target);
    }
  }

  /** Pokazuje, jak rzecz trafia ze sterty albo z ziemi do plecaka lub do rąk. */
  async #bring(uid: string, from: Vector3): Promise<void> {
    const { director, library, ui, register, onFind } = this.#world;
    const item = this.#store.all[uid];
    if (item === undefined) {
      return;
    }
    const { def } = item;
    const loose = await library.loose(this.#store, uid);
    register([loose.mesh]);
    if (ITEM_DEFS[def].isBig === true) {
      loose.node.position.copyFrom(from).addInPlaceFromFloats(0, -loose.half.y * 0.6, 0);
      loose.node.rotationQuaternion = Quaternion.RotationYawPitchRoll(director.puppet.walker.yaw + 0.3, 0.35, 0.2);
      await director.play(liftItem(director.puppet, loose));
      this.#carried = { uid, loose };
      this.#know(def, 2);
      if (item.isWreck === true) {
        await this.#mournWreck();
      } else {
        ui.toast('toast.found', 'reward', { x: t(`item.${def}`) });
      }
    } else {
      await director.play(pocket(director.puppet, loose, from));
      library.discard(loose);
      this.collect(uid);
      if (item.isWreck === true) {
        await this.#mournWreck();
      }
    }
    await onFind(def, uid);
  }

  async #mournWreck(): Promise<void> {
    const { ui, random } = this.#world;
    ui.toast('toast.wreck');
    const lines: readonly TextKey[] = ['pix.wreck1', 'pix.wreck2', 'pix.wreck3'];
    await ui.say([{ speaker: 'pix', key: lines[Math.floor(random() * lines.length)] ?? 'pix.wreck1' }]);
  }

  /** Chowa rzecz do plecaka, a przy braku miejsca do schowka. */
  collect(uid: string): string {
    const { ui } = this.#world;
    const item = this.#store.all[uid];
    if (item === undefined) {
      return uid;
    }
    const hasRoom = hasBagRoom(this.#store, uid);
    const name = t(`item.${item.def}`);
    const moved = moveItem(this.#store, uid, { in: hasRoom ? 'bag' : 'stash' });
    this.#know(item.def, 1);
    ui.toast(hasRoom ? 'toast.found' : 'toast.bagFullStash', 'reward', { x: name });
    ui.refresh();
    return moved;
  }

  #know(def: ItemId, level: 1 | 2): void {
    learnItem(this.#bin, def, level);
  }

  /** Odrzuca kawałek złomu, który spada obok i po chwili znika. */
  toss(item: LooseItem, from: Vector3, side: number): void {
    const { random, director } = this.#world;
    const { yaw } = director.puppet.walker;
    item.node.setEnabled(true);
    item.node.position.copyFrom(from);
    item.node.rotationQuaternion = Quaternion.RotationYawPitchRoll(random() * 6, random() * 2, 0);
    const out = 1.2 + random() * 0.8;
    this.#debris.push({
      item,
      from,
      // Bok Pixa i trochę w tył, żeby złom nie leciał przez niego ani w kamerę.
      speed: new Vector3(Math.cos(yaw) * side * out, 2.2 + random(), -Math.sin(yaw) * side * out),
      spin: new Vector3(random() * 9 - 4, random() * 9 - 4, random() * 9 - 4),
      age: 0,
    });
  }

  #fall(dt: number): void {
    if (this.#debris.length === 0) {
      return;
    }
    const { floorAt, library } = this.#world;
    this.#debris = this.#debris.filter((piece) => {
      const { item, speed, spin } = piece;
      const { position } = item.node;
      piece.age += dt;
      speed.y -= GRAVITY * dt;
      position.addInPlace(speed.scale(dt));
      const floor = floorAt(position.x, position.z);
      if (position.y < floor) {
        position.y = floor;
        speed.set(speed.x * 0.45, Math.abs(speed.y) > 0.8 ? -speed.y * 0.32 : 0, speed.z * 0.45);
        spin.scaleInPlace(0.45);
      }
      const turn = Quaternion.RotationYawPitchRoll(spin.y * dt, spin.x * dt, spin.z * dt);
      item.node.rotationQuaternion = turn.multiply(item.node.rotationQuaternion ?? Quaternion.Identity());
      const left = 2.6 - piece.age;
      item.node.scaling.setAll(Math.max(0.01, Math.min(1, left / 0.5)));
      if (left > 0) {
        return true;
      }
      library.discard(item);
      return false;
    });
  }

  // Znaki w stertach

  async #addSign(spot: SearchSpot): Promise<void> {
    const { library, scene, material, surfaceAt, floorAt, register } = this.#world;
    const floor = floorAt(spot.approach.x, spot.approach.z);
    const y = Math.min(floor + 1.1, Math.max(floor + 0.3, surfaceAt(spot.x, spot.z)));
    const phase = SEARCH_SPOTS.indexOf(spot) * 1.7;
    const sign: Sign = { spot, meshes: [], phase };
    if (spot.sign === 'corner') {
      const def = spot.first.find((id) => ITEM_DEFS[id].isWhole === true) ?? 'hdd';
      const { node, mesh, half } = await library.sample(def);
      // Ze sterty wystaje sam róg obudowy. Reszta tkwi w złomie.
      node.position.set(spot.x, y - half.y * 0.75, spot.z);
      node.rotationQuaternion = Quaternion.RotationYawPitchRoll(phase, 0.45, 0.5);
      node.scaling.setAll(0.9);
      sign.meshes.push(mesh);
    } else if (spot.sign === 'diode') {
      const light = new StandardMaterial(`sign ${spot.id}`, scene);
      light.disableLighting = true;
      light.emissiveColor = new Color3(0.2, 1.6, 0.8);
      const bulb = CreateSphere(`sign ${spot.id}`, { diameter: 0.075, segments: 10 }, scene);
      const glow = CreateSphere(`sign glow ${spot.id}`, { diameter: 0.3, segments: 10 }, scene);
      const halo = light.clone(`sign glow ${spot.id}`);
      halo.alpha = 0.12;
      halo.alphaMode = Constants.ALPHA_ADD;
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      assign(bulb, light);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      assign(glow, halo);
      for (const mesh of [bulb, glow]) {
        mesh.position.set(spot.x, y + 0.1, spot.z);
        mesh.isPickable = false;
      }
      sign.light = light;
      sign.meshes.push(bulb, glow);
    } else {
      const start = new Vector3(spot.x, y - 0.1, spot.z);
      sign.wire = new Wire(`sign ${spot.id}`, [start.x, start.y, start.z, 0.022, 37], null, material, scene);
      sign.meshes.push(sign.wire.mesh);
    }
    register(sign.meshes.filter(({ name }) => !name.startsWith('sign glow')));
    this.#signs.push(sign);
  }

  #animateSigns(view: ViewArea): void {
    for (const { spot, meshes, wire, light, phase } of this.#signs) {
      const isShown =
        hasContents(this.#bin, spot) &&
        isNearFrame(view, { x: spot.x, y: 0.5, z: spot.z }, 1);
      for (const mesh of meshes) {
        mesh.setEnabled(isShown);
      }
      if (!isShown) {
        continue;
      }
      const time = this.#time + phase;
      if (light !== undefined) {
        // Dwa krótkie, łagodne rozbłyski co kilka sekund.
        const beat = time % 3.2;
        const level = 0.18 + Math.exp(-((beat - 0.4) ** 2) * 40) + 0.7 * Math.exp(-((beat - 0.85) ** 2) * 40);
        light.emissiveColor.set(0.15 * level, 1.5 * level, 0.75 * level);
      }
      if (wire !== undefined) {
        // Kabel drga co jakiś czas, jakby coś pod spodem próbowało się włączyć.
        const twitch = Math.max(0, Math.sin(time * 0.9)) ** 6;
        const { start } = wire;
        const sway = Math.sin(time * 17) * 0.09 * twitch;
        const end = new Vector3(start.x + 0.32 + sway, start.y + 0.3 + 0.12 * twitch, start.z + 0.3 - sway);
        wire.update(end, new Vector3(0.5, -0.6, 0.5).normalize());
      }
    }
  }

  // Rzeczy na ziemi

  #addFixed(): void {
    const { loot } = this.#bin;
    for (const { id, item, x, z } of FIXED_FINDS) {
      if (loot.includes(id)) {
        continue;
      }
      const isThere = Object.values(this.#store.all).some(({ def }) => def === item);
      if (!isThere) {
        spawnJunk(this.#bin, item, { in: 'world', x, z, yaw: 0.6 }, this.#world.random, true);
      }
      loot.push(id);
    }
  }

  /** Pokazuje rzecz, która leży w świecie, i dodaje jej kafelek. */
  async show(uid: string): Promise<void> {
    if (this.#placed.has(uid) || this.#loading.has(uid)) {
      return;
    }
    this.#loading.add(uid);
    try {
      const loose = await this.#world.library.loose(this.#store, uid);
      const at = this.#store.all[uid]?.at;
      if (at?.in !== 'world') {
        this.#world.library.discard(loose);
        return;
      }
      loose.node.position.set(at.x, this.#world.floorAt(at.x, at.z), at.z);
      loose.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), at.yaw);
      this.#world.register([loose.mesh]);
      this.#place(uid, loose, at);
    } catch (error) {
      // Brak jednego modelu nie zatrzymuje gry. Rzecz zostaje w zapisie i pokaże się później.
      console.error(`Nie udało się pokazać rzeczy ${uid}.`, error);
    } finally {
      this.#loading.delete(uid);
    }
  }

  /** Przejmuje model rzeczy, która właśnie spadła, i dodaje jej kafelek. */
  adopt(uid: string, loose: LooseItem): void {
    const at = this.#store.all[uid]?.at;
    if (at?.in === 'world' && !this.#placed.has(uid) && !this.#loading.has(uid)) {
      this.#place(uid, loose, at);
    } else {
      this.#world.library.discard(loose);
    }
  }

  /** Miejsca rzeczy na ziemi, na które nic nie może spaść. */
  get spots(): Vec2[] {
    return [...this.#placed.values()].map(({ loose }) => ({
      x: loose.node.position.x,
      z: loose.node.position.z,
    }));
  }

  #place(uid: string, loose: LooseItem, at: Extract<Item['at'], { in: 'world' }>): void {
    const { interactions, run, state, clearance } = this.#world;
    const { walker } = this.#world.director.puppet;
    const item = this.#store.all[uid];
    if (item === undefined) {
      return;
    }
    const { def } = item;
    const isCrate = def === 'crate';
    const isBig = ITEM_DEFS[def].isBig === true || isCrate;
    const radius = Math.max(loose.half.x, loose.half.z);
    const obstacle =
      isBig && clearance(at.x, at.z) > radius + PASSAGE ? { x: at.x, z: at.z, radius: radius * 0.8 } : undefined;
    this.#placed.set(uid, { uid, loose, obstacle });
    this.#refreshObstacles();
    const gap = (isBig ? loose.half.z + LIFT_GAP : 0.55) + 0.25;
    interactions.add({
      id: `item ${uid}`,
      kind: 'item',
      subject: { id: `item ${uid}`, name: `item.${def}` },
      x: at.x,
      y: loose.node.position.y + loose.half.y,
      z: at.z,
      pickRadius: Math.max(0.5, radius),
      reach: 2.2,
      get approach() {
        const dx = walker.x - at.x;
        const dz = walker.z - at.z;
        const length = Math.max(0.01, Math.hypot(dx, dz));
        return {
          x: at.x + (dx / length) * gap,
          z: at.z + (dz / length) * gap,
          yaw: Math.atan2(-dx, -dz),
        };
      },
      label: () => {
        if (this.#store.all[uid]?.isWreck === true) {
          return 'prompt.inspectWreck';
        }
        if (isCrate) {
          const isOpen = this.#store.all[uid]?.isOpen === true;
          return isOpen || handsBusy(state) ? undefined : 'prompt.openCrate';
        }
        return handsBusy(state) ? undefined : isBig ? 'prompt.lift' : 'prompt.pick';
      },
      perform: () => {
        run(() =>
          this.#store.all[uid]?.isWreck === true
            ? this.#mournWreck()
            : isCrate
              ? this.#openCrate(uid)
              : this.#pickUp(uid),
        );
      },
    });
    if (def === 'radio') {
      this.#addRadio(uid, loose, at);
    } else if (isDeviceKind(def)) {
      this.#addLure(uid, loose, at);
    }
  }

  /** Pix zrywa wieko, a potem wyjmuje części po kolei. Skrzynia zostaje na miejscu pusta. */
  async #openCrate(uid: string): Promise<void> {
    const { director, library, register, random, save, noise } = this.#world;
    const placed = this.#placed.get(uid);
    const item = this.#store.all[uid];
    if (placed === undefined || item?.at.in !== 'world' || item.isOpen === true) {
      return;
    }
    const { at } = item;
    const { puppet } = director;
    const ids = crateContents(random);
    // Wygląd bez wieka powstaje wcześniej, więc zamiana w trakcie ruchu jest natychmiastowa.
    const [lid] = await Promise.all([library.prop('crate', 'lid'), library.prepare(ids)]);
    lid.mesh.scaling.setAll(LOOKS.crate.scale ?? 1);
    lid.node.setEnabled(false);
    const open = await library.loose(
      { next: 2, all: { open: { ...item, isOpen: true } } },
      'open',
    );
    open.node.position.copyFrom(placed.loose.node.position);
    open.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), at.yaw);
    open.node.setEnabled(false);
    register([lid.mesh, open.mesh]);
    const top = placed.loose.node.position.add(new Vector3(0, placed.loose.half.y * 1.7, 0));
    let isOpened = false;
    let uids: string[] = [];
    await director.play(
      digInHeap(puppet, top, (_, side) => {
        if (isOpened) {
          return;
        }
        isOpened = true;
        // Zawartość, stan skrzyni i zapis zmieniają się razem, w chwili zerwania wieka.
        item.isOpen = true;
        uids = ids.map((id) => spawnJunk(this.#bin, id, { in: 'tray' }, random));
        save();
        this.forget(uid);
        open.node.setEnabled(true);
        this.#place(uid, open, at);
        this.toss(lid, top, side);
        noise(at, 'dig');
        cue('step.cover', top);
      }),
    );
    for (const part of uids) {
      await this.#bring(part, top);
    }
    await director.play(rise(puppet.pose));
  }

  #addRadio(uid: string, loose: LooseItem, at: Vec2): void {
    const { interactions, radio, run, director } = this.#world;
    const main = interactions.get(`item ${uid}`);
    if (main === undefined || !diagnose(this.#store, uid).works) {
      return;
    }
    radio.add(uid, at, main.subject, (action) => {
      run(() => director.play(pressItem(director.puppet, loose, action)));
    });
  }

  /** Model rzeczy leżącej na ziemi. */
  modelOf(uid: string): LooseItem | undefined {
    return this.#placed.get(uid)?.loose;
  }

  /** Pix podchodzi z rzeczą z plecaka i stawia ją dokładnie we wskazanym miejscu. */
  async placeAt(uid: string, spot: Vec2): Promise<LooseItem | undefined> {
    const { director, floorAt, library, register } = this.#world;
    const { puppet } = director;
    const { walker } = puppet;
    const loose = await library.loose(this.#store, uid);
    register([loose.mesh]);
    loose.node.setEnabled(false);
    const away = Math.atan2(walker.x - spot.x, walker.z - spot.z);
    const gap = 0.55 + loose.half.z;
    await director.play(
      stepTo(puppet, { x: spot.x + Math.sin(away) * gap, z: spot.z + Math.cos(away) * gap }, away + Math.PI, 1.6),
    );
    loose.node.setEnabled(true);
    await director.play(lowerItem(puppet, loose, new Vector3(spot.x, floorAt(spot.x, spot.z), spot.z)));
    const item = this.#store.all[uid];
    if (item === undefined || item.at.in === 'world') {
      library.discard(loose);
      return undefined;
    }
    this.#settle(uid, loose, spot);
    return loose;
  }

  /** Rozbita rzecz: odłamki rozpryskują się i znikają, a na ziemi zostaje wrak bez części. */
  smash(uid: string, at: Vector3): void {
    const { library } = this.#world;
    const item = this.#store.all[uid];
    if (item?.at.in !== 'world') {
      return;
    }
    const place = item.at;
    this.forget(uid);
    removeItem(this.#store, uid);
    const wreck = createItem(this.#store, item.def, place, { isWreck: true });
    void this.show(wreck);
    for (const [index, id] of (['speaker', 'antenna', 'connectors', 'capacitors'] as const).entries()) {
      void library.sample(id).then((piece) => {
        this.#world.register([piece.mesh]);
        this.toss(piece, at.add(new Vector3(0, 0.2, 0)), index % 2 === 0 ? 1 : -1);
      });
    }
  }

  /** Sprawny sprzęt na ziemi można włączyć, żeby hałasem odciągnąć Medusy. */
  #addLure(uid: string, loose: LooseItem, at: Vec2): void {
    const { interactions, run, state, lure, director, ui } = this.#world;
    const main = interactions.get(`item ${uid}`);
    if (main === undefined) {
      return;
    }
    // Części nie zmieniają się na ziemi, więc wystarczy sprawdzić je raz.
    const { works } = diagnose(this.#store, uid);
    interactions.add({
      id: `lure ${uid}`,
      kind: 'other',
      subject: main.subject,
      x: at.x,
      z: at.z,
      pickRadius: 0,
      reach: 2.2,
      get approach() {
        return main.approach ?? { ...at, yaw: 0 };
      },
      label: () =>
        works && !handsBusy(state) && lure.canStart(uid) ? 'prompt.lure' : undefined,
      perform: () => {
        run(async () => {
          await director.play(
            pressItem(director.puppet, loose, () => {
              lure.start(uid, loose);
            }),
          );
          ui.toast('toast.lure');
        });
      },
    });
  }

  #refreshObstacles(): void {
    this.obstacles = [...this.#placed.values()].flatMap(({ obstacle }) => obstacle ?? []);
  }

  /** Zabiera rzecz z ziemi do rąk albo do plecaka. */
  async #pickUp(uid: string): Promise<void> {
    const { director, ui, onFind } = this.#world;
    const placed = this.#placed.get(uid);
    const item = this.#store.all[uid];
    if (placed === undefined || item === undefined) {
      return;
    }
    this.forget(uid, true);
    if (ITEM_DEFS[item.def].isBig === true) {
      await director.play(liftItem(director.puppet, placed.loose));
      moveItem(this.#store, uid, { in: 'hands' });
      this.#carried = { uid, loose: placed.loose };
      this.#know(item.def, 2);
      if (!this.#bin.loot.includes('first big')) {
        this.#bin.loot.push('first big');
        await ui.say([{ speaker: 'pix', key: 'pix.firstBig' }]);
      }
    } else {
      const from = placed.loose.node.position.add(new Vector3(0, placed.loose.half.y, 0));
      await director.play(pocket(director.puppet, placed.loose, from));
      this.#world.library.discard(placed.loose);
      this.collect(uid);
    }
    await onFind(item.def, uid);
  }

  /** Zdejmuje rzecz ze świata. `keepsModel` zostawia siatkę temu, kto ją przejął. */
  forget(uid: string, keepsModel = false): void {
    const placed = this.#placed.get(uid);
    if (placed === undefined) {
      return;
    }
    this.#placed.delete(uid);
    this.#world.interactions.remove(`item ${uid}`);
    this.#world.interactions.remove(`lure ${uid}`);
    if (this.#store.all[uid]?.def === 'radio') {
      this.#world.radio.remove(uid);
    }
    if (!keepsModel) {
      this.#world.library.discard(placed.loose);
    }
    this.#refreshObstacles();
  }

  /** Wczytana gra: rzecz, którą Pix trzymał przy zapisie, wraca do jego rąk. */
  async #take(uid: string): Promise<void> {
    const loose = await this.#world.library.loose(this.#store, uid);
    this.#world.register([loose.mesh]);
    if (this.#store.all[uid]?.at.in === 'hands' && this.#carried === undefined) {
      this.#carried = { uid, loose };
    } else {
      this.#world.library.discard(loose);
    }
  }

  /** Bierze do rąk duży sprzęt ze schowka albo ze stołu, już poza scenką. */
  async hold(uid: string): Promise<void> {
    moveItem(this.#store, uid, { in: 'hands' });
    await this.#take(uid);
  }

  /** Najbliższe miejsce przed Pixem, w którym rzecz stanie i nie zablokuje przejścia. */
  #spotFor(loose: LooseItem): Vec2 {
    const { director, clearance } = this.#world;
    const { puppet } = director;
    const reach = 0.3 + loose.half.z;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const at = before(puppet, Math.sin(turn) * reach, 0, Math.cos(turn) * reach);
      if (clearance(at.x, at.z) > Math.max(0.2, Math.min(loose.half.x, loose.half.z))) {
        return { x: at.x, z: at.z };
      }
    }
    const { x, z } = puppet.walker;
    return { x, z };
  }

  async putDown(): Promise<void> {
    const carried = this.#carried;
    if (carried === undefined) {
      return;
    }
    const { director, floorAt, ui } = this.#world;
    const { uid, loose } = carried;
    const { x, z } = this.#spotFor(loose);
    this.#carried = undefined;
    await director.play(lowerItem(director.puppet, loose, new Vector3(x, floorAt(x, z), z)));
    const def = this.#store.all[uid]?.def;
    this.#settle(uid, loose, { x, z });
    if (def !== undefined) {
      ui.toast('toast.dropped', 'info', { x: t(`item.${def}`) });
    }
  }

  /** Natychmiast wypuszcza ciężar: podczas pościgu, porażenia albo śmierci Pixa. */
  release(): void {
    const carried = this.#carried;
    if (carried === undefined) {
      return;
    }
    const { pose } = this.#world.director.puppet;
    this.#carried = undefined;
    pose.left.weight = 0;
    pose.right.weight = 0;
    pose.lean = 0;
    const at = this.#spotFor(carried.loose);
    cue('carry.drop');
    this.#world.noise(at, 'heavyDrop');
    this.#settle(carried.uid, carried.loose, at);
  }

  #settle(uid: string, loose: LooseItem, { x, z }: Vec2): void {
    const { floorAt, director, save } = this.#world;
    const { yaw } = director.puppet.walker;
    const at = { in: 'world', x, z, yaw } as const;
    moveItem(this.#store, uid, at);
    loose.node.position.set(x, floorAt(x, z), z);
    loose.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
    this.#place(uid, loose, at);
    save();
  }

  /** Oddaje niesioną rzecz scence, na przykład stawianiu na stole. */
  handOver(): { uid: string; loose: LooseItem } | undefined {
    const carried = this.#carried;
    this.#carried = undefined;
    return carried;
  }

  /** Wyrzuca rzecz z plecaka na ziemię obok Pixa. */
  async drop(uid: string): Promise<void> {
    const { director } = this.#world;
    const { x, z, yaw } = director.puppet.walker;
    const spot = this.#nearFloor({ x, z }, yaw);
    const moved = moveItem(this.#store, uid, { in: 'world', ...spot, yaw }, 1);
    await this.show(moved);
  }

  #nearFloor({ x, z }: Vec2, yaw: number): Vec2 {
    const { clearance } = this.#world;
    const isFree = (spot: Vec2): boolean =>
      clearance(spot.x, spot.z) > 0.3 &&
      [...this.#placed.values()].every(
        ({ loose }) => Math.hypot(loose.node.position.x - spot.x, loose.node.position.z - spot.z) > 0.6,
      );
    for (const distance of [0.8, 1.2, 1.6, 2.2]) {
      for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI]) {
        const spot = { x: x + Math.sin(yaw + turn) * distance, z: z + Math.cos(yaw + turn) * distance };
        if (isFree(spot)) {
          return spot;
        }
      }
    }
    return { x, z };
  }
}

function* rise(pose: { lean: number; crouch: number; headPitch: number }): Generator<undefined, void, number> {
  const from = { ...pose };
  let time = 0;
  while (time < 0.4) {
    time += yield;
    const left = Math.max(0, 1 - time / 0.4);
    pose.lean = from.lean * left;
    pose.crouch = from.crouch * left;
    pose.headPitch = from.headPitch * left;
  }
}

function assign(mesh: Mesh, material: Material): void {
  mesh.material = material;
}
