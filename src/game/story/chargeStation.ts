import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { t } from '../../i18n/index.js';
import type { Director } from '../animation/director.js';
import { during, ease, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import { facing, reach, release, type Actor, type Grip } from '../home/gestures.js';
import type { Interactions } from '../interactions.js';
import { handsBusy } from '../items/bag.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import type { Structure } from '../structures.js';
import { CHARGE_STEP, findItem, isPackReady } from './arc.js';
import type { StoryState } from './state.js';
import type { CardScreen, CardView, StoryUi } from './storyUi.js';

/** Stacja stoi między warsztatem a rogiem pokoju, przodem do środka domu. */
export const CHARGER = { x: -51.86, z: -58.28, yaw: 0 } as const;
/** Pochylenie gniazda i jego środek, tak jak w tools/salvage/stations.py. */
const CRADLE = { y: 0.7, z: 0.02, tilt: (24 * Math.PI) / 180, top: 0.072 } as const;
const SCREEN = { width: 256, height: 116 } as const;

export function chargerStructure(): Structure {
  return {
    x: CHARGER.x,
    z: CHARGER.z,
    radius: 0.6,
    solids: [{ x: CHARGER.x, z: CHARGER.z, yaw: 0, halfX: 0.39, halfZ: 0.3 }],
    floorAt: () => undefined,
  };
}

export interface ChargerWorld {
  scene: Scene;
  state: StoryState;
  library: SalvageLibrary;
  director: Director;
  interactions: Interactions;
  actor: () => Actor;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'> & { card: CardScreen };
  run: (action: () => Promise<void>) => void;
  register: (meshes: readonly AbstractMesh[]) => void;
  /** Kadr na stację. Bez punktów wraca widok gracza. */
  frame: (points?: readonly Vector3[]) => void;
  save: () => void;
}

/** Ładowanie akumulatora Strażnika zwykłymi bateriami, z wyboru gracza. */
export class ChargeStation {
  readonly #world: ChargerWorld;
  readonly #cradle: TransformNode;
  #button: TransformNode | undefined;
  #clamp: TransformNode | undefined;
  #screen: DynamicTexture | undefined;
  #shown = '';

  constructor(world: ChargerWorld) {
    this.#world = world;
    const { interactions, state, run, scene } = world;
    this.#cradle = new TransformNode('charger cradle', scene);
    this.#cradle.position.set(CHARGER.x, CRADLE.y, CHARGER.z + CRADLE.z);
    this.#cradle.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), CRADLE.tilt);
    interactions.add({
      id: 'charger',
      kind: 'other',
      subject: { id: 'charger', name: 'name.charger' },
      x: CHARGER.x,
      y: 0.8,
      z: CHARGER.z,
      pickRadius: 0.5,
      reach: 2.2,
      approach: { x: CHARGER.x, z: CHARGER.z + 1.0, yaw: Math.PI },
      label: () => (handsBusy(state) ? undefined : 'prompt.charger'),
      perform: () => {
        run(() => this.#use());
      },
    });
    void this.#build();
  }

  async #build(): Promise<void> {
    const { library, register, scene } = this.#world;
    try {
      const { root, joints, meshes } = await library.jointed('chargeStation', ['button', 'clamp']);
      root.position.set(CHARGER.x, 0, CHARGER.z);
      this.#button = joints.get('button');
      this.#clamp = joints.get('clamp');
      const texture = new DynamicTexture('charger screen', SCREEN, scene, true);
      const paint = new StandardMaterial('charger screen', scene);
      paint.disableLighting = true;
      paint.emissiveTexture = texture;
      paint.emissiveColor = Color3.Black();
      const plane = CreatePlane('charger screen', { width: 0.44, height: 0.2, sideOrientation: 2 }, scene);
      plane.parent = root;
      plane.position.set(0, 1.12, -0.196);
      plane.isPickable = false;
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      (plane as { material: Material | null }).material = paint;
      this.#screen = texture;
      this.draw();
      register([...meshes, plane]);
    } catch (error) {
      console.error('Nie udało się pokazać stacji ładowania.', error);
    }
  }

  /** Ekran stacji: pięć pól i liczba. Bez akumulatora w gnieździe jest przygaszony. */
  draw(isPlugged = false): void {
    const texture = this.#screen;
    const { charge } = this.#world.state.arc.vault;
    const key = `${String(isPlugged)} ${String(charge)}`;
    if (texture === undefined || key === this.#shown) {
      return;
    }
    this.#shown = key;
    const paint = texture.getContext() as CanvasRenderingContext2D;
    const { width, height } = SCREEN;
    paint.fillStyle = '#04141c';
    paint.fillRect(0, 0, width, height);
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.font = '700 44px Consolas, monospace';
    paint.fillStyle = isPlugged ? '#ffe28a' : '#2f6a78';
    paint.fillText(isPlugged ? `${String(Math.round(charge))}%` : '– –', width / 2, 36);
    for (let i = 0; i < 5; i++) {
      paint.fillStyle = isPlugged && charge > i * CHARGE_STEP ? '#ffb347' : '#123c4a';
      paint.fillRect(18 + i * 45, 72, 38, 28);
    }
    texture.update(true);
  }

  #point(x: number, y: number, z: number): Vector3 {
    return Vector3.TransformCoordinates(new Vector3(x, y, z), this.#cradle.computeWorldMatrix(true));
  }

  async #use(): Promise<void> {
    const { state, ui, library, director, register, frame } = this.#world;
    const { store } = state.bin;
    const uid = findItem(store, 'vaultPack');
    const at = uid === undefined ? undefined : store.all[uid]?.at.in;
    if (uid === undefined || (at !== 'bag' && at !== 'stash' && at !== 'bench')) {
      await ui.say([{ speaker: 'system', key: 'charger.none' }]);
      return;
    }
    if (!isPackReady(store, uid)) {
      await ui.say([{ speaker: 'system', key: 'charger.notReady' }]);
      return;
    }
    const pack = await library.loose(store, uid);
    register([pack.mesh]);
    pack.node.setEnabled(false);
    frame([this.#point(-0.5, 0, 0.4), this.#point(0.5, 0.1, 0.4), new Vector3(CHARGER.x, 1.4, CHARGER.z), new Vector3(CHARGER.x + 0.2, 1.9, CHARGER.z + 1)]);
    try {
      await director.play(this.#insert(pack, true));
      this.draw(true);
      await this.#charge();
      this.draw(false);
      await director.play(this.#insert(pack, false));
    } finally {
      this.draw(false);
      ui.card.close();
      library.discard(pack);
      frame();
      ui.refresh();
    }
  }

  /** Pix trzyma akumulator oburącz, kładzie go w gnieździe i zamyka zatrzask. Albo odwrotnie. */
  *#insert({ node, half }: LooseItem, isIn: boolean): Script {
    const actor = this.#world.actor();
    const { puppet } = actor;
    const flat = this.#cradle.rotationQuaternion ?? Quaternion.Identity();
    const rest = this.#point(0, CRADLE.top, 0);
    const chest = (): Vector3 => {
      const { walker } = puppet;
      return new Vector3(walker.x, walker.y + 0.78, walker.z).addInPlace(facing(puppet, 0, 0, 1).scale(0.36));
    };
    const place = (share: number): void => {
      const part = ease(share);
      node.position.copyFrom(Vector3.Lerp(chest(), rest, part));
      node.position.y += 0.12 * Math.sin(Math.PI * share);
      node.rotationQuaternion = Quaternion.Slerp(Quaternion.Identity(), flat, part);
    };
    const grip = (side: 1 | -1) => (): Grip => ({
      // Lewa dłoń Pixa jest po stronie +X jego układu.
      point: node.position.add(facing(puppet, side, 0, 0).scale(half.x)).add(new Vector3(0, half.y, 0)),
      fingers: facing(puppet, -side * 0.15, -0.25, 1),
      thumb: facing(puppet, -side * 0.6, 0.8, 0),
      curl: 0.5,
    });
    if (!isIn) {
      yield* this.#snap(false);
    }
    node.setEnabled(true);
    place(isIn ? 0 : 1);
    yield* reach(actor, 'left', isIn ? 0.2 : 0.45, grip(1), { other: grip(-1) });
    yield* reach(actor, 'right', isIn ? 0.2 : 0.45, grip(-1), { other: grip(1) });
    let done = 0;
    while (done < 1) {
      done = Math.min(1, done + (yield) / 0.9);
      place(isIn ? done : 1 - done);
      for (const [hand, side] of [['left', 1], ['right', -1]] as const) {
        const { point, fingers, thumb } = grip(side)();
        puppet.pose[hand].point.copyFrom(point);
        puppet.pose[hand].fingers.copyFrom(fingers);
        puppet.pose[hand].thumb.copyFrom(thumb);
      }
    }
    cue(isIn ? 'carry.drop' : 'step.part', rest);
    if (isIn) {
      yield* release(actor, 0.35);
      yield* this.#snap(true);
    } else {
      node.setEnabled(false);
      yield* release(actor, 0.3);
    }
  }

  /** Zatrzask nad gniazdem: opuszczony trzyma akumulator. */
  *#snap(isShut: boolean): Script {
    const clamp = this.#clamp;
    if (clamp === undefined) {
      return;
    }
    yield* during(0.3, (share) => {
      const open = isShut ? 1 - ease(share) : ease(share);
      clamp.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), -1.1 * open);
    });
    cue('step.latch', clamp.getAbsolutePosition());
  }

  async #charge(): Promise<void> {
    const { state, ui, director, library, register, save } = this.#world;
    const { vault } = state.arc;
    for (;;) {
      const isFull = vault.charge >= 100;
      const buttons: CardView['buttons'][number][] = [];
      if (!isFull && state.batteries > 0) {
        buttons.push({ id: 'use', key: 'charger.use', values: { n: state.batteries }, tone: 'good' });
      } else if (!isFull) {
        // Po zużyciu wszystkich baterii zostaje wolna sieć Patcha, więc zadania nie da się zablokować.
        buttons.push({ id: 'slow', key: 'charger.slow', tone: 'good' });
      }
      const pick = await ui.card.show({
        title: t('charger.title'),
        status: isFull ? t('charger.full') : t('charger.level', { n: vault.charge }),
        level: vault.charge,
        rows: [
          { icon: 'items/vaultPack.webp', label: t('item.vaultPack'), value: `${String(vault.charge)}%`, tone: isFull ? 'good' : 'bad' },
          { icon: 'battery.png', label: t('inv.battery'), value: String(state.batteries), tone: state.batteries > 0 ? 'good' : 'off' },
        ],
        buttons: [...buttons, { id: 'take', key: 'charger.take' }],
      });
      if (pick === 'take') {
        return;
      }
      const battery = pick === 'use' ? await library.sample('phoneBattery') : undefined;
      if (battery !== undefined) {
        register([battery.mesh]);
      }
      const give = (): void => {
        if (pick === 'use') {
          state.batteries--;
        }
        vault.charge = Math.min(100, vault.charge + CHARGE_STEP);
        save();
        this.draw(true);
      };
      await director.play(this.#transfer(battery, give, pick === 'use' ? 1.1 : 3.2));
      if (battery !== undefined) {
        library.discard(battery);
      }
      ui.refresh();
      ui.toast('charger.did', 'reward', { n: vault.charge });
    }
  }

  /** Pix wkłada baterię do okrągłego gniazda, naciska przycisk i czeka na przekazanie energii. */
  *#transfer(battery: LooseItem | undefined, give: () => void, seconds: number): Script {
    const actor = this.#world.actor();
    const { puppet } = actor;
    if (battery !== undefined) {
      const slot = this.#point(0.31, 0.1, 0.1);
      const hand = (): Vector3 => slot.add(new Vector3(0, battery.half.y * 2 + 0.02, 0));
      battery.node.position.copyFrom(slot);
      battery.node.setEnabled(false);
      yield* reach(actor, 'left', 0.5, () => ({ point: hand(), fingers: facing(puppet, 0, -0.7, 1), thumb: facing(puppet, -1, 0.2, 0), curl: 0.55 }));
      battery.node.setEnabled(true);
      cue('step.part', slot);
      yield* release(actor, 0.3);
    }
    const button = this.#button;
    const top = this.#point(-0.31, 0.11, 0.1);
    const press = (): Grip => ({ point: top, fingers: facing(puppet, 0, -0.6, 1), thumb: facing(puppet, 1, 0.3, 0), curl: 0.3 });
    yield* reach(actor, 'right', 0.4, press);
    const rest = button?.position.y ?? 0;
    yield* during(0.16, (share) => {
      if (button !== undefined) {
        button.position.y = rest - 0.012 * Math.sin(Math.PI * share);
      }
    });
    if (button !== undefined) {
      button.position.y = rest;
    }
    cue('device.start', top);
    yield* release(actor, 0.3);
    yield* during(seconds);
    give();
  }
}
