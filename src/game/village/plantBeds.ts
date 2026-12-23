/** Kępy jednego gatunku w jednym sektorze, pogrupowane w kwadraty. */
export interface PlantBed {
  place: Float32Array;
  look: Uint8Array;
  starts: Uint32Array;
}

/** Kolejność kęp w kwadracie od 0 do 1, wpisana w wygląd zamiast losowej fazy wiatru. */
export function rank(
  look: Uint8Array,
  starts: Uint32Array,
  scale: number,
  isFixed: boolean,
): void {
  for (let patch = 0; patch + 1 < starts.length; patch++) {
    const from = starts[patch] ?? 0;
    const size = (starts[patch + 1] ?? 0) - from;
    for (let i = 0; i < size; i++) {
      const at = (from + i) * 4 + 3;
      // Stałe kępy zachowują małą losową fazę, żeby nie kołysały się równo.
      const value = isFixed ? 0 : 2 + (253 * scale * i) / size;
      look[at] = Math.round(value);
    }
  }
}

/** Gładki szum od 0 do 1 o fali 1, bez śladów siatki widocznych na łące. */
function noise(x: number, z: number): number {
  const column = Math.floor(x);
  const row = Math.floor(z);
  const corner = (i: number, k: number): number => {
    const value = Math.sin((column + i) * 127.1 + (row + k) * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const u = smooth(x - column);
  const v = smooth(z - row);
  const top = corner(0, 0) * (1 - u) + corner(1, 0) * u;
  const bottom = corner(0, 1) * (1 - u) + corner(1, 1) * u;
  return top * (1 - v) + bottom * v;
}

/** Fala płatów w metrach i większych plam, w których w ogóle rosną kwiaty. */
const PATCH_WAVE = 4.6;
const MEADOW_WAVE = 17;

/**
 * Zostawia kwiaty w gęstych, nieregularnych płatach, a między nimi spokojną trawę. Rozsiane
 * pojedynczo zmieniały łąkę w szum barwnych kropek. Pojedyncze sztuki zostają na skraju płatu.
 */
export function keepPatches({ place, look, starts }: PlantBed, seed: number): PlantBed {
  const chosen: number[] = [];
  const bounds = new Uint32Array(starts.length);
  for (let patch = 0; patch + 1 < starts.length; patch++) {
    for (let i = starts[patch] ?? 0; i < (starts[patch + 1] ?? 0); i++) {
      const x = place[i * 4] ?? 0;
      const z = place[i * 4 + 2] ?? 0;
      const dense =
        noise(x / PATCH_WAVE + seed, z / PATCH_WAVE - seed) * 0.62 +
        noise(x / MEADOW_WAVE - seed, z / MEADOW_WAVE + seed) * 0.5;
      const own = (look[i * 4 + 1] ?? 0) / 255;
      if (dense + (own - 0.5) * 0.2 > 0.6) {
        chosen.push(i);
      }
    }
    bounds[patch + 1] = chosen.length;
  }
  const kept: PlantBed = {
    place: new Float32Array(chosen.length * 4),
    look: new Uint8Array(chosen.length * 4),
    starts: bounds,
  };
  for (const [to, from] of chosen.entries()) {
    kept.place.set(place.subarray(from * 4, from * 4 + 4), to * 4);
    kept.look.set(look.subarray(from * 4, from * 4 + 4), to * 4);
  }
  return kept;
}
