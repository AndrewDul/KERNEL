import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { WorldClock } from '../../daytime/worldClock.js';
import { fitView, WHOLE_SCREEN, type FreeArea, type View } from '../../framing.js';
import type { GameScreen } from '../../game.js';
import type { Interactions } from '../../interactions.js';
import type { Pathfinder } from '../../pathfinder.js';
import type { StoryState } from '../../story/state.js';
import type { Climate } from '../climate.js';
import type { Interiors } from '../interiors.js';
import type { VillageMaterials } from '../materials.js';
import type { VillageGrid } from '../villageGrid.js';
import type { VillageStage } from './stage.js';
import type { LifeState } from './state.js';

export type VillageUi = GameScreen;

/** Wszystko, z czego korzystają zajęcia we wsi. */
export interface LifeWorld {
  scene: Scene;
  grid: VillageGrid;
  pathfinder: Pathfinder;
  materials: VillageMaterials;
  climate: Climate;
  clock: WorldClock;
  interiors: Interiors;
  interactions: Interactions;
  stage: VillageStage;
  state: StoryState;
  life: LifeState;
  ui: VillageUi;
  save: () => void;
  aspect: () => number;
}

/** Zwykły kierunek kamery. */
export const ISO: View = { yaw: Math.PI / 4, pitch: Math.asin(1 / Math.sqrt(3)) };

/** Kadruje punkty w wolnej części ekranu z podanego kierunku. */
export function look({ stage, aspect }: Pick<LifeWorld, 'stage' | 'aspect'>, points: readonly Vector3[], view: View = ISO, area: FreeArea = WHOLE_SCREEN, least = 2.4, margin = 0.08): void {
  stage.orbit(fitView(view, { points, area, aspect: aspect(), least, margin }));
}
