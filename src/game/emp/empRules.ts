import type { TextKey } from '../../i18n/index.js';
import { itemInSlot, type ItemStore } from '../items/store.js';

/** Balans EMP. Sekundy i metry, wartości robocze. */
export const EMP = {
  /** Impuls we wszystkie strony. Pix też jest w jego zasięgu. */
  pulse: {
    charge: 0.75,
    wave: 0.7,
    radius: 9.5,
    /** Każda Medusa odzyskuje sprawność po innym czasie. Najszybsza tuż przed Pixem. */
    stun: [2.9, 8.5] as const,
    self: 3.4,
    cooldown: 16,
  },
  /** Skupiony strumień w jedną Medusę. */
  beam: { charge: 0.35, hold: 0.5, fade: 0.35, range: 15, stun: 9, cooldown: 5 },
  /** Tak blisko dotknięcia, jako część wysokości ekranu, musi być środek Medusy. */
  pick: 0.13,
  pickTouch: 0.19,
} as const;

export type EmpMode = 'pulse' | 'beam';

/** Moduł skupiający na głowicy zmienia działanie i chroni Pixa. */
export const empMode = (store: ItemStore, uid: string): EmpMode =>
  itemInSlot(store, uid, 'focus') === undefined ? 'pulse' : 'beam';

export interface TargetView {
  distance: number;
  isBlocked: boolean;
  isStunned: boolean;
}

/** Dlaczego nie da się teraz trafić tej Medusy. Undefined oznacza, że strzał jest możliwy. */
export function targetProblem(
  { distance, isBlocked, isStunned }: TargetView,
  wait: number,
): TextKey | undefined {
  if (wait > 0) {
    return 'emp.charging';
  }
  if (isStunned) {
    return 'emp.stunned';
  }
  if (distance > EMP.beam.range) {
    return 'emp.far';
  }
  return isBlocked ? 'emp.blocked' : undefined;
}
