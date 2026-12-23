import type { BuildingPlan } from './buildings.js';
import type { ModelPlan } from './instances.js';
import { fetchVillage } from './worldFile.js';

export type Spot = [number, number, number];

export interface Point {
  kind: string;
  at: Spot;
}

export interface BoatPlan {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  points: Point[];
  /** Cumy: zaczep w układzie łódki i pachołek na pomoście w układzie świata. */
  cumy: [Spot, Spot][];
}

export interface GatePlan {
  id: string;
  sector: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  open: boolean;
}

/** Spis obiektów wsi z tools/village/world.py. Identyfikatory są stałe i trafiają do zapisu. */
export interface VillageWorld {
  budynki: BuildingPlan[];
  modele: Record<string, ModelPlan>;
  furtki: GatePlan[];
  /** Pary końców przewodów między słupami. */
  przewody: [Spot, Spot][];
  /** Lampy i światełka poza domami: latarnie, szafa, most i pomost. */
  lampy: (Point & { yaw: number })[];
  lodka: BoatPlan;
  /** Koło młyńskie: środek osi, obrót młyna w stopniach i wymiary. */
  kolo: { x: number; y: number; z: number; yaw: number; radius: number; width: number };
  /** Smugi światła w lesie: x, y, z, długość i szerokość. */
  promienie: [number, number, number, number, number][];
  /** Punkty orientacyjne i miejsca przyszłej fabuły. */
  miejsca: { id: string; x: number; y: number; z: number }[];
  /** Strefy przyszłych dźwięków otoczenia. */
  dzwieki: { id: string; kind: string; x: number; z: number; radius: number }[];
}

export async function loadWorld(): Promise<VillageWorld> {
  const bytes = await fetchVillage('swiat.json');
  return JSON.parse(new TextDecoder().decode(bytes)) as VillageWorld;
}
