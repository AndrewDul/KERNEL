import type { SectorObjects } from './villageJobs.js';
import { jobs } from './villageLoader.js';

const pending = new Map<string, Promise<SectorObjects>>();

/** Przedmioty i rośliny sektora leżą w jednym pliku, a prosi o niego kilka warstw naraz. */
export function loadObjects(sector: string, density: number): Promise<SectorObjects> {
  const key = `${sector} ${String(density)}`;
  let file = pending.get(key);
  if (file === undefined) {
    file = jobs.run({ kind: 'objects', sector, density });
    const forget = (): void => {
      pending.delete(key);
    };
    file.then(forget, forget);
    pending.set(key, file);
  }
  return file;
}
