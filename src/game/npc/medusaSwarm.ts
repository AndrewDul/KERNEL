import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips, type ClipLibrary } from '../animation/clips.js';
import { prepareMaterials, type AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import { GAME_SCALE } from '../gameScale.js';
import { MEDUSA } from '../population.config.js';
import { createRandom } from '../random.js';
import { createSharedBody } from '../sharedBody.js';
import type { ViewArea } from '../view.js';
import { chooseHelpers, keepExitsClear, PURSUIT, type MedusaMode } from './medusaBrain.js';
import { MedusaPatrol, type FlightPath } from './medusaPatrol.js';
import { BEAMS_PER_UNIT, MedusaUnit } from './medusaUnit.js';
import type { PatrolRoute } from './patrolRoute.js';
import { ScanEffects } from './scanEffects.js';
import type { SurfaceHeight } from './scanRay.js';

const SEED = 1907;
/** Średnica kopuły w metrach, do wyboru wariantu modelu. */
const DOME = 0.84 * GAME_SCALE.medusas;

/** Wszystkie MEDUSY. Każdy plik wczytuje się raz, a jednostki dzielą geometrię i tekstury. */
export class MedusaSwarm {
  readonly units: MedusaUnit[];
  readonly meshes: AbstractMesh[] = [];
  readonly #effects: ScanEffects;
  readonly #heightAt: SurfaceHeight;
  readonly #floorAt: SurfaceHeight;

  /** `files` to warianty modelu od najdokładniejszego. */
  constructor(
    files: readonly AssetContainer[],
    scene: Scene,
    atmosphere: AtmosphereSource,
    routes: readonly PatrolRoute[],
    floorAt: (x: number, z: number) => number,
    heightAt: SurfaceHeight,
  ) {
    this.#heightAt = heightAt;
    this.#floorAt = floorAt;
    const base = files.at(-1);
    if (base === undefined) {
      throw new Error('Brakuje modelu MEDUSY.');
    }
    // Klipy są takie same we wszystkich wariantach, więc wystarczą z jednego pliku.
    const [clips] = files.map(takeClips) as [ClipLibrary];
    for (const file of files) {
      prepareMaterials(file, atmosphere);
      // Siatki i szkielety pliku są wzorem dla jednostek, więc do sceny trafia tylko wygląd.
      for (const material of file.materials) {
        scene.addMaterial(material);
      }
      for (const texture of file.textures) {
        scene.addTexture(texture);
      }
    }
    this.units = routes.map((route, index) => {
      const random = createRandom(SEED + index * 7919);
      const patrol = new MedusaPatrol(MEDUSA, route, random, floorAt);
      const node = new TransformNode(`Medusa ${String(index + 1)}`, scene);
      node.scaling.setAll(GAME_SCALE.medusas);
      const levels = createSharedBody(files, node);
      this.meshes.push(...levels.flat());
      return new MedusaUnit(patrol, random, node, levels, clips);
    });
    this.#effects = new ScanEffects(scene, this.units.length * BEAMS_PER_UNIT);
  }

  /** Droga lotu, wejścia do jaskiń i prędkość Pixa. Ustawia je świat po wczytaniu mapy. */
  path: FlightPath = () => undefined;
  exits: readonly Vec2[] = [];
  readonly preySpeed: Vec2 = { x: 0, z: 0 };
  /** Najgroźniejszy stan w grupie, dla ekranu i dźwięku. */
  alert: 'none' | 'noticed' | 'search' | 'chase' = 'none';
  onEvent: (event: 'notice' | 'alarm' | 'lost' | 'recovered', unit: MedusaUnit) => void = () => undefined;
  readonly #called = new Map<number, 'near' | 'far'>();

  /**
   * Hałas w świecie. `radius` to zasięg słyszenia w metrach, a `most` to liczba jednostek, które
   * lecą sprawdzić. Pozostałe patrolują dalej, więc cała grupa nie zbiera się w jednym miejscu.
   */
  noise(at: Vec2, radius: number, most = 2): number {
    const near = this.units
      .map((unit) => ({ unit, distance: Math.hypot(unit.patrol.x - at.x, unit.patrol.z - at.z) }))
      .filter(({ distance }) => distance <= radius)
      .sort((a, b) => a.distance - b.distance);
    const target = keepExitsClear(at, this.exits);
    let count = 0;
    for (const { unit } of near) {
      if (count < most && unit.brain.hear(target)) {
        count++;
      }
    }
    return count;
  }

  /** Podczas pierwszej sceny z radiem gracz ma ją spokojnie obejrzeć, więc nikt nie zauważa Pixa. */
  ignoresPix = false;

  /** Grające radia: miejsce i to, co się dzieje po trafieniu. */
  readonly #sounds = new Map<string, { at: Vector3; hit: () => void }>();

  /** Dźwięk trwa, dopóki ktoś go zgłasza. Najwyżej `most` jednostek leci naraz, jedna po drugiej. */
  sound(id: string, at: Vector3, radius: number, most: number, hit: () => void): void {
    this.#sounds.set(id, { at, hit });
    const lured = this.units.filter(({ brain }) => brain.source?.id === id).length;
    const near = this.units
      .map((unit) => ({ unit, distance: Math.hypot(unit.patrol.x - at.x, unit.patrol.z - at.z) }))
      .filter(({ unit, distance }) => distance <= radius && unit.brain.source === undefined)
      .sort((a, b) => a.distance - b.distance);
    for (const [index, { unit, distance }] of near.slice(0, Math.max(0, most - lured)).entries()) {
      // Pierwsza zawraca od razu, a następne dołączają chwilę później. Z daleka lecą szybciej.
      unit.brain.lure(id, at, 0.4 + (lured + index) * 1.6, Math.max(PURSUIT.chaseSpeed, distance / 9));
    }
  }

  silence(id: string): void {
    this.#sounds.delete(id);
    for (const { brain } of this.units) {
      brain.unlure(id);
    }
  }

  /** Ogłusza jednostki w zasięgu impulsu. Zwraca trafione. */
  stunAround(at: Vec2, radius: number, seconds: () => number): MedusaUnit[] {
    const hit = this.units.filter(
      ({ patrol }) => Math.hypot(patrol.x - at.x, patrol.z - at.z) <= radius,
    );
    for (const { brain } of hit) {
      brain.stun(seconds());
    }
    return hit;
  }

  /** Alarm, posiłki i odstępy między jednostkami. */
  #cooperate(): void {
    const states = this.units.map(({ patrol, brain }) => ({
      x: patrol.x,
      z: patrol.z,
      mode: brain.mode,
    }));
    for (const [index, unit] of this.units.entries()) {
      const { brain, patrol } = unit;
      for (const event of brain.takeEvents()) {
        if (event !== 'calm') {
          this.onEvent(event, unit);
        }
      }
      if (brain.mode !== 'chase') {
        this.#called.delete(index);
      } else if (brain.clue !== undefined) {
        const isLong = brain.chaseAge > PURSUIT.reinforceAfter;
        const called = this.#called.get(index);
        if (called === undefined || (isLong && called === 'near')) {
          this.#called.set(index, isLong ? 'far' : 'near');
          const helpers = chooseHelpers(states, index, brain.clue, isLong);
          for (const { index: helper, flank } of helpers) {
            this.units[helper]?.brain.tell(brain.clue, flank);
          }
          if (helpers.length > 0) {
            this.onEvent('alarm', unit);
          }
        }
      }
      // Do grającego radia jednostka musi podlecieć nawet przy wejściu do jaskini.
      if (patrol.order !== undefined && patrol.order.speed > 0 && brain.mode !== 'lured') {
        patrol.order = { ...patrol.order, ...keepExitsClear(patrol.order, this.exits) };
      }
      // Bliscy sąsiedzi odsuwają się od siebie, więc strzelają z różnych stron.
      patrol.push.x = 0;
      patrol.push.z = 0;
      if (patrol.isAway) {
        for (const other of this.units) {
          const dx = patrol.x - other.patrol.x;
          const dz = patrol.z - other.patrol.z;
          const distance = Math.hypot(dx, dz);
          if (other !== unit && distance < PURSUIT.spacing && distance > 0.01) {
            const force = (1 - distance / PURSUIT.spacing) * 1.6;
            const x = patrol.x + (dx / distance) * 1.2;
            const z = patrol.z + (dz / distance) * 1.2;
            if (this.canFly(x, z)) {
              patrol.push.x += (dx / distance) * force;
              patrol.push.z += (dz / distance) * force;
            }
          }
        }
      }
    }
    const has = (mode: MedusaMode): boolean => this.units.some(({ brain }) => brain.mode === mode);
    this.alert = has('chase')
      ? 'chase'
      : has('search')
        ? 'search'
        : this.units.some(({ brain }) => brain.notice > 0.15)
          ? 'noticed'
          : 'none';
  }

  /** Czy nad tym miejscem jest dość wolnej przestrzeni. */
  canFly: (x: number, z: number) => boolean = () => true;

  /** Bieżące położenie jednostek, na przykład dla mapy w komputerze Patcha. */
  get places(): Vec2[] {
    return this.units.map(({ node }) => ({ x: node.position.x, z: node.position.z }));
  }

  /** `prey` to tułów Pixa, gdy można go atakować. Zwraca liczbę trafień w tej klatce. */
  update(
    dt: number,
    time: number,
    prey: Vector3 | undefined,
    view: ViewArea,
    pixelsHigh: number,
  ): number {
    let hits = 0;
    const domePixels = (DOME * pixelsHigh) / (view.halfHeight * 2);
    this.#effects.begin();
    for (const unit of this.units) {
      unit.patrol.path = this.path;
      const { source } = unit.brain;
      const decoy = source === undefined ? undefined : this.#sounds.get(source.id);
      if (unit.hunt(dt, this.ignoresPix ? undefined : prey, this.#heightAt, this.preySpeed, decoy)) {
        hits++;
      }
      if (unit.update(dt, view, domePixels) && unit.scan > 0) {
        unit.castBeams(this.#effects, this.#heightAt);
      }
      // Laser widać także wtedy, gdy sama jednostka jest już poza kadrem.
      if (unit.scan > 0) {
        unit.castLaser(this.#effects, this.#heightAt, this.#floorAt);
      }
    }
    this.#effects.end(time);
    this.#cooperate();
    return hits;
  }
}
