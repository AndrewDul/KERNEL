import type { Scene } from '@babylonjs/core/scene.js';
import type { CameraRig } from '../../game/cameraRig.js';
import type { WorldClock } from '../../game/daytime/worldClock.js';
import type { Walker, WalkGrid } from '../../game/movement.js';
import type { Navigator } from '../../game/navigator.js';
import type { Climate } from '../../game/village/climate.js';
import type { DayLight } from '../../game/village/dayLight.js';
import type { Flora } from '../../game/village/flora.js';
import type { Instances } from '../../game/village/instances.js';
import type { SectorManager } from '../../game/village/sectors.js';
import type { WaterMirror } from '../../game/village/waterMirror.js';

/** Części wsi, które studio ogląda i przestawia. Wystawia je village.ts poza wersją dla graczy. */
export interface VillageTools {
  scene: Scene;
  rig: CameraRig;
  walker: Walker;
  grid: WalkGrid;
  clock: WorldClock;
  climate: Climate;
  navigator: Navigator;
  sectors: SectorManager;
  instances: Instances;
  flora: Flora;
  light: DayLight;
  mirror: WaterMirror | undefined;
}

export function villageTools(): VillageTools | undefined {
  return (window as { village?: VillageTools }).village;
}
