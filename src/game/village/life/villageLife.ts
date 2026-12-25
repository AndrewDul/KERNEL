import type { Obstacle } from '../../movement.js';
import type { Companion } from '../companion.js';
import type { Villagers } from '../villagers.js';
import type { Agent } from './agent.js';
import type { PixBody } from '../../pixBody.js';
import type { Boat } from '../boat.js';
import type { Zoo } from '../animals/zoo.js';
import { Angling } from './angling.js';
import type { Moments } from './moments.js';
import { Ripples } from './ripples.js';
import { Sailing } from './sailing.js';
import { BodyShop } from './bodyShop.js';
import { ChessTable } from './chessTable.js';
import { DartLane } from './dartLane.js';
import { Inn } from './inn.js';
import { Shop } from './merchant.js';
import { matchShop } from './shopState.js';
import { PoolTable } from './poolTable.js';
import type { LifeWorld } from './world.js';

/** Promień, którym inni omijają stojącego Pixa. */
const PIX_SPACE = 0.55;
const MOL_SPACE = 0.7;

/** Spina zajęcia we wsi: gospodę, sklep, łódkę, pracownię i zwierzęta. */
export class VillageLife {
  readonly inn: Inn;
  readonly pool: PoolTable;
  readonly darts: DartLane;
  readonly chess: ChessTable;
  readonly shop: Shop;
  readonly workshop: BodyShop;
  readonly ripples: Ripples;
  readonly angling: Angling;
  readonly sailing: Sailing;
  readonly moments: Moments;
  /** Zwierzęta wczytują się po reszcie zajęć. */
  zoo: Zoo | undefined;
  readonly #world: LifeWorld;
  readonly #mol: Companion;
  readonly #agents: Agent[] = [];
  #isAside = false;

  constructor(world: LifeWorld, mol: Companion, body: PixBody, boat: Boat, moments: Moments) {
    this.#world = world;
    this.#mol = mol;
    this.inn = new Inn(world);
    this.pool = new PoolTable(world);
    this.darts = new DartLane(world, () => this.moving);
    this.chess = new ChessTable(world, this.inn, mol);
    matchShop(world.state.bin.store, world.life.shop);
    this.shop = new Shop(world);
    this.workshop = new BodyShop(world, body);
    this.workshop.fit();
    this.moments = moments;
    this.workshop.feel = (mood) => moments.feel(mood);
    this.ripples = new Ripples(world.scene, world.climate);
    this.angling = new Angling(world, this.ripples);
    this.sailing = new Sailing(world, boat, mol, this.ripples, this.angling);
  }

  /** Mieszkańcy zaczynają pracę, gdy ich modele są wczytane. */
  employ(villagers: Villagers): void {
    const others = (self: () => Agent | undefined) => (): Obstacle[] => [
      this.#world.stage.obstacle(PIX_SPACE),
      { x: this.#mol.position.x, z: this.#mol.position.z, radius: MOL_SPACE },
      ...this.#agents.filter((agent) => agent !== self()).map(({ obstacle }) => obstacle),
    ];
    const host = villagers.employ('innkeeper', (character) => this.inn.employ(character, others(() => host)));
    if (host !== undefined) {
      this.#agents.push(host);
    }
    const trader = villagers.employ('merchant', (character) => this.shop.employ(character, others(() => trader)));
    if (trader !== undefined) {
      this.#agents.push(trader);
    }
    this.#world.pathfinder.setObstacles(villagers.standing);
  }

  /** Chodzący mieszkańcy. Pix i Patch ich omijają. */
  get moving(): Obstacle[] {
    return [...this.#agents.map(({ obstacle }) => obstacle), ...(this.zoo?.obstacles ?? [])];
  }

  /** Miejsce do zapisu, gdy Pix siedzi albo stoi tam, gdzie zwykle się nie wchodzi. */
  get savedSpot(): { x: number; z: number; yaw: number } | undefined {
    return this.inn.savedSpot ?? this.sailing.savedSpot;
  }

  /** Nagłe zjawiska: żaba wskakuje do wody tuż obok, a koń galopuje przy samym płocie. */
  #watchAnimals(): void {
    const pix = this.#world.stage.puppet.walker;
    const isNear = (species: 'zaba' | 'kon', mood: string, reach: number): boolean =>
      this.zoo?.herd(species)?.members.some(({ creature }) => creature.mood === mood && creature.distanceTo(pix) < reach) === true;
    if (isNear('zaba', 'skacze do wody', 3.4)) {
      this.moments.startle('surprise');
    } else if (isNear('kon', 'galopuje', 3.6)) {
      this.moments.startle('fear');
    }
  }

  /** Patch schodzi z drogi kamerze, gdy Pix zaczyna zajęcie z własnym ujęciem. */
  #makeRoom(): void {
    const { stage, grid } = this.#world;
    const { orbit } = stage.rig;
    if (!stage.isBusy) {
      if (this.#isAside) {
        this.#isAside = false;
        this.#mol.release();
      }
      return;
    }
    const { walker } = stage.puppet;
    if (this.#isAside || orbit === undefined || this.#mol.isHeld || !this.#mol.isNear(walker, 6)) {
      return;
    }
    const [cx, cz] = [Math.sin(orbit.yaw), Math.cos(orbit.yaw)];
    let best: { x: number; z: number; cost: number } | undefined;
    for (let radius = 1.9; radius < 5; radius += 0.5) {
      for (let k = 0; k < 20; k++) {
        const [dx, dz] = [Math.sin((k / 20) * 2 * Math.PI) * radius, Math.cos((k / 20) * 2 * Math.PI) * radius];
        const toCamera = dx * cx + dz * cz;
        const aside = Math.abs(dx * cz - dz * cx);
        const spot = { x: walker.x + dx, z: walker.z + dz };
        if (grid.clearance(spot.x, spot.z) < 0.9) {
          continue;
        }
        const walk = Math.hypot(spot.x - this.#mol.position.x, spot.z - this.#mol.position.z);
        // Tor rzutu, stół i to, na co Pix patrzy, też zostają wolne.
        const ahead = dx * Math.sin(walker.yaw) + dz * Math.cos(walker.yaw);
        const beside = Math.abs(dx * Math.cos(walker.yaw) - dz * Math.sin(walker.yaw));
        const cost = walk + (ahead > -0.4 && beside < 1.8 ? (1.8 - beside) * 8 : 0) + (toCamera > -0.8 && aside < 2.6 ? (2.6 - aside) * 6 : 0) + (toCamera > 0 ? 1 : 0);
        if (best === undefined || cost < best.cost) {
          best = { ...spot, cost };
        }
      }
    }
    if (best !== undefined) {
      this.#isAside = true;
      this.#mol.hold({ x: best.x, z: best.z, yaw: Math.atan2(walker.x - best.x, walker.z - best.z) });
    }
  }

  update(dt: number): void {
    this.#world.stage.update(dt);
    this.#makeRoom();
    this.inn.update(dt);
    this.pool.isOpen = this.chess.isOpen = this.inn.interior.isShown;
    this.shop.update(dt);
    this.workshop.update(dt);
    this.sailing.update(dt);
    this.angling.update(dt);
    this.ripples.update(dt);
    this.moments.update(dt);
    this.#watchAnimals();
    this.#world.pathfinder.setMoving(this.moving);
  }

  dispose(): void {
    this.inn.dispose();
    this.pool.dispose();
    this.workshop.dispose();
    this.darts.dispose();
    this.chess.dispose();
  }
}
