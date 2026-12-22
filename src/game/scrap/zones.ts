import type { ScrapModel } from './scrapModels.js';

/** Jeden element sterty. Położenie jest względem początku strefy, w metrach. */
export interface ScrapItem {
  id: string;
  model: ScrapModel;
  position: [number, number, number];
  yawDeg: number;
  /** Przesunięcie efektów w czasie, żeby sterty nie działały jednocześnie. */
  phase: number;
}

/** Wypukła bryła kolizji. Kilka takich brył układa się w zakręty i rozwidlenia sterty. */
export interface ScrapCollider {
  name: string;
  footXZ: [number, number][];
  floorY: number[];
  /** Zasięg bryły pod podłogą i nad nią. */
  below: number;
  above: number;
}

/** Strefa Z01–Z17 z rysunku mapy. */
export interface ScrapZone {
  id: string;
  origin: [number, number, number];
  instances: ScrapItem[];
  colliders: ScrapCollider[];
}

/** Strefy, które na mapie z paczki były wypełnione tymczasową dekoracją z własną kolizją. */
const REPLACED = ['Z01', 'Z14'];

/** Czy siatka kolizji należy do dekoracji zastąpionej nową stertą. */
export function isReplacedCollision(name: string): boolean {
  return REPLACED.some((zone) => name.startsWith(`COL_Alcove_${zone}`));
}

/** Czy węzeł mapy należy do dekoracji zastąpionej nową stertą. */
export function isReplacedSector(sector: string | undefined): boolean {
  return REPLACED.some((zone) => sector?.startsWith(`World/Alcoves/${zone}`) === true);
}

/**
 * Trójkąty brył wszystkich stref (9 liczb na trójkąt) dla siatki ruchu. Poziomy przekrój
 * w połowie wysokości wypełnia wnętrze, więc w środku sterty nie zostaje wolna wyspa.
 */
export function zoneSolids(zones: readonly ScrapZone[]): Float32Array {
  const triangles: number[] = [];
  for (const { origin, colliders } of zones) {
    const [ox, oy, oz] = origin;
    for (const { footXZ, floorY, below, above } of colliders) {
      const corner = (index: number, lift: number): [number, number, number] => {
        const at = index % footXZ.length;
        const [x, z] = footXZ[at] ?? [0, 0];
        return [ox + x, oy + (floorY[at] ?? 0) + lift, oz + z];
      };
      for (let i = 0; i < footXZ.length; i++) {
        const low = [corner(i, -below), corner(i + 1, -below)] as const;
        const high = [corner(i, above), corner(i + 1, above)] as const;
        triangles.push(...low[0], ...low[1], ...high[1], ...low[0], ...high[1], ...high[0]);
        if (i >= 2) {
          triangles.push(...corner(0, 1), ...corner(i - 1, 1), ...corner(i, 1));
        }
      }
    }
  }
  return new Float32Array(triangles);
}
