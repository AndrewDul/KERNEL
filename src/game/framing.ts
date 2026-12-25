import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Vector3 as Vector } from '@babylonjs/core/Maths/math.vector.js';
import type { Orbit } from './cameraRig.js';

/** Wolna część ekranu od −1 do 1, po odjęciu paneli, kontrolek i bezpiecznych brzegów. */
export interface FreeArea {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** Wolna część ekranu jako tekst. Zmiana oznacza, że kadr trzeba dobrać od nowa. */
export const areaKey = ({ left, right, bottom, top }: FreeArea): string[] =>
  [left, right, bottom, top].map((value) => value.toFixed(2));

export const WHOLE_SCREEN: FreeArea = { left: -1, right: 1, bottom: -1, top: 1 };

/** Kierunek, z którego kamera może oglądać scenę, w radianach. */
export interface View {
  yaw: number;
  pitch: number;
}

/** Bryła, która może zasłonić pracę, na przykład głowa Pixa. */
export interface Blocker {
  center: Vector3;
  radius: number;
}

export interface Framing {
  /** Wszystko, co musi się zmieścić w wolnej części ekranu. */
  points: readonly Vector3[];
  /** Miejsca, których nic nie może zasłonić. Zwykle część `points`. */
  work?: readonly Vector3[];
  blockers?: readonly Blocker[];
  area?: FreeArea;
  aspect: number;
  /** Najmniejsza wysokość kadru w metrach. */
  least?: number;
  /** Zapas wokół punktów jako część kadru. */
  margin?: number;
  /** Najniższy punkt stoi na dolnym brzegu wolnej części, a zapas zostaje u góry. */
  isGrounded?: boolean;
}

/** Położenie punktu na płaszczyźnie obrazu i jego odległość w stronę kamery, w metrach. */
export function onView({ yaw, pitch }: View, { x, y, z }: { x: number; y: number; z: number }): {
  u: number;
  v: number;
  near: number;
} {
  const along = x * Math.sin(yaw) + z * Math.cos(yaw);
  return {
    u: x * Math.cos(yaw) - z * Math.sin(yaw),
    v: y * Math.cos(pitch) - along * Math.sin(pitch),
    near: y * Math.sin(pitch) + along * Math.cos(pitch),
  };
}

/** Kadr z danego kierunku, w którym wszystkie punkty mieszczą się w wolnej części ekranu. */
export function fitView(view: View, framing: Framing): Orbit {
  const { points, area = WHOLE_SCREEN, aspect, least = 0, margin = 0.06, isGrounded = false } = framing;
  const spots = points.map((point) => onView(view, point));
  const low = { u: Math.min(...spots.map(({ u }) => u)), v: Math.min(...spots.map(({ v }) => v)) };
  const high = { u: Math.max(...spots.map(({ u }) => u)), v: Math.max(...spots.map(({ v }) => v)) };
  const share = 1 - 2 * margin;
  const height = Math.max(
    least,
    (2 * (high.v - low.v)) / ((area.top - area.bottom) * share),
    (2 * (high.u - low.u)) / ((area.right - area.left) * share * aspect),
  );
  // Środek punktów trafia w środek wolnej części ekranu.
  const u = (low.u + high.u) / 2 - ((area.left + area.right) / 4) * height * aspect;
  const v = isGrounded
    ? low.v - (area.bottom * height) / 2
    : (low.v + high.v) / 2 - ((area.bottom + area.top) / 4) * height;
  const near = spots.reduce((sum, spot) => sum + spot.near, 0) / Math.max(1, spots.length);
  const { yaw, pitch } = view;
  const along = near * Math.cos(pitch) - v * Math.sin(pitch);
  const center = new Vector(
    u * Math.cos(yaw) + along * Math.sin(yaw),
    v * Math.cos(pitch) + near * Math.sin(pitch),
    -u * Math.sin(yaw) + along * Math.cos(yaw),
  );
  return { center, yaw, pitch, size: height * Math.min(1, aspect) };
}

/** Jak głęboko, w metrach obrazu, punkty pracy chowają się za przeszkodami. Zero to pełna widoczność. */
export function hiddenBy(view: View, work: readonly Vector3[], blockers: readonly Blocker[]): number {
  let hidden = 0;
  for (const point of work) {
    const spot = onView(view, point);
    for (const { center, radius } of blockers) {
      const block = onView(view, center);
      if (block.near > spot.near) {
        hidden += Math.max(0, radius - Math.hypot(block.u - spot.u, block.v - spot.v));
      }
    }
  }
  return hidden;
}

/** Pierwszy kierunek z listy, który niczego nie zasłania, a gdy takiego nie ma, najlepszy z nich. */
export function chooseView(views: readonly View[], { work, points, blockers = [] }: Framing): View {
  let best = views[0] ?? { yaw: 0, pitch: 0.6 };
  let bestHidden = Infinity;
  for (const view of views) {
    const hidden = hiddenBy(view, work ?? points, blockers);
    if (hidden < bestHidden - 1e-3) {
      best = view;
      bestHidden = hidden;
    }
    if (hidden < 1e-3) {
      break;
    }
  }
  return best;
}

/** Głowa Pixa jako kula: środek nad kością i trochę przed nią, promień z siatki modelu. */
export function headBlocker(bone: Vector3, yaw: number): Blocker {
  return {
    center: bone.add(new Vector(0.1 * Math.sin(yaw), 0.34, 0.1 * Math.cos(yaw))),
    radius: 0.45,
  };
}
