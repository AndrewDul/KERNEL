import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import {
  sampleChannel,
  type Channel,
  type Clip,
  type ClipLibrary,
  type ClipProperty,
} from './clips.js';

export interface PlayOptions {
  loop?: boolean;
  /** Czas przejścia z poprzedniego ruchu w sekundach. */
  fade?: number;
  speed?: number;
  /** Miejsce startu od 0 do 1. Różne fazy zapobiegają synchronizacji postaci. */
  phase?: number;
}

interface Layer {
  clip: Clip;
  slots: Int16Array;
  time: number;
  speed: number;
  loop: boolean;
  weight: number;
}

interface Slot {
  node: TransformNode;
  property: Exclude<ClipProperty, 'influence'>;
}

/**
 * Odtwarza klipy na węzłach jednej kopii modelu. W odróżnieniu od AnimationGroup nie wymaga
 * kopiowania klipów, trzyma pozę po zakończonym ruchu i pozwala nałożyć ruch części ciała
 * (ogon, powieki) na ruch całego. Niewidoczna postać po prostu nie wywołuje `apply`.
 */
export class ClipMixer {
  readonly #clips: ClipLibrary;
  readonly #slots: Slot[] = [];
  readonly #clipSlots = new Map<string, Int16Array>();
  readonly #sum: Float32Array;
  readonly #weights: Float32Array;
  readonly #sample = new Float32Array(4);
  /** Ruchy całego ciała. Ostatni jest bieżący, wcześniejsze zanikają. */
  #layers: Layer[] = [];
  #overlays: Layer[] = [];
  #fadeRate = Infinity;

  constructor(clips: ClipLibrary, nodes: ReadonlyMap<string, TransformNode>) {
    this.#clips = clips;
    const known = new Map<string, number>();
    for (const clip of clips.values()) {
      const slots = new Int16Array(clip.channels.length);
      for (const [index, { node: name, property }] of clip.channels.entries()) {
        if (property === 'influence') {
          throw new Error(`Klip ${clip.name} ugina siatkę, a tu działają tylko ruchy kości.`);
        }
        const key = `${name}|${property}`;
        let slot = known.get(key);
        if (slot === undefined) {
          const node = nodes.get(name);
          if (node === undefined) {
            throw new Error(`Klip ${clip.name} porusza nieistniejącym węzłem ${name}.`);
          }
          slot = this.#slots.length;
          this.#slots.push({ node, property });
          known.set(key, slot);
        }
        slots[index] = slot;
      }
      this.#clipSlots.set(clip.name, slots);
    }
    this.#sum = new Float32Array(this.#slots.length * 4);
    this.#weights = new Float32Array(this.#slots.length);
  }

  get current(): string | undefined {
    return this.#layers.at(-1)?.clip.name;
  }

  /** Czas od początku bieżącego klipu w sekundach, liczony z tempem odtwarzania. */
  get time(): number {
    return this.#layers.at(-1)?.time ?? 0;
  }

  get isFinished(): boolean {
    const layer = this.#layers.at(-1);
    return layer !== undefined && !layer.loop && layer.time >= layer.clip.duration;
  }

  /** Rozpoczyna ruch. Trwająca pętla o tej samej nazwie gra dalej, zmienia się tylko tempo. */
  play(name: string, options: PlayOptions = {}): void {
    const { loop = true, fade = 0.2, speed = 1, phase = 0 } = options;
    const current = this.#layers.at(-1);
    if (loop && current?.loop === true && current.clip.name === name) {
      current.speed = speed;
      return;
    }
    const layer = this.#createLayer(name, loop, speed, phase);
    layer.weight = current === undefined || fade <= 0 ? 1 : 0;
    this.#fadeRate = fade <= 0 ? Infinity : 1 / fade;
    if (fade <= 0) {
      this.#layers.length = 0;
    }
    this.#layers.push(layer);
  }

  /** Nakłada jednorazowo ruch części ciała, na przykład mrugnięcie. */
  overlay(name: string): void {
    if (!this.#overlays.some(({ clip }) => clip.name === name)) {
      this.#overlays.push(this.#createLayer(name, false, 1, 0));
    }
  }

  advance(dt: number): void {
    const current = this.#layers.at(-1);
    for (const layer of this.#layers) {
      step(layer, dt);
      const change = this.#fadeRate === Infinity ? 1 : this.#fadeRate * dt;
      layer.weight =
        layer === current
          ? Math.min(1, layer.weight + change)
          : Math.max(0, layer.weight - change);
    }
    if (this.#layers.length > 1) {
      this.#layers = this.#layers.filter((layer) => layer === current || layer.weight > 0);
    }
    for (const layer of this.#overlays) {
      step(layer, dt);
      // Początek i koniec nakładki łagodnie przechodzą w ruch całego ciała.
      const edge = Math.min(layer.time, layer.clip.duration - layer.time) / OVERLAY_FADE;
      layer.weight = Math.max(0, Math.min(1, edge));
    }
    if (this.#overlays.length > 0) {
      this.#overlays = this.#overlays.filter(({ time, clip }) => time < clip.duration);
    }
  }

  /** Zapisuje wynikową pozę do węzłów modelu. */
  apply(): void {
    const sum = this.#sum;
    const weights = this.#weights;
    const sample = this.#sample;
    sum.fill(0);
    weights.fill(0);
    for (const { clip, slots, time, weight } of this.#layers) {
      for (let i = 0; i < clip.channels.length; i++) {
        const channel = clip.channels[i];
        if (channel === undefined || weight <= 0) {
          continue;
        }
        const slot = slots[i] ?? 0;
        sampleChannel(channel, time, sample);
        add(sum, slot * 4, sample, channel.size, weight);
        weights[slot] = (weights[slot] ?? 0) + weight;
      }
    }
    for (let slot = 0; slot < this.#slots.length; slot++) {
      const total = weights[slot] ?? 0;
      if (total > 0) {
        for (let i = slot * 4; i < slot * 4 + 4; i++) {
          sum[i] = (sum[i] ?? 0) / total;
        }
      }
    }
    for (const { clip, slots, time, weight } of this.#overlays) {
      for (const [i, channel] of clip.channels.entries()) {
        const slot = slots[i] ?? 0;
        sampleChannel(channel, time, sample);
        for (let k = slot * 4; k < slot * 4 + 4; k++) {
          sum[k] = (sum[k] ?? 0) * (1 - weight);
        }
        add(sum, slot * 4, sample, channel.size, weight);
      }
    }
    for (const [slot, { node, property }] of this.#slots.entries()) {
      if ((weights[slot] ?? 0) === 0) {
        continue;
      }
      if (property === 'rotationQuaternion') {
        node.rotationQuaternion ??= new Quaternion();
        Quaternion.FromArrayToRef(sum, slot * 4, node.rotationQuaternion);
        node.rotationQuaternion.normalize();
      } else {
        Vector3.FromArrayToRef(sum, slot * 4, node[property]);
      }
    }
  }

  update(dt: number): void {
    this.advance(dt);
    this.apply();
  }

  #createLayer(name: string, loop: boolean, speed: number, phase: number): Layer {
    const clip = this.#clips.get(name);
    const slots = this.#clipSlots.get(name);
    if (clip === undefined || slots === undefined) {
      throw new Error(`Model nie ma animacji ${name}.`);
    }
    return { clip, slots, time: phase * clip.duration, speed, loop, weight: 0 };
  }
}

const OVERLAY_FADE = 0.12;

function step(layer: Layer, dt: number): void {
  const { duration } = layer.clip;
  layer.time += dt * layer.speed;
  layer.time = layer.loop ? layer.time % duration : Math.min(duration, layer.time);
}

/** Dodaje próbkę z wagą. Kwaterniony q i −q to ten sam obrót, więc wybierany jest bliższy. */
function add(
  sum: Float32Array,
  at: number,
  sample: Float32Array,
  size: Channel['size'],
  weight: number,
): void {
  let share = weight;
  if (size === 4) {
    let dot = 0;
    for (let i = 0; i < 4; i++) {
      dot += (sum[at + i] ?? 0) * (sample[i] ?? 0);
    }
    if (dot < 0) {
      share = -weight;
    }
  }
  for (let i = 0; i < size; i++) {
    sum[at + i] = (sum[at + i] ?? 0) + (sample[i] ?? 0) * share;
  }
}
