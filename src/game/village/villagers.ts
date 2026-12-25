import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from '../atmosphere.js';
import { downloadModels } from '../files.js';
import { GAME_SCALE } from '../gameScale.js';
import { HOME_LIGHTS } from '../home/homeLights.js';
import type { Obstacle, Vec2, WalkGrid } from '../movement.js';
import { BIT_FILE, createBit } from '../npc/characters/bitProp.js';
import { CAST, type CharacterId } from '../npc/characters/cast.js';
import { shineLantern } from '../npc/characters/lantern.js';
import { Routine } from '../npc/characters/routine.js';
import {
  characterFiles,
  loadCharacter,
  StoryCharacter,
} from '../npc/characters/storyCharacter.js';
import type { QualityName } from '../quality.js';
import { isInFrame, type ViewArea } from '../view.js';
import type { Climate } from './climate.js';
import { LampShape, type Lamp, type Lamps } from './lamps.js';
import type { VillageWorld } from './world.js';
import type { Agent } from './life/agent.js';

const SIZE = GAME_SCALE.characters;
/** Wysokość płomienia latarni nad ziemią w metrach. */
const LANTERN_HEIGHT = 2;
const CLOSEST = 2.6;

export interface Post extends Vec2 {
  id: CharacterId;
  yaw: number;
  /** Dom, w którym stoi postać. Pod dachem widać ją dopiero po odsłonięciu wnętrza. */
  house?: string;
}

/** Karczmarz i handlarka stoją przy swoich ladach, a Echo na ścieżce przed domem. */
export function postsOf({ budynki, miejsca }: VillageWorld): Post[] {
  const posts: Post[] = [];
  const atCounter = (id: CharacterId, house: string, back: number): void => {
    const plan = budynki.find((building) => building.id === house);
    const counter = plan?.points.find(({ kind }) => kind === 'counter');
    if (plan === undefined || counter === undefined) {
      return;
    }
    const yaw = (plan.yaw * Math.PI) / 180;
    const [x, , z] = counter.at;
    // Połowa blatu i odległość, z której karczmarz stawia na nim kufel.
    posts.push({
      id,
      x: x - Math.sin(yaw) * back,
      z: z - Math.cos(yaw) * back,
      yaw,
      house,
    });
  };
  atCounter('innkeeper', 'budynek-G', 1.09);
  atCounter('merchant', 'budynek-S', 1.09);
  const home = miejsca.find(({ id }) => id === 'miejsce-dom_echo');
  if (home !== undefined) {
    posts.push({ id: 'echo', x: home.x + 1.6, z: home.z - 1.2, yaw: 0.35 });
  }
  return posts;
}

/** Światło latarni Echo na ziemi i roślinach. Echo stoi w miejscu, więc lampa też stoi. */
export function lanternLamps(world: VillageWorld, grid: WalkGrid): Lamp[] {
  return postsOf(world)
    .filter(({ id }) => id === 'echo')
    .map(({ x, z }) => ({
      at: [x, (grid.floorHeight(x, z) ?? 0) + LANTERN_HEIGHT, z],
      range: 6.5,
      colour: [4.2, 1.97, 0.63],
      shape: LampShape.Open,
      side: [0, 1, 0, 0],
      glow: ({ nightFactor }) => nightFactor,
      isGroundOnly: true,
    }));
}

/**
 * Lampa tuż przy postaci prześwietla ją, bo wzór liczy punkt, a nie klosz. Bliskie lampy
 * słabną więc tak, jakby żadna nie była bliżej niż `CLOSEST` metrów.
 */
export function softenLamps(
  { homeLights, homeColours }: Pick<Atmosphere, 'homeLights' | 'homeColours'>,
  { x, y, z }: { x: number; y: number; z: number },
  height: number,
): void {
  for (let i = 0; i < homeLights.length; i += 4) {
    const [lx = 0, ly = 0, lz = 0, range = 0] = homeLights.subarray(i, i + 4);
    if (range <= 0) {
      continue;
    }
    const above = Math.max(0, ly - y - height, y - ly);
    const near = Math.max(0.6, Math.hypot(lx - x, above, lz - z) - 0.5);
    const share = Math.min(1, (near / CLOSEST) ** 2);
    for (let part = i; part < i + 3; part++) {
      homeColours[part] = (homeColours[part] ?? 0) * share;
    }
  }
}

interface Villager {
  post: Post;
  /** Własne lampy, bo wspólna tablica zna tylko te przy Pixie. */
  air: Atmosphere;
  loading?: Promise<void>;
  actor?: StoryCharacter;
  routine?: Routine;
  /** Pracownik ma własne zadania zamiast `Routine`. */
  agent?: Agent;
  /** Czas od ostatniego kroku pracownika, którego nie widać. */
  waited: number;
}

/** Krok niewidocznych pracowników w sekundach. */
const HIDDEN_STEP = 0.1;

/** Najdłuższe czekanie na jeden shader w milisekundach. */
const SHADER_PATIENCE = 2000;

/** Kompiluje shadery postaci, zanim gracz ją zobaczy. */
async function prepareShaders({ node }: StoryCharacter): Promise<void> {
  const materials = new Set<Material>();
  for (const mesh of node.getChildMeshes()) {
    const { material } = mesh;
    if (material === null || materials.has(material)) {
      continue;
    }
    materials.add(material);
    await Promise.race([material.forceCompilationAsync(mesh), pause(SHADER_PATIENCE)]);
  }
}

const pause = (time: number): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, time);
  });

/** Echo, handlarka i karczmarz na swoich miejscach. */
export class Villagers {
  readonly casters: AbstractMesh[] = [];
  /** Miejsca zajęte przez postacie, dla tras i kolizji. */
  readonly obstacles: Obstacle[];
  readonly #people: Villager[];
  readonly #scene: Scene;
  readonly #quality: QualityName;
  readonly #grid: WalkGrid;
  readonly #world: VillageWorld;
  readonly #eyes = new Vector3();
  #time = 0;
  #isRehearsal = false;

  constructor(
    scene: Scene,
    quality: QualityName,
    grid: WalkGrid,
    world: VillageWorld,
    base: Atmosphere,
  ) {
    this.#scene = scene;
    this.#quality = quality;
    this.#grid = grid;
    this.#world = world;
    const posts = postsOf(world);
    this.obstacles = posts.map(({ id, x, z }) => ({
      x,
      z,
      radius: CAST[id].radius * SIZE,
    }));
    this.#people = posts.map((post) => {
      const air = new Atmosphere(base.spill, base.surface, base.mirrors);
      air.isDay = true;
      air.rain = 0;
      return { post, air, waited: 0 };
    });
  }

  /** Oddaje postać do pracy. `make` dostaje gotowy model. */
  employ(id: CharacterId, make: (character: StoryCharacter) => Agent): Agent | undefined {
    const person = this.#people.find(({ post }) => post.id === id);
    if (person?.actor === undefined) {
      return undefined;
    }
    person.agent = make(person.actor);
    return person.agent;
  }

  /** Przeszkody postaci, które nie pracują, więc stoją w miejscu. */
  get standing(): Obstacle[] {
    return this.#people.flatMap(({ agent }, index) => (agent === undefined ? (this.obstacles[index] ?? []) : []));
  }

  /** Wczytane postacie, do podglądu i testów. */
  get actors(): readonly StoryCharacter[] {
    return this.#people.flatMap(({ actor }) => actor ?? []);
  }

  /**
   * Wczytuje wszystkich, dopóki widać ekran startowy. W trakcie biegu samo rozłożenie modeli na
   * siatki i pierwsze użycie shaderów zatrzymywało obraz na 120–180 ms.
   */
  async preload(): Promise<void> {
    await Promise.all(
      this.#people.map((person) => (person.loading ??= this.#load(person))),
    );
  }

  /** Rysuje raz wszystkie postacie przy Pixie, żeby sterownik karty przygotował ich shadery. */
  rehearse(near: Vector3, draw: () => void): void {
    const places = this.actors.map(({ node }) => node.position.clone());
    for (const { node } of this.actors) {
      node.position.copyFrom(near);
    }
    this.#isRehearsal = true;
    draw();
    this.#isRehearsal = false;
    for (const [i, { node }] of this.actors.entries()) {
      node.position.copyFrom(places[i] ?? near);
    }
  }

  /**
   * `base` to stan otoczenia Pixa: dopisuje się do niego światło latarni, dlatego wywołanie
   * musi nastąpić po zebraniu lamp, a przed rysowaniem.
   */
  update(
    dt: number,
    pix: { x: number; y: number; z: number },
    view: ViewArea,
    renderHeight: number,
    base: Atmosphere,
    climate: Climate,
    lamps: Lamps,
  ): void {
    this.#time += dt;
    this.casters.length = 0;
    const eyes = this.#eyes.set(pix.x, pix.y + 1.35, pix.z);
    for (const person of this.#people) {
      const { post, actor, routine, air } = person;
      if (actor === undefined || routine === undefined) {
        continue;
      }
      const { position } = actor.node;
      const height = actor.member.height * SIZE;
      const isSeen =
        this.#isRehearsal ||
        (isInFrame(view, position, height) && this.#isOpen(post, climate));
      actor.node.setEnabled(isSeen);
      // Pracujący, których nie widać, liczą się dziesięć razy na sekundę. Zamówienia dalej idą w swoim tempie.
      let step = dt;
      if (person.agent !== undefined && !isSeen) {
        person.waited += dt;
        if (person.waited < HIDDEN_STEP) {
          continue;
        }
        step = Math.min(0.25, person.waited);
      }
      person.waited = 0;
      if (person.agent === undefined) {
        routine.update(dt, pix);
      } else {
        person.agent.update(step);
      }
      actor.gaze.isAttentive = person.agent?.isAttentive ?? false;
      actor.update(
        step,
        isSeen ? (height * renderHeight) / (view.halfHeight * 2) : undefined,
        eyes,
      );
      if (!isSeen) {
        continue;
      }
      this.casters.push(...actor.casters);
      air.time = base.time;
      air.focus.copyFrom(base.focus);
      air.hero.copyFrom(base.hero);
      air.viewWidth = base.viewWidth;
      lamps.gather(
        { x: position.x, y: position.y + height / 2, z: position.z },
        air.homeLights,
        air.homeColours,
        HOME_LIGHTS - 1,
      );
      softenLamps(air, position, height);
      if (post.id === 'echo') {
        shineLantern(actor, [air, base], climate.sky.nightFactor, this.#time);
      }
    }
  }

  /** Pod zamkniętym dachem nie ma czego rysować. */
  #isOpen({ house }: Post, climate: Climate): boolean {
    if (house === undefined) {
      return true;
    }
    const plan = this.#world.budynki.find(({ id }) => id === house);
    if (plan === undefined) {
      return false;
    }
    const { houseAreas, houseLevels } = climate;
    for (let slot = 0; slot < houseLevels.length / 4; slot++) {
      if (
        Math.abs((houseAreas[slot * 4] ?? 0) - plan.interior[0]) < 0.01 &&
        Math.abs((houseAreas[slot * 4 + 1] ?? 0) - plan.interior[1]) < 0.01 &&
        (houseLevels[slot * 4 + 1] ?? 0) > 0
      ) {
        return true;
      }
    }
    return false;
  }

  async #load(person: Villager): Promise<void> {
    const { post, air } = person;
    try {
      const files = characterFiles(post.id, this.#quality);
      if (post.id === 'merchant') {
        files.push(BIT_FILE);
      }
      const bytesOf = downloadModels(files, () => undefined);
      const assets = await loadCharacter(post.id, this.#quality, bytesOf, this.#scene);
      if (this.#scene.isDisposed) {
        return;
      }
      const actor = new StoryCharacter(assets, this.#scene, () => air, SIZE);
      const y = this.#grid.floorHeight(post.x, post.z) ?? 0;
      actor.node.position.set(post.x, y, post.z);
      actor.node.rotation.y = post.yaw;
      if (post.id === 'merchant') {
        const bit = await createBit(await bytesOf(BIT_FILE), this.#scene, () => air);
        actor.carry(bit);
      }
      await prepareShaders(actor);
      person.actor = actor;
      person.routine = new Routine(actor, post.house === undefined);
    } catch (error) {
      // Bez postaci wieś działa dalej.
      console.error(`Nie udało się wczytać postaci ${post.id}.`, error);
    }
  }
}
