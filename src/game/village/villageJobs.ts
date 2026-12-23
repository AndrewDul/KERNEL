import { keepPatches, rank, type PlantBed } from './plantBeds.js';
import { groundArrays, type GroundArrays, type GroundMeta } from './groundArrays.js';
import { parseModel, type VillageModel } from './modelFile.js';
import { fetchVillage, SECTOR, unpack, WorldFile } from './worldFile.js';

/** Zadania, które tylko liczą i nie dotykają silnika, więc mogą działać w osobnym wątku. */
export type Job =
  | { kind: 'model'; name: string }
  | { kind: 'ground'; sector: string }
  | { kind: 'objects'; sector: string; density: number };

/** Przedmioty i rośliny jednego sektora. */
export interface SectorObjects {
  minX: number;
  minZ: number;
  models: Map<string, Float32Array>;
  plants: Map<string, PlantBed>;
}

export interface JobResults {
  model: VillageModel;
  ground: GroundArrays;
  objects: SectorObjects;
}

interface ObjectsMeta {
  x: number;
  z: number;
  models: string[];
  plants: string[];
}

/** Kwiaty z rozrzutu rzedną razem z trawą. Ogrody, zboże i trzciny zostają w całości. */
const LOOSE = ['stokrotka', 'jaskier', 'mak', 'chaber', 'dzwonek', 'koniczyna', 'swiatlowod'];

/** Kwiaty, które rosną płatami. Koniczyna i światłowody mają własny rozrzut. */
const PATCHES = ['stokrotka', 'jaskier', 'mak', 'chaber', 'dzwonek'];

async function open(path: string): Promise<ArrayBuffer> {
  return unpack(await fetchVillage(path));
}

/** Liczby na jeden egzemplarz: x, y, z, obrót i skala. */
const STRIDE = 5;
/** Krzewów jest dużo i stoją blisko siebie, więc mają więcej odmian, niż zapisuje world.py. */
const VARIANTS: Readonly<Record<string, number>> = { bez: 4, leszczyna: 4, malina: 3 };

/** Rozdziela krzewy na wszystkie odmiany. Wybór zależy od miejsca, więc jest zawsze ten sam. */
export function varied(models: Map<string, Float32Array>): Map<string, Float32Array> {
  const lists = new Map<string, number[]>();
  const result = new Map<string, Float32Array>();
  for (const [name, places] of models) {
    const species = name.replace(/_\d$/, '');
    const count = VARIANTS[species];
    if (count === undefined) {
      result.set(name, places);
      continue;
    }
    for (let i = 0; i < places.length; i += STRIDE) {
      const x = places[i] ?? 0;
      const z = places[i + 2] ?? 0;
      const pick = Math.abs(Math.floor(x * 7.31) * 31 + Math.floor(z * 5.17) * 17) % count;
      const key = `${species}_${String(pick)}`;
      const list = lists.get(key) ?? [];
      list.push(...places.subarray(i, i + STRIDE));
      lists.set(key, list);
    }
  }
  for (const [name, list] of lists) {
    result.set(name, new Float32Array(list));
  }
  return result;
}

function readObjects(file: WorldFile<ObjectsMeta>, density: number): SectorObjects {
  const { x, z, models, plants } = file.meta;
  const beds = new Map<string, PlantBed>();
  for (const name of plants) {
    const packed = file.get(`${name}.miejsca`, 'Uint16');
    const place = new Float32Array(packed.length);
    for (let i = 0; i < packed.length; i += 4) {
      place[i] = x + ((packed[i] ?? 0) / 65535) * SECTOR;
      place[i + 1] = (packed[i + 1] ?? 0) / 1000 - 10;
      place[i + 2] = z + ((packed[i + 2] ?? 0) / 65535) * SECTOR;
      place[i + 3] = (packed[i + 3] ?? 0) / 1000;
    }
    const look = file.get(`${name}.wyglad`, 'Uint8').slice();
    const starts = file.get(`${name}.pola`, 'Uint32').slice();
    const isGrass = name.startsWith('trawa');
    const bed = { place, look, starts };
    const kept = PATCHES.includes(name) ? keepPatches(bed, name.length * 17.3) : bed;
    const isFixed = !isGrass && !LOOSE.includes(name);
    rank(kept.look, kept.starts, isGrass ? 1 : 0.85 * density, isFixed);
    beds.set(name, kept);
  }
  return {
    minX: x,
    minZ: z,
    models: varied(new Map(models.map((name) => [name, file.get(name, 'Float32').slice()]))),
    plants: beds,
  };
}

export async function runJob(job: Job): Promise<JobResults[Job['kind']]> {
  switch (job.kind) {
    case 'model':
      return parseModel(await open(`modele/${job.name}.glb.gz`));
    case 'ground':
      return groundArrays(
        new WorldFile<GroundMeta>(await open(`sektory/teren_${job.sector}.dat`)),
      );
    case 'objects':
      return readObjects(
        new WorldFile<ObjectsMeta>(await open(`sektory/obiekty_${job.sector}.dat`)),
        job.density,
      );
  }
}
