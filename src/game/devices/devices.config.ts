import type { BoxFootprint } from '../structures.js';
import type { Vec2 } from '../movement.js';

/**
 * Dziewięć urządzeń The Bin. Położenia są stałe, w układzie mapy opisanym w pliku
 * population.config.ts, a kąt 0 to przód w stronę +Z.
 */
export type DeviceModel =
  | 'NPC_Printer'
  | 'NPC_Calculator'
  | 'Vending'
  | 'CRT_99'
  | 'CRT_404'
  | 'CRT_Update'
  | 'LCD_Broken';

export type DeviceId =
  | 'NPC_PRINTER'
  | 'NPC_CALCULATOR'
  | 'VENDING_01'
  | 'VENDING_02'
  | 'VENDING_03'
  | 'CRT_99'
  | 'CRT_404'
  | 'CRT_UPDATE'
  | 'LCD_BROKEN';

export interface DeviceConfig extends Vec2 {
  id: DeviceId;
  model: DeviceModel;
  yawDegrees: number;
  /** Strona, z której podchodzi Pix, żeby nie zasłaniał urządzenia przed kamerą. */
  side: -1 | 1;
  /** Przesunięcie efektów od 0 do 1, żeby urządzenia nie działały jednocześnie. */
  phase: number;
}

export const DEVICES: readonly DeviceConfig[] = [
  // Pod północną ścianą, kilka kroków na wschód od wejścia do domu Patcha.
  {
    id: 'NPC_PRINTER',
    model: 'NPC_Printer',
    x: -37.6,
    z: -44.5,
    yawDegrees: 22,
    side: -1,
    phase: 0.37,
  },
  // Lewy dolny róg szkicu mapy.
  {
    id: 'NPC_CALCULATOR',
    model: 'NPC_Calculator',
    x: -37.1,
    z: 40,
    yawDegrees: 70,
    side: 1,
    phase: 0.61,
  },
  // Północny wschód, przy zejściu na platformę.
  {
    id: 'VENDING_01',
    model: 'Vending',
    x: 20.7,
    z: -44.7,
    yawDegrees: 52,
    side: 1,
    phase: 0.13,
  },
  // Zachodnia ściana w połowie wysokości mapy.
  {
    id: 'VENDING_02',
    model: 'Vending',
    x: -29.5,
    z: -9.7,
    yawDegrees: 68,
    side: 1,
    phase: 0.52,
  },
  // Południe, przy zwale Z14, niedaleko drogi do kontenera.
  {
    id: 'VENDING_03',
    model: 'Vending',
    x: 12.4,
    z: 32.2,
    yawDegrees: 24,
    side: -1,
    phase: 0.86,
  },
  {
    id: 'CRT_99',
    model: 'CRT_99',
    x: -6.23,
    z: -27.38,
    yawDegrees: 20,
    side: -1,
    phase: 0.855,
  },
  {
    id: 'CRT_404',
    model: 'CRT_404',
    x: 14.23,
    z: 20.94,
    yawDegrees: 34,
    side: -1,
    phase: 0.226,
  },
  {
    id: 'CRT_UPDATE',
    model: 'CRT_Update',
    x: -20.54,
    z: 31.9,
    yawDegrees: 46,
    side: 1,
    phase: 0.597,
  },
  {
    id: 'LCD_BROKEN',
    model: 'LCD_Broken',
    x: -1.85,
    z: 12.3,
    yawDegrees: 44,
    side: 1,
    phase: 0.968,
  },
];

/** Wymiary z węzłów COL_Body, Approach, Interact i LookAt w plikach GLB. */
interface DeviceShape {
  halfX: number;
  halfZ: number;
  height: number;
  /** Odległości przed środkiem urządzenia. */
  approach: number;
  look: { y: number; z: number };
}

const CRT = {
  halfX: 0.462,
  halfZ: 0.465,
  approach: 1.485,
  look: { y: 0.65, z: 0.42 },
};

export const DEVICE_SHAPES: Readonly<Record<DeviceModel, DeviceShape>> = {
  NPC_Printer: {
    halfX: 0.624,
    halfZ: 0.445,
    height: 0.746,
    approach: 2.055,
    look: { y: 0.537, z: 0.401 },
  },
  NPC_Calculator: {
    halfX: 0.425,
    halfZ: 0.5,
    height: 0.762,
    approach: 1.52,
    look: { y: 0.549, z: 0.45 },
  },
  Vending: {
    halfX: 0.657,
    halfZ: 0.528,
    height: 2.65,
    approach: 1.721,
    look: { y: 1.908, z: 0.475 },
  },
  CRT_99: { ...CRT, height: 0.99 },
  CRT_404: { ...CRT, height: 0.907 },
  CRT_Update: { ...CRT, height: 0.99 },
  LCD_Broken: {
    halfX: 0.542,
    halfZ: 0.261,
    height: 0.938,
    approach: 1.281,
    look: { y: 0.68, z: 0.23 },
  },
};

export function deviceYaw({ yawDegrees }: DeviceConfig): number {
  return (yawDegrees * Math.PI) / 180;
}

/** Bryła kolizji urządzenia widziana z góry. */
export function deviceFootprint(config: DeviceConfig): BoxFootprint {
  const { halfX, halfZ } = DEVICE_SHAPES[config.model];
  return { x: config.x, z: config.z, yaw: deviceYaw(config), halfX, halfZ };
}

/** Kąt między przodem urządzenia a miejscem Pixa. Kamera patrzy prawie wprost na przód. */
const ASIDE = (45 * Math.PI) / 180;

/** Miejsce obok przodu urządzenia, z którego Pix na nie patrzy. */
export function deviceApproach(config: DeviceConfig): Vec2 & { yaw: number } {
  const angle = deviceYaw(config) + config.side * ASIDE;
  // Róg obudowy wystaje dalej niż przód, więc Pix staje trochę dalej niż na wprost.
  const approach = DEVICE_SHAPES[config.model].approach + 0.15;
  return {
    x: config.x + approach * Math.sin(angle),
    z: config.z + approach * Math.cos(angle),
    yaw: angle + Math.PI,
  };
}
