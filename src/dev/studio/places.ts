import type { Vec2 } from '../../game/movement.js';
import type { VillageTools } from './villageTools.js';

/** Stałe miejsca porównań. Położenia pochodzą z planu wsi. */
export interface Place extends Vec2 {
  id: string;
  label: string;
}

export const PLACES: readonly Place[] = [
  { id: 'A', label: 'A Przybycie, Pix i Patch', x: -73, z: 53.6 },
  { id: 'B', label: 'B Młyn i most', x: 34, z: -9 },
  { id: 'C', label: 'C Sad', x: -78, z: -66 },
  { id: 'D', label: 'D Gęsty las', x: -24, z: -88 },
  { id: 'E', label: 'E Centrum wsi', x: -16, z: 3 },
  { id: 'F', label: 'F Jezioro', x: 67.5, z: -8 },
  { id: 'G', label: 'G Pix za krzewami', x: -70.3, z: 57.3 },
];

export const ZOOMS = { blisko: 5, zwykle: 12.5, daleko: 34 } as const;

export const pause = (time: number): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, time);
  });

/** Czeka, aż spełni się warunek, ale nie dłużej niż `limit` milisekund. */
export async function until(isDone: () => boolean, limit: number): Promise<boolean> {
  const end = performance.now() + limit;
  while (performance.now() < end) {
    if (isDone()) {
      return true;
    }
    await pause(60);
  }
  return isDone();
}

/** Przenosi Pixa i czeka na wczytanie okolicy. Ten sam kadr za każdym razem. */
export async function moveTo(
  tools: VillageTools,
  { x, z }: Vec2,
  zoom: number,
): Promise<void> {
  const { walker, grid, navigator, rig, sectors } = tools;
  navigator.cancel();
  walker.x = x;
  walker.z = z;
  walker.y = grid.floorHeight(x, z) ?? 0;
  walker.yaw = 0.8;
  walker.velocityX = 0;
  walker.velocityZ = 0;
  setZoom(tools, zoom);
  // Najpierw kadr dojeżdża na miejsce, dopiero wtedy wiadomo, których sektorów brakuje.
  await until(() => Math.hypot(rig.view.x - x, rig.view.z - z) < 1.5, 4000);
  await pause(500);
  await until(() => sectors.isSettled, 20_000);
  await pause(700);
}

export function setZoom({ rig }: VillageTools, zoom: number): void {
  const aspect = rig.view.halfWidth / rig.view.halfHeight;
  rig.resetZoom();
  rig.zoomBy(zoom / ZOOMS.zwykle, aspect);
}

/** Prowadzi Pixa do celu i czeka, aż dojdzie. */
export async function walkTo(tools: VillageTools, goal: Vec2): Promise<void> {
  tools.navigator.goTo(tools.walker, goal);
  await until(() => !tools.navigator.isActive, 60_000);
}
