import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Obstacle } from '../../movement.js';
import { isInFrame, type ViewArea } from '../../view.js';
import { buildBoneMesh, vanish, type BoneMesh } from '../boneMesh.js';
import { loadModel, type ModelPart } from '../villageGlb.js';
import { fetchVillage } from '../worldFile.js';
import { Cow, Dog, Horse, Squirrel } from './beasts.js';
import type { Creature, Surroundings } from './creature.js';
import { Bee, Butterfly, Firefly, Stork, Swallow, type Flower } from './fliers.js';
import { Fish, School } from './fish.js';
import {
  BURROWS, DUCK_LOOP, FROG_SPOTS, GLADES, HIVES, KENNEL, LOOPS, NEST, PADDOCK, PASTURE, PERCH, PONDS, SIZES, TRUNKS, YARD, type Species,
} from './habitats.js';
import { Duck, Hen, Rooster, Route } from './poultry.js';
import { Skeleton, type Tree } from './skeleton.js';
import { Frog, Hedgehog } from './small.js';

export interface Habitats {
  kwiaty: Readonly<Record<string, Flower[]>>;
  /** Pnie drzew: x, z, promień i wysokość. */
  drzewa: [number, number, number, number][];
}

const MATRIX = 16;
/** Dalej od kadru zwierzę liczy się rzadziej, a jeszcze dalej zasypia. */
const NEAR = 16;
const ASLEEP = 46;
const FAR_STEP = 0.1;
/** Gatunki, które rzucają cień. Owadom i rybom wystarcza ich drobna sylwetka. */
const SHADOWS = new Set<Species>(['kura', 'kogut', 'pies', 'krowa', 'kon', 'kaczka', 'bocian', 'jez', 'jaskolka']);
/** Drobne zwierzęta pojawiają się także w kadrze, bo rosną od zera. Duże zmieniają się tylko poza nim. */
const FADES = new Set<Species>(['motyl', 'pszczola', 'swietlik', 'jaskolka']);
const REACH: Partial<Record<Species, number>> = { krowa: 2, kon: 2, bocian: 1.6 };

interface Member {
  creature: Creature;
  /** 0 to nieobecne, 1 to pełna wielkość. */
  presence: number;
  size: number;
  waited: number;
}

/** Wszystkie zwierzęta jednego gatunku, rysowane jednym poleceniem. */
class Herd {
  readonly species: Species;
  readonly members: Member[];
  readonly #levels: readonly BoneMesh[];
  readonly #matrices: Float32Array;
  readonly #skeleton: Skeleton;
  #level = -1;
  shown = 0;

  constructor(species: Species, skeleton: Skeleton, creatures: Creature[], scene: Scene, material: Material, models: readonly ReadonlyMap<string, ModelPart>[]) {
    this.species = species;
    this.#skeleton = skeleton;
    this.members = creatures.map((creature) => ({ creature, presence: 0, size: creature.size, waited: 0 }));
    this.#matrices = new Float32Array(creatures.length * skeleton.names.length * MATRIX);
    this.#levels = models.map((parts) =>
      buildBoneMesh(
        `zwierzę/${species}`,
        skeleton.names.map((name) => {
          const part = parts.get(`${species}.${name}`);
          if (part === undefined) {
            throw new Error(`Brakuje modelu ${species}.${name}.`);
          }
          return part;
        }),
        creatures.length,
        this.#matrices,
        scene,
        material,
      ),
    );
  }

  get meshes(): readonly Mesh[] {
    const mesh = this.#levels[this.#level]?.mesh;
    return this.shown > 0 && mesh !== undefined ? [mesh] : [];
  }

  update(dt: number, around: Surroundings, view: ViewArea, level: number): void {
    let count = 0;
    const reach = REACH[this.species] ?? 0.8;
    const size = this.#skeleton.names.length * MATRIX;
    for (const [index, member] of this.members.entries()) {
      const { creature } = member;
      const own = this.#matrices.subarray(index * size, (index + 1) * size);
      const isSeen = isInFrame(view, creature, reach);
      const isActive = creature.isActive(around);
      if (FADES.has(this.species)) {
        member.presence = isSeen ? Math.max(0, Math.min(1, member.presence + (isActive ? dt : -dt) * 0.8)) : isActive ? 1 : 0;
      } else if (!isSeen || member.waited < 0) {
        member.presence = isActive ? 1 : 0;
      }
      if (member.presence === 0) {
        vanish(own);
        member.waited = 0;
        continue;
      }
      if (isSeen) {
        creature.update(Math.min(0.1, dt + Math.max(0, member.waited)), around);
        member.waited = 0;
      } else {
        const away = Math.hypot(creature.x - around.pix.x, creature.z - around.pix.z);
        member.waited += dt;
        if (away < ASLEEP && member.waited > (away < NEAR ? 0.034 : FAR_STEP)) {
          creature.update(Math.min(0.12, member.waited), around);
          member.waited = 0;
        } else if (away >= ASLEEP) {
          member.waited = 0;
        }
      }
      if (isSeen && !(creature instanceof Bee && creature.isInside)) {
        creature.size = member.size * member.presence;
        this.#skeleton.solve(creature.pose, creature, own);
        creature.size = member.size;
        count += 1;
      } else {
        vanish(own);
      }
    }
    if (level !== this.#level || (count === 0) !== (this.shown === 0)) {
      this.#levels.forEach(({ mesh }, index) => {
        mesh.setEnabled(index === level && count > 0);
      });
      this.#level = level;
    }
    this.shown = count;
    if (count > 0) {
      this.#levels[level]?.send();
    }
  }
}

/** Zwierzęta całej wsi: siedliska, pory, usypianie poza kadrem i rysowanie stadami. */
export class Zoo {
  readonly herds: Herd[] = [];
  readonly #route: Route;
  readonly #schools: School[];
  readonly #casters: AbstractMesh[] = [];

  constructor(scene: Scene, material: Material, tree: Readonly<Record<Species, Tree>>, habitats: Habitats, around: Surroundings, models: Awaited<ReturnType<typeof loadModel>>[]) {
    const levels = models.map(({ parts }) => new Map(parts.map((part) => [part.name, part] as const)));
    this.#route = new Route(DUCK_LOOP, 0.85);
    this.#schools = PONDS.map((pond, index) => new School(pond, index * 3));
    const cast = createCast(tree, habitats, around, this.#route, this.#schools);
    for (const [species, { skeleton, creatures }] of cast) {
      this.herds.push(new Herd(species, skeleton, creatures, scene, material, levels));
    }
  }

  static async load(scene: Scene, material: Material, around: Surroundings): Promise<Zoo> {
    const read = async <T>(name: string): Promise<T> => JSON.parse(new TextDecoder().decode(await fetchVillage(name))) as T;
    const [tree, habitats, near, far] = await Promise.all([
      read<Record<Species, Tree>>('zwierzeta.json'), read<Habitats>('siedliska.json'), loadModel('zwierzeta_LOD0'), loadModel('zwierzeta_LOD1'),
    ]);
    return new Zoo(scene, material, tree, habitats, around, [near, far]);
  }

  herd(species: Species): Herd | undefined {
    return this.herds.find((herd) => herd.species === species);
  }

  update(dt: number, around: Surroundings, view: ViewArea, pixelSize: number, firstLod: number): void {
    const lead = this.#route.at(this.#route.lead);
    this.#route.update(dt, around.time, Math.hypot(lead.x - around.pix.x, lead.z - around.pix.z) < 3);
    for (const school of this.#schools) {
      school.update(around);
    }
    const level = firstLod > 0 || pixelSize > 0.0195 ? 1 : 0;
    this.#casters.length = 0;
    for (const herd of this.herds) {
      herd.update(dt, around, view, level);
      if (SHADOWS.has(herd.species)) {
        this.#casters.push(...herd.meshes);
      }
    }
  }

  readonly casters = (): readonly AbstractMesh[] => this.#casters;

  /** Duże zwierzęta, które Pix i mieszkańcy omijają. */
  get obstacles(): Obstacle[] {
    return this.herds.flatMap(({ members }) =>
      members.filter(({ creature, presence }) => creature.space > 0 && presence > 0).map(({ creature: { x, z, space } }) => ({ x, z, radius: space })));
  }
}

/** Obsada bez silnika graficznego. Rozkład jest stały, więc powrót do sektora niczego nie mnoży. */
export function createCast(
  tree: Readonly<Record<Species, Tree>>,
  { kwiaty, drzewa }: Habitats,
  { floor }: Surroundings,
  route: Route,
  schools: readonly School[],
): Map<Species, { skeleton: Skeleton; creatures: Creature[] }> {
  const cast = new Map<Species, { skeleton: Skeleton; creatures: Creature[] }>();
  const add = (species: Species, create: (skeleton: Skeleton) => Creature[]): void => {
    const skeleton = new Skeleton(tree[species]);
    const creatures = create(skeleton);
    creatures.forEach((creature, index) => {
      // Drobne różnice wielkości i stały początek ruchu.
      creature.size = SIZES[species] * (1 + (((index * 7) % 5) - 2) * 0.03);
    });
    cast.set(species, { skeleton, creatures });
  };
  const put = <T extends Creature>(creature: T, x: number, z: number, yaw = x * 3 + z): T => {
    Object.assign(creature, { x, z, y: floor(x, z), yaw });
    return creature;
  };
  const ring = (index: number, n: number, r: number): [number, number] => [Math.sin((index / n) * 2 * Math.PI) * r, Math.cos((index / n) * 2 * Math.PI) * r];
  const seeds = (n: number): number[] => Array.from({ length: n }, (_, k) => (k * 0.618 + 0.13) % 1);
  add('kura', (s) => seeds(5).map((_, k) => {
    const [x, z] = ring(k, 5, 1.9);
    return put(new Hen(s, YARD), YARD.x + x, YARD.z + z);
  }));
  add('kogut', (s) => {
    const { above, ...perch } = PERCH;
    return [put(new Rooster(s, YARD, { ...perch, top: floor(perch.x, perch.z) + above }), YARD.x - 0.8, YARD.z - 1.2)];
  });
  add('pies', (s) => [put(new Dog(s, KENNEL), KENNEL.x, KENNEL.z)]);
  add('krowa', (s) => [0, 1, 2].map((k) => {
    const [x, z] = ring(k, 3, 4.5);
    return put(new Cow(s, PASTURE, 1 + k * 3), PASTURE.x + x, PASTURE.z + z);
  }));
  add('kon', (s) => [put(new Horse(s, PADDOCK), (PADDOCK.x0 + PADDOCK.x1) / 2, (PADDOCK.z0 + PADDOCK.z1) / 2)]);
  add('kaczka', (s) => [0, 1, 2, 3].map((k) => put(new Duck(s, route, k * 1.05), route.at(-k * 1.05).x, route.at(-k * 1.05).z)));
  add('bocian', (s) => {
    const { above, ...nest } = NEST;
    return [new Stork(s, { ...nest, y: floor(nest.x + 1, nest.z + 1) + above })];
  });
  add('zaba', (s) => FROG_SPOTS.map((spot) => put(new Frog(s, spot), spot.x, spot.z, spot.yaw)));
  const flowers = (name: string): Flower[] => kwiaty[name] ?? [];
  add('motyl', (s) => ['lipa', 'lipa', 'lipa', 'start', 'start', 'start', 'pomost', 'pomost', 'srodek', 'ule'].flatMap((name, k) => {
    const spots = flowers(name);
    return spots.length === 0 ? [] : [new Butterfly(s, spots, seeds(10)[k] ?? 0)];
  }));
  add('pszczola', (s) => seeds(12).flatMap((seed, k) => {
    const hive = HIVES[k % HIVES.length];
    const spots = flowers('ule');
    return hive === undefined || spots.length === 0 ? [] : [new Bee(s, { ...hive, y: floor(hive.x, hive.z + 0.3) + hive.above }, spots, seed)];
  }));
  add('ryba', (s) => schools.flatMap((school) => seeds(6).map((seed) => new Fish(s, school, seed))));
  add('wiewiorka', (s) => TRUNKS.flatMap(({ x, z }) => {
    const [, , r, top] = drzewa.find(([a, b]) => Math.hypot(a - x, b - z) < 0.6) ?? [];
    return r === undefined || top === undefined ? [] : [put(new Squirrel(s, { x, z, r, top }), x + r + 1.6, z + 0.9)];
  }));
  add('jez', (s) => BURROWS.map((home) => put(new Hedgehog(s, home), home.x, home.z)));
  add('swietlik', (s) => GLADES.flatMap((glade, g) => seeds(7).map((seed) => put(new Firefly(s, glade, (seed + g * 0.21) % 1), glade.x, glade.z))));
  add('jaskolka', (s) => LOOPS.flatMap((loop, g) => seeds(4).map((seed) => put(new Swallow(s, loop, (seed + g * 0.37) % 1), loop.x, loop.z))));
  return cast;
}
