import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { cue } from '../audioEvents.js';
import type { ItemId } from '../items/defs.js';
import type { Vec2 } from '../movement.js';
import { between, type Random } from '../random.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import { spawnJunk } from '../salvage/loot.js';
import type { Scavenger } from '../salvage/scavenger.js';
import type { StoryState } from '../story/state.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { removeItem } from '../items/store.js';
import {
  chooseDropPlace,
  dropContents,
  DROPS,
  isDropDue,
  oldestDrop,
  spreadAround,
  type DropPlaces,
} from './dropRules.js';

const HEIGHT = 8.5;
const GRAVITY = 12;
/** Kostki zakłóceń wiszące w powietrzu przed zrzutem. */
const SHARDS = 14;
const DEBRIS: readonly ItemId[] = ['connectors', 'capacitors', 'chips', 'belt', 'guideRail'];

export interface DropWorld {
  scene: Scene;
  state: StoryState;
  library: SalvageLibrary;
  scavenger: Scavenger;
  floorAt: (x: number, z: number) => number;
  places: () => DropPlaces;
  register: (meshes: readonly AbstractMesh[]) => void;
  random: Random;
  save: () => void;
  noise: (at: Vec2, radius: number) => void;
  /** Zawartość zrzutu z wydarzeniem, na przykład pierwszego z radiem. */
  scripted: () => readonly ItemId[] | undefined;
  /** Czy to dobra chwila. Pierwszy zrzut nie spada w środku pościgu. */
  isReady: () => boolean;
  /** Wszystko już leży i ma kafelki. */
  onSettled: (uids: readonly string[]) => void;
}

interface Falling {
  item: LooseItem;
  /** Numer w magazynie. Drobne odłamki go nie mają i po chwili znikają. */
  uid: string | undefined;
  goal: Vector3;
  yaw: number;
  velocity: Vector3;
  spin: Vector3;
  bounces: number;
  isResting: boolean;
  wait: number;
}

/** Zakłócenie obrazu w świecie: środek, promień w metrach i siła od 0 do 1. */
export interface Glitch {
  at: Vector3;
  radius: number;
  strength: number;
}

/** Zrzuty: zapowiedź w powietrzu, spadający złom i rzeczy, które po nim zostają. */
export class Drops {
  readonly #world: DropWorld;
  readonly #shards: Mesh[] = [];
  #falling: Falling[] = [];
  #center: Vector3 | undefined;
  #time = 0;
  #stage: 'idle' | 'loading' | 'warning' | 'falling' | 'settling' = 'idle';
  #hasLanded = false;
  readonly glitch: Glitch = { at: new Vector3(), radius: 4.2, strength: 0 };

  constructor(world: DropWorld) {
    this.#world = world;
    const colours = [new Color3(0.1, 1.1, 1), new Color3(1.1, 0.2, 0.9), new Color3(0.9, 0.95, 1)];
    const paints = colours.map((colour, index) => {
      const paint = new StandardMaterial(`shard ${String(index)}`, world.scene);
      paint.disableLighting = true;
      paint.emissiveColor = colour;
      paint.alpha = 0.55;
      paint.alphaMode = Constants.ALPHA_ADD;
      return paint;
    });
    for (let i = 0; i < SHARDS; i++) {
      const shard = CreateBox(`shard ${String(i)}`, { size: 1 }, world.scene);
      const paint = paints[i % paints.length];
      if (paint !== undefined) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
        shard.material = paint;
      }
      shard.isPickable = false;
      shard.setEnabled(false);
      this.#shards.push(shard);
    }
  }

  get isActive(): boolean {
    return this.#stage !== 'idle';
  }

  /** Rozpoczyna zrzut poza kolejnością, do testów i przyszłych wydarzeń. */
  async start(center: Vec2, ids?: readonly ItemId[]): Promise<void> {
    if (this.#stage !== 'idle') {
      return;
    }
    this.#stage = 'loading';
    const { state, library, random, floorAt, register, save, scripted } = this.#world;
    const { bin } = state;
    const contents = ids ?? scripted() ?? dropContents(bin, random, state.arc);
    const number = bin.drops.next;
    bin.drops.next = number + 1;
    bin.drops.at = bin.clock + between(random, DROPS.every);
    try {
      await library.prepare([...contents, ...DEBRIS]);
      // Rzeczy są w zapisie od razu z miejscem lądowania, więc odświeżenie strony w locie ich
      // nie gubi ani nie podwaja.
      const spots = spreadAround(center, contents.map(() => 1), random);
      const pieces: Falling[] = [];
      for (const [index, id] of contents.entries()) {
        const { x, z, yaw } = spots[index] ?? { ...center, yaw: 0 };
        const uid = spawnJunk(bin, id, { in: 'world', x, z, yaw, drop: number }, random);
        const item = await library.loose(bin.store, uid);
        pieces.push(this.#piece(item, uid, new Vector3(x, floorAt(x, z), z), yaw, index));
      }
      for (const [index, id] of DEBRIS.entries()) {
        const angle = index * 1.3 + random();
        const reach = 0.5 + random() * 2;
        const x = center.x + Math.sin(angle) * reach;
        const z = center.z + Math.cos(angle) * reach;
        pieces.push(
          this.#piece(await library.sample(id), undefined, new Vector3(x, floorAt(x, z), z), random() * 6, index + 0.5),
        );
      }
      register(pieces.map(({ item }) => item.mesh));
      this.#falling = pieces;
      this.#center = new Vector3(center.x, floorAt(center.x, center.z), center.z);
      this.glitch.at.copyFrom(this.#center);
      this.#time = 0;
      this.#hasLanded = false;
      this.#stage = 'warning';
      save();
      cue('drop.warning', this.#center);
    } catch (error) {
      console.error('Zrzut się nie udał.', error);
      this.#stage = 'idle';
    }
  }

  #piece(item: LooseItem, uid: string | undefined, goal: Vector3, yaw: number, order: number): Falling {
    const { random } = this.#world;
    item.node.setEnabled(false);
    return {
      item,
      uid,
      goal,
      yaw,
      velocity: new Vector3(),
      spin: new Vector3(random() * 6 - 3, random() * 4 - 2, random() * 6 - 3),
      bounces: 0,
      isResting: false,
      wait: order * 0.16,
    };
  }

  /** `isAllowed` jest false w rozmowach, scenkach i wnętrzach. */
  update(dt: number, pix: Vec2, view: ViewArea, isAllowed: boolean): void {
    const { state, places, random } = this.#world;
    if (this.#stage === 'idle') {
      if (isAllowed && state.bin.clock >= state.bin.drops.at) {
        this.#clearOld(view);
      }
      if (isAllowed && isDropDue(state.bin) && this.#world.isReady()) {
        const place = chooseDropPlace(pix, places(), random);
        if (place === undefined) {
          // Pix stoi w ciasnym miejscu. Kolejna próba za chwilę.
          state.bin.drops.at = state.bin.clock + 12;
        } else {
          void this.start(place);
        }
      }
      return;
    }
    if (this.#stage === 'loading') {
      return;
    }
    this.#time += dt;
    const { warning, settle } = DROPS;
    if (this.#stage === 'warning') {
      const share = this.#time / warning;
      // Zakłócenia narastają nierówno, z krótkimi przerwami, ale bez ostrych błysków.
      const wave = 0.75 + 0.25 * Math.sin(this.#time * 5.1) * Math.sin(this.#time * 1.9);
      this.glitch.strength = Math.min(1, share * share * 1.1) * wave;
      this.#float(share);
      if (this.#time >= warning) {
        this.#stage = 'falling';
        this.#time = 0;
        cue('drop.fall', this.#center);
        for (const piece of this.#falling) {
          piece.item.node.position.copyFrom(piece.goal).addInPlaceFromFloats(0, HEIGHT, 0);
        }
      }
      return;
    }
    const isMoving = this.#fall(dt);
    if (this.#stage === 'falling') {
      this.glitch.strength = Math.max(0.35, 1 - this.#time * 0.4);
      this.#float(Math.max(0, 1 - this.#time * 1.4));
      if (!isMoving) {
        this.#stage = 'settling';
        this.#time = 0;
      }
      return;
    }
    this.glitch.strength = Math.max(0, 0.35 * (1 - this.#time / settle));
    if (this.#time > settle) {
      this.#finish();
    }
  }

  /** Nieruszany złom ze starego zrzutu ustępuje miejsca nowemu, ale nigdy na oczach gracza. */
  #clearOld(view: ViewArea): void {
    const { state, scavenger, floorAt } = this.#world;
    const { store } = state.bin;
    for (const uid of oldestDrop(state.bin)) {
      const at = store.all[uid]?.at;
      if (at?.in === 'world' && !isNearFrame(view, { x: at.x, y: floorAt(at.x, at.z), z: at.z }, 2)) {
        scavenger.forget(uid);
        removeItem(store, uid);
      }
    }
  }

  /** Wstrząs kamery od 0 do 1. Słabnie z odległością od Pixa. */
  shakeFor(pix: Vec2): number {
    const center = this.#center;
    if (center === undefined || !this.#hasLanded || this.#stage !== 'falling') {
      return 0;
    }
    const near = Math.max(0, 1 - Math.hypot(center.x - pix.x, center.z - pix.z) / 26);
    return 0.16 * near * Math.max(0, 1 - this.#time * 0.55);
  }

  #float(share: number): void {
    const center = this.#center;
    if (center === undefined) {
      return;
    }
    for (const [index, shard] of this.#shards.entries()) {
      const isShown = share > index / SHARDS / 1.3 && share > 0;
      shard.setEnabled(isShown);
      if (!isShown) {
        continue;
      }
      const step = Math.floor(this.#time * 9 + index * 2.7);
      const jitter = (seed: number): number => Math.sin(step * 12.9 + index * 78.2 + seed * 37.7);
      const angle = index * 2.4 + this.#time * 0.35;
      const reach = 0.7 + 1.5 * ((index * 0.37) % 1);
      shard.position.set(
        center.x + Math.sin(angle) * reach + 0.12 * jitter(1),
        center.y + 3.4 + ((index * 0.61) % 1) * 3.2 + 0.1 * jitter(2),
        center.z + Math.cos(angle) * reach,
      );
      // Cienkie paski wzdłuż poziomu ekranu wyglądają jak rozdarty obraz, a nie jak klocki.
      shard.scaling.set(0.2 + 1.1 * Math.abs(jitter(3)), 0.03 + 0.06 * Math.abs(jitter(4)), 0.02);
      shard.rotation.y = Math.PI / 4;
    }
  }

  /** Lot, uderzenia i osiadanie. Zwraca false, gdy wszystko już leży. */
  #fall(dt: number): boolean {
    const { noise } = this.#world;
    let isMoving = false;
    for (const piece of this.#falling) {
      const { item, goal, velocity, spin } = piece;
      const { node, half } = item;
      if (piece.isResting) {
        continue;
      }
      piece.wait -= dt;
      isMoving = true;
      if (piece.wait > 0) {
        continue;
      }
      node.setEnabled(true);
      velocity.y -= GRAVITY * dt;
      node.position.addInPlace(velocity.scale(dt));
      const turn = Quaternion.RotationYawPitchRoll(spin.y * dt, spin.x * dt, spin.z * dt);
      node.rotationQuaternion = turn.multiply(node.rotationQuaternion ?? Quaternion.Identity());
      if (node.position.y <= goal.y + 0.02) {
        node.position.y = goal.y + 0.02;
        if (!this.#hasLanded) {
          this.#hasLanded = true;
          this.#time = 0;
          cue('drop.land', goal);
          noise(goal, DROPS.noise);
        }
        piece.bounces++;
        // Ciężkie rzeczy odbijają się słabo, a lekkie podskakują.
        const mass = Math.min(1, half.x * half.y * half.z * 60);
        velocity.y = Math.abs(velocity.y) * (0.34 - 0.2 * mass);
        spin.scaleInPlace(0.4);
      }
      if (piece.bounces > 0) {
        // Po uderzeniu rzecz układa się płasko i dojeżdża na swoje miejsce.
        const share = 1 - Math.exp(-7 * dt);
        const rest = Quaternion.RotationAxis(Vector3.Up(), piece.yaw);
        node.rotationQuaternion = Quaternion.Slerp(node.rotationQuaternion, rest, share);
        node.position.x += (goal.x - node.position.x) * share;
        node.position.z += (goal.z - node.position.z) * share;
        if (piece.bounces > 2 && Math.abs(velocity.y) < 0.9) {
          node.position.copyFrom(goal);
          node.rotationQuaternion = rest;
          piece.isResting = true;
        }
      }
    }
    return isMoving;
  }

  /** Obraz wraca do normy, a rzeczy dostają kafelki. */
  #finish(): void {
    const { scavenger, library, state } = this.#world;
    this.glitch.strength = 0;
    this.#stage = 'idle';
    for (const shard of this.#shards) {
      shard.setEnabled(false);
    }
    for (const { item, uid } of this.#falling) {
      if (uid !== undefined && state.bin.store.all[uid]?.at.in === 'world') {
        scavenger.adopt(uid, item);
      } else {
        library.discard(item);
      }
    }
    const landed = this.#falling.flatMap(({ uid }) => uid ?? []);
    this.#falling = [];
    this.#world.onSettled(landed);
  }
}
