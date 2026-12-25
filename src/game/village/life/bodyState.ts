import type { ItemId } from '../../items/defs.js';

/** Części ciała, które da się wymienić w pracowni. Wtyczka z przewodem nie jest żadną z nich i zawsze zostaje. */
export const BODY_SLOTS = ['head', 'torso', 'arms', 'legs'] as const;
export type BodySlot = (typeof BODY_SLOTS)[number];

export interface Variant {
  id: string;
  slot: BodySlot;
  /** Rzecz w magazynie. Oryginał nie jest rzeczą, tylko wisi na stojaku. */
  item?: ItemId;
  /** Długość kończyny albo wielkość części względem oryginału. */
  length: number;
  width: number;
  /** Wpływ na grę: prędkość, zasięg dłoni w metrach i miejsce w skrzyni łodzi. */
  speed?: number;
  reach?: number;
}

/** Zakresy sprawdzone z animacjami. Parametry to wartości robocze. */
export const VARIANTS: readonly Variant[] = [
  { id: 'head', slot: 'head', length: 1, width: 1 },
  { id: 'headScout', slot: 'head', item: 'bodyHeadScout', length: 1, width: 1 },
  { id: 'torso', slot: 'torso', length: 1, width: 1 },
  { id: 'torsoCargo', slot: 'torso', item: 'bodyTorsoCargo', length: 1, width: 1.1 },
  { id: 'arms', slot: 'arms', length: 1, width: 1 },
  { id: 'armsGrip', slot: 'arms', item: 'bodyArmGrip', length: 1.14, width: 1.12, reach: 0.08 },
  { id: 'legs', slot: 'legs', length: 1, width: 1 },
  { id: 'legsTrail', slot: 'legs', item: 'bodyLegTrail', length: 1.16, width: 1.08, speed: 0.12 },
];

/** Lakiery: barwa liniowa mnożnika dla skorup i akcentów oraz połysk. Pierwszy to fabryczny. */
export const PAINTS = [
  { id: 'factory', shell: [1, 1, 1], accent: [1, 1, 1], gloss: 0 },
  { id: 'mint', shell: [0.62, 0.95, 0.82], accent: [0.35, 0.9, 1.1], gloss: 0 },
  { id: 'amber', shell: [1.02, 0.82, 0.5], accent: [2.0, 0.75, 0.2], gloss: 0 },
  { id: 'graphite', shell: [0.26, 0.29, 0.34], accent: [0.5, 1.6, 1.4], gloss: 0.12 },
  { id: 'poppy', shell: [0.98, 0.42, 0.34], accent: [1.6, 1.4, 1.2], gloss: -0.1 },
] as const;
export type PaintId = (typeof PAINTS)[number]['id'];

export interface BodyState {
  head: string;
  torso: string;
  arms: string;
  legs: string;
  paint: PaintId;
}

export const newBody = (): BodyState => ({ head: 'head', torso: 'torso', arms: 'arms', legs: 'legs', paint: 'factory' });

export const variantOf = (body: BodyState, slot: BodySlot): Variant =>
  VARIANTS.find((variant) => variant.id === body[slot] && variant.slot === slot) ??
  VARIANTS.find((variant) => variant.slot === slot) ?? { id: slot, slot, length: 1, width: 1 };

export function parseBody(value: unknown): BodyState {
  const body = newBody();
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  for (const slot of BODY_SLOTS) {
    const id = saved[slot];
    if (typeof id === 'string' && VARIANTS.some((variant) => variant.id === id && variant.slot === slot)) {
      body[slot] = id;
    }
  }
  const paint = PAINTS.find(({ id }) => id === saved['paint']);
  if (paint !== undefined) {
    body.paint = paint.id;
  }
  return body;
}
