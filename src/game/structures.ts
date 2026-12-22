/** Obrócone pudełko widziane z góry. Obrót 0 to przód w stronę +Z. */
export interface BoxFootprint {
  x: number;
  z: number;
  yaw: number;
  halfX: number;
  halfZ: number;
}

/** Obiekt postawiony na mapie, którego kolizje mogą się zmieniać w trakcie gry. */
export interface Structure {
  x: number;
  z: number;
  /** Promień koła obejmującego wszystkie pudełka i podłogę. */
  radius: number;
  /** Bryły, przez które nie da się przejść. Można podmienić tę listę w dowolnej chwili. */
  solids: readonly BoxFootprint[];
  /** Własna podłoga albo undefined poza nią. */
  floorAt: (x: number, z: number) => number | undefined;
}

/** Zamienia punkt świata na układ pudełka. */
export function toLocal(
  box: Pick<BoxFootprint, 'x' | 'z' | 'yaw'>,
  x: number,
  z: number,
): { x: number; z: number } {
  const dx = x - box.x;
  const dz = z - box.z;
  const cos = Math.cos(box.yaw);
  const sin = Math.sin(box.yaw);
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

/** Zamienia punkt z układu pudełka na świat. */
export function toWorld(
  box: Pick<BoxFootprint, 'x' | 'z' | 'yaw'>,
  x: number,
  z: number,
): { x: number; z: number } {
  const cos = Math.cos(box.yaw);
  const sin = Math.sin(box.yaw);
  return { x: box.x + x * cos + z * sin, z: box.z - x * sin + z * cos };
}

/** Odległość punktu od pudełka, ujemna w jego wnętrzu. */
export function distanceToBox(box: BoxFootprint, x: number, z: number): number {
  const local = toLocal(box, x, z);
  const outsideX = Math.abs(local.x) - box.halfX;
  const outsideZ = Math.abs(local.z) - box.halfZ;
  const x0 = Math.max(outsideX, 0);
  const z0 = Math.max(outsideZ, 0);
  // Math.hypot jest wielokrotnie wolniejsze, a trasy pytają o to setki tysięcy razy.
  return Math.sqrt(x0 * x0 + z0 * z0) + Math.min(Math.max(outsideX, outsideZ), 0);
}
