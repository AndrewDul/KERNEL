import { DEVICES, type DeviceId } from '../devices/devices.config.js';
import type { Vec2 } from '../movement.js';
import type { JournalId } from './journal.js';
import { PLACES } from './places.js';

interface Spot extends Vec2 {
  radius: number;
  entries: readonly JournalId[];
}

/** Z tej odległości w metrach Pix dobrze widzi urządzenie. */
const DEVICE_RADIUS = 4;

const DEVICE_ENTRIES: Readonly<Record<DeviceId, JournalId>> = {
  NPC_PRINTER: 'printer',
  NPC_CALCULATOR: 'calculator',
  VENDING_01: 'vending',
  VENDING_02: 'vending',
  VENDING_03: 'vending',
  CRT_99: 'screen99',
  CRT_404: 'screen404',
  CRT_UPDATE: 'screenUpdate',
  LCD_BROKEN: 'screenBroken',
};

/** Miejsca, które Pix opisuje w dzienniku, gdy pierwszy raz do nich dojdzie. */
export const JOURNAL_SPOTS: readonly Spot[] = [
  { ...PLACES.note, radius: 7, entries: ['edge'] },
  // Platforma strażnika.
  { x: 43.4, z: -52.1, radius: 9, entries: ['corner', 'guardian'] },
  // Plac przed drzwiami kontenera.
  { x: 30.5, z: 30, radius: 8, entries: ['container'] },
  // Pierwsze pokoje jaskiń C02 i C03, tuż za wejściem.
  { x: 49, z: -0.5, radius: 3, entries: ['caveEast'] },
  { x: 50.7, z: 14.9, radius: 3, entries: ['caveSouth'] },
  ...DEVICES.map(({ id, x, z }) => ({
    x,
    z,
    radius: DEVICE_RADIUS,
    entries: [DEVICE_ENTRIES[id]],
  })),
];

/** Wpisy o miejscach, przy których stoi Pix. */
export function entriesAt({ x, z }: Vec2): JournalId[] {
  return JOURNAL_SPOTS.filter(
    (spot) => Math.hypot(spot.x - x, spot.z - z) <= spot.radius,
  ).flatMap(({ entries }) => entries);
}
