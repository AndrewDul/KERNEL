import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { TextKey } from '../../i18n/index.js';
import { cue } from '../audioEvents.js';
import type { Interactions } from '../interactions.js';
import { handsBusy } from '../items/bag.js';
import type { ItemId } from '../items/defs.js';
import type { ItemStore } from '../items/store.js';
import type { Vec2 } from '../movement.js';
import type { MedusaSwarm } from '../npc/medusaSwarm.js';
import type { LooseItem } from '../salvage/library.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';

/** Radio postawione w terenie. Odległości w metrach, czasy w sekundach. Wartości robocze. */
export const RADIO = {
  /** Z tylu metrów słychać je zwykle i ze wzmacniaczem. */
  range: 30,
  loudRange: 46,
  /** Tyle strzałów wytrzymuje zwykła obudowa i wzmocniona. */
  hits: 4,
  toughHits: 8,
  /** Opóźnienie włączenia z czasomierzem. */
  delay: 8,
  /** Tak daleko od Pixa da się je postawić i tyle miejsca potrzebuje. */
  reach: 5.5,
  room: 0.42,
  /** Zasięg zdalnego włączania. */
  remote: 45,
} as const;

/** Rozbudowa radia i część, której wymaga każda z nich. */
export const RADIO_MODS = {
  timer: 'keyController',
  remote: 'receiver',
  amp: 'speaker',
  shell: 'guideRail',
} as const satisfies Record<string, ItemId>;
export type RadioMod = keyof typeof RADIO_MODS;
export const RADIO_MOD_IDS = Object.keys(RADIO_MODS) as RadioMod[];

export const modsOf = (store: ItemStore, uid: string): readonly string[] => store.all[uid]?.mods ?? [];
export const hitsLeft = (store: ItemStore, uid: string): number =>
  (modsOf(store, uid).includes('shell') ? RADIO.toughHits : RADIO.hits) - (store.all[uid]?.hits ?? 0);

interface Playing {
  uid: string;
  loose: LooseItem;
  at: Vector3;
  rest: Quaternion;
  /** Od 1 do 0 po trafieniu: obudowa podskakuje i się kołysze. */
  shock: number;
  /** Czas do włączenia albo ujemny, gdy radio już gra. */
  wait: number;
  onGone: (() => void) | undefined;
}

export interface RadioWorld {
  scene: Scene;
  state: StoryState;
  swarm: MedusaSwarm;
  interactions: Interactions;
  ui: Pick<StoryUi, 'toast'>;
  pix: () => Vec2;
  floorAt: (x: number, z: number) => number;
  clearance: (x: number, z: number) => number;
  /** Rzeczy leżące obok, na które radio nie może trafić. */
  spots: () => readonly Vec2[];
  /** Pix stawia radio z plecaka w tym miejscu. Zwraca model stojący na ziemi. */
  place: (uid: string, at: Vec2) => Promise<LooseItem | undefined>;
  modelOf: (uid: string) => LooseItem | undefined;
  /** Radio rozpada się: odłamki, wrak i zapis. */
  smash: (uid: string, at: Vector3) => void;
  run: (action: () => Promise<void>) => void;
  save: () => void;
}

const RINGS = 3;

/** Stawianie, włączanie i niszczenie radia. Medusy lecą do grającego i strzelają, aż ucichnie. */
export class Radios {
  readonly #world: RadioWorld;
  readonly #playing = new Map<string, Playing>();
  readonly #rings: Mesh[];
  readonly #spot: Mesh;
  readonly #spotPaint: StandardMaterial;
  #placing: string | undefined;
  #aim: Vec2 | undefined;
  #time = 0;

  constructor(world: RadioWorld) {
    this.#world = world;
    const { scene } = world;
    const paintOf = (name: string, color: Color3): StandardMaterial => {
      const paint = new StandardMaterial(name, scene);
      paint.disableLighting = true;
      paint.emissiveColor = color;
      paint.alpha = 0.6;
      return paint;
    };
    const wave = paintOf('radio wave', new Color3(0.35, 0.95, 1));
    this.#spotPaint = paintOf('radio spot', new Color3(0.4, 1, 0.6));
    const ring = (name: string, paint: StandardMaterial, thickness: number): Mesh => {
      const mesh = CreateTorus(name, { diameter: 1, thickness, tessellation: 40 }, scene);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      (mesh as { material: Material | null }).material = paint;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      return mesh;
    };
    this.#rings = Array.from({ length: RINGS }, (_, index) => ring(`radio wave ${String(index)}`, wave, 0.03));
    this.#spot = ring('radio spot', this.#spotPaint, 0.06);
  }

  isOn(uid: string): boolean {
    return this.#playing.has(uid);
  }

  get isAnyOn(): boolean {
    return this.#playing.size > 0;
  }

  get isPlacing(): boolean {
    return this.#placing !== undefined;
  }

  // Stawianie

  /** Gracz wybrał „Postaw i włącz” i wskazuje teraz miejsce. */
  startPlacing(uid: string): void {
    this.#placing = uid;
    this.#aim = undefined;
    this.#world.ui.toast('radio.pick', 'quest');
  }

  cancelPlacing(): void {
    this.#placing = undefined;
    this.#spot.setEnabled(false);
  }

  /** Miejsce pod kursorem albo pod palcem. */
  hover(at: Vec2 | undefined): void {
    this.#aim = at;
  }

  isFree(at: Vec2): boolean {
    const { pix, clearance, spots } = this.#world;
    const from = pix();
    return (
      Math.hypot(at.x - from.x, at.z - from.z) <= RADIO.reach &&
      clearance(at.x, at.z) >= RADIO.room &&
      spots().every((spot) => Math.hypot(spot.x - at.x, spot.z - at.z) > 0.6)
    );
  }

  /** Dotknięcie podłogi podczas stawiania. Zwraca true, gdy je zużyło. */
  point(at: Vec2): boolean {
    const uid = this.#placing;
    if (uid === undefined) {
      return false;
    }
    if (!this.isFree(at)) {
      this.#world.ui.toast('radio.noSpot');
      return true;
    }
    this.cancelPlacing();
    this.#world.run(async () => {
      const loose = await this.#world.place(uid, at);
      if (loose !== undefined) {
        this.start(uid, loose);
      }
    });
    return true;
  }

  // Granie

  start(uid: string, loose: LooseItem, options: { range?: number; most?: number; onGone?: () => void } = {}): void {
    if (this.#playing.has(uid)) {
      return;
    }
    const { store } = this.#world.state.bin;
    const mods = modsOf(store, uid);
    this.#playing.set(uid, {
      uid,
      loose,
      at: loose.node.position.clone(),
      rest: loose.node.rotationQuaternion?.clone() ?? Quaternion.Identity(),
      shock: 0,
      wait: options.onGone === undefined && mods.includes('timer') ? RADIO.delay : 0,
      onGone: options.onGone,
    });
    const range = options.range ?? (mods.includes('amp') ? RADIO.loudRange : RADIO.range);
    this.#range.set(uid, { range, most: options.most ?? 3 });
  }

  readonly #range = new Map<string, { range: number; most: number }>();

  /** Wyłączenie zwalnia Medusy: wracają do tropu Pixa albo na patrol. */
  stop(uid: string): void {
    const radio = this.#playing.get(uid);
    if (radio === undefined) {
      return;
    }
    this.#playing.delete(uid);
    this.#range.delete(uid);
    this.#world.swarm.silence(uid);
    if (!radio.loose.node.isDisposed()) {
      radio.loose.node.position.copyFrom(radio.at);
      radio.loose.node.rotationQuaternion = radio.rest;
    }
  }

  #hit(uid: string): void {
    const radio = this.#playing.get(uid);
    const { store } = this.#world.state.bin;
    const item = store.all[uid];
    if (radio === undefined || item === undefined) {
      return;
    }
    item.hits = (item.hits ?? 0) + 1;
    radio.shock = 1;
    cue('step.bolt', radio.at);
    if (hitsLeft(store, uid) > 0) {
      this.#world.save();
      return;
    }
    const { at, onGone } = radio;
    this.stop(uid);
    cue('drop.land', at);
    this.#world.smash(uid, at);
    this.#world.save();
    onGone?.();
  }

  /** Czynności stojącego radia: włączanie, wyłączanie i pilot. */
  addControls(uid: string, at: Vec2, subject: { id: string; name: TextKey }, press: (action: () => void) => void): void {
    const { interactions, state, ui } = this.#world;
    const isWhole = (): boolean => hitsLeft(state.bin.store, uid) > 0;
    const main = (): (Vec2 & { yaw: number }) | undefined => interactions.get(`item ${uid}`)?.approach;
    const start = (): void => {
      const loose = this.#world.modelOf(uid);
      if (loose !== undefined) {
        this.start(uid, loose);
      }
    };
    interactions.add({
      id: `lure ${uid}`,
      kind: 'other',
      subject,
      x: at.x,
      z: at.z,
      pickRadius: 0,
      reach: 2.2,
      get approach() {
        return main() ?? { ...at, yaw: 0 };
      },
      label: () => (handsBusy(state) || !isWhole() ? undefined : this.isOn(uid) ? 'radio.off' : 'radio.switch'),
      perform: () => {
        press(() => {
          if (this.isOn(uid)) {
            this.stop(uid);
          } else {
            start();
            ui.toast(modsOf(state.bin.store, uid).includes('timer') ? 'radio.timed' : 'radio.on');
          }
        });
      },
    });
    if (modsOf(state.bin.store, uid).includes('remote')) {
      const { pix } = this.#world;
      interactions.add({
        id: `remote ${uid}`,
        kind: 'other',
        subject: { id: `remote ${uid}`, name: 'item.radio' },
        x: at.x,
        z: at.z,
        pickRadius: 0,
        reach: RADIO.remote,
        label: () => {
          const from = pix();
          return this.isOn(uid) || !isWhole() || Math.hypot(from.x - at.x, from.z - at.z) < 2.4 ? undefined : 'radio.remote';
        },
        perform: start,
      });
    }
  }

  removeControls(uid: string): void {
    this.stop(uid);
    this.#world.interactions.remove(`lure ${uid}`);
    this.#world.interactions.remove(`remote ${uid}`);
  }

  update(dt: number): void {
    const { swarm, floorAt } = this.#world;
    this.#time += dt;
    this.#spot.setEnabled(this.#placing !== undefined && this.#aim !== undefined);
    if (this.#aim !== undefined && this.#placing !== undefined) {
      const { x, z } = this.#aim;
      this.#spot.position.set(x, floorAt(x, z) + 0.05, z);
      const isFree = this.isFree(this.#aim);
      this.#spotPaint.emissiveColor.set(isFree ? 0.4 : 1, isFree ? 1 : 0.3, isFree ? 0.6 : 0.25);
    }
    const first = [...this.#playing.values()].find(({ wait }) => wait <= 0);
    for (const [index, ring] of this.#rings.entries()) {
      ring.setEnabled(first !== undefined);
      if (first !== undefined) {
        const share = (this.#time / 1.6 + index / RINGS) % 1;
        ring.position.copyFrom(first.at).addInPlaceFromFloats(0, 0.2, 0);
        ring.scaling.setAll(0.4 + 2.6 * share);
        ring.visibility = 1 - share;
      }
    }
    for (const radio of [...this.#playing.values()]) {
      const { uid, loose, at, rest } = radio;
      if (loose.node.isDisposed()) {
        this.stop(uid);
        continue;
      }
      if (radio.wait > 0) {
        radio.wait -= dt;
        if (radio.wait > 0) {
          continue;
        }
      }
      const { range, most } = this.#range.get(uid) ?? { range: RADIO.range, most: 3 };
      swarm.sound(uid, new Vector3(at.x, at.y + loose.half.y, at.z), range, most, () => {
        this.#hit(uid);
      });
      radio.shock = Math.max(0, radio.shock - dt * 2.4);
      const hurt = (this.#world.state.bin.store.all[uid]?.hits ?? 0) * 0.05;
      const shake = 0.004 + 0.05 * radio.shock;
      loose.node.position.set(at.x + shake * Math.sin(this.#time * 53), at.y + 0.09 * Math.sin(Math.PI * radio.shock), at.z);
      // Im więcej trafień, tym bardziej radio się przechyla.
      loose.node.rotationQuaternion = rest.multiply(
        Quaternion.RotationYawPitchRoll(0, hurt + 0.25 * radio.shock, 0.12 * Math.sin(this.#time * 23) * radio.shock),
      );
    }
  }
}
