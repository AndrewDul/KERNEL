import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MorphTarget } from '@babylonjs/core/Morph/morphTarget.js';
import type { Node } from '@babylonjs/core/node.js';

/** `influence` to siła ugięcia siatki, na przykład materaca pod ciężarem postaci. */
export type ClipProperty = 'position' | 'rotationQuaternion' | 'scaling' | 'influence';

export interface Channel {
  /** Nazwa węzła. Dla `influence` nazwa siatki i numer ugięcia, na przykład `Mattress#0`. */
  node: string;
  property: ClipProperty;
  /** Chwile kluczy w sekundach od początku klipu. */
  times: Float32Array;
  values: Float32Array;
  size: 1 | 3 | 4;
}

/** Niezmienne dane jednego ruchu. Wszystkie kopie modelu korzystają z tych samych tablic. */
export interface Clip {
  name: string;
  duration: number;
  channels: readonly Channel[];
}

export type ClipLibrary = ReadonlyMap<string, Clip>;

/**
 * Przejmuje klipy z wczytanego modelu. Klucze paczek zaczynają się od 1/24 s, więc pusty
 * początek jest pomijany i pętle odtwarzają się bez zatrzymania.
 */
export function takeClips(container: AssetContainer): ClipLibrary {
  const clips = new Map<string, Clip>();
  const morphNames = new Map<MorphTarget, string>();
  for (const { name, morphTargetManager: morphs } of container.meshes) {
    for (let index = 0; index < (morphs?.numTargets ?? 0); index++) {
      const target = morphs?.getTarget(index);
      if (target !== undefined) {
        morphNames.set(target, morphKey(name, index));
      }
    }
  }
  for (const group of container.animationGroups) {
    const raw = group.targetedAnimations.map(({ target, animation }) => {
      const keys = animation.getKeys() as {
        frame: number;
        value: Vector3 | Quaternion | number;
      }[];
      const property = animation.targetProperty as ClipProperty;
      const size = property === 'rotationQuaternion' ? 4 : property === 'influence' ? 1 : 3;
      const times = new Float32Array(keys.length);
      const values = new Float32Array(keys.length * size);
      for (const [index, { frame, value }] of keys.entries()) {
        times[index] = frame / animation.framePerSecond;
        if (typeof value === 'number') {
          values[index] = value;
        } else {
          value.toArray(values, index * size);
        }
      }
      const node =
        target instanceof MorphTarget
          ? (morphNames.get(target) ?? target.name)
          : (target as Node).name;
      return { node, property, times, values, size } satisfies Channel;
    });
    const start = Math.min(...raw.map(({ times }) => times[0] ?? 0));
    const end = Math.max(...raw.map(({ times }) => times.at(-1) ?? 0));
    for (const { times } of raw) {
      for (let i = 0; i < times.length; i++) {
        times[i] = (times[i] ?? 0) - start;
      }
    }
    clips.set(group.name, { name: group.name, duration: end - start, channels: raw });
  }
  for (const group of [...container.animationGroups]) {
    group.dispose();
  }
  container.animationGroups.length = 0;
  return clips;
}

/** Nazwa ugięcia siatki w klipach. */
export function morphKey(mesh: string, index: number): string {
  return `${mesh}#${String(index)}`;
}

/** Wartość kanału w chwili `time`, zapisana do `out` od miejsca 0. */
export function sampleChannel(channel: Channel, time: number, out: Float32Array): void {
  const { times, values, size } = channel;
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((times[middle] ?? 0) <= time) {
      low = middle;
    } else {
      high = middle;
    }
  }
  const from = times[low] ?? 0;
  const span = (times[high] ?? 0) - from;
  const share = span <= 0 ? 0 : Math.max(0, Math.min(1, (time - from) / span));
  const a = low * size;
  const b = high * size;
  let sign = 1;
  if (size === 4) {
    let dot = 0;
    for (let i = 0; i < 4; i++) {
      dot += (values[a + i] ?? 0) * (values[b + i] ?? 0);
    }
    sign = dot < 0 ? -1 : 1;
  }
  for (let i = 0; i < size; i++) {
    out[i] = (values[a + i] ?? 0) * (1 - share) + (values[b + i] ?? 0) * share * sign;
  }
}
