import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips, type ClipLibrary } from '../animation/clips.js';
import { drawableMeshes, prepareMaterials, type AtmosphereSource } from '../models.js';
import { MEDUSA } from '../population.config.js';
import { createRandom } from '../random.js';
import type { ViewArea } from '../view.js';
import { MedusaPatrol } from './medusaPatrol.js';
import { BEAMS_PER_UNIT, MedusaUnit } from './medusaUnit.js';
import type { PatrolRoute } from './patrolRoute.js';
import { ScanEffects } from './scanEffects.js';
import type { SurfaceHeight } from './scanRay.js';

const SEED = 1907;
/** Średnica kopuły w metrach, do wyboru wariantu modelu. */
const DOME = 0.84;

/** Wszystkie MEDUSY. Każdy plik wczytuje się raz, a jednostki dzielą geometrię i tekstury. */
export class MedusaSwarm {
  readonly units: MedusaUnit[];
  readonly meshes: AbstractMesh[] = [];
  readonly #effects: ScanEffects;
  readonly #heightAt: SurfaceHeight;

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
      const levels = createBody(files, base, node);
      this.meshes.push(...levels.flat());
      return new MedusaUnit(patrol, random, node, levels, clips);
    });
    this.#effects = new ScanEffects(scene, this.units.length * BEAMS_PER_UNIT);
  }

  update(dt: number, time: number, view: ViewArea, pixelsHigh: number): void {
    const domePixels = (DOME * pixelsHigh) / (view.halfHeight * 2);
    this.#effects.begin();
    for (const unit of this.units) {
      if (unit.update(dt, view, domePixels) && unit.scan > 0) {
        unit.castBeams(this.#effects, this.#heightAt);
      }
    }
    this.#effects.end(time);
  }
}

/** Siatki wszystkich wariantów na jednym, osobnym szkielecie. Kości wariantów są takie same. */
function createBody(
  files: readonly AssetContainer[],
  base: AssetContainer,
  node: TransformNode,
): AbstractMesh[][] {
  const body = base.instantiateModelsToScene((name) => name, false, {
    doNotInstantiate: true,
  });
  for (const root of body.rootNodes) {
    root.parent = node;
  }
  const own = drawableMeshes(body.rootNodes.flatMap((root) => root.getChildMeshes()));
  const skeleton = body.skeletons[0] ?? null;
  return files.map((file) => {
    if (file === base) {
      return own;
    }
    const copies: AbstractMesh[] = [];
    for (const mesh of file.meshes) {
      if (mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        const copy = mesh.clone(mesh.name, own[0]?.parent ?? node);
        copy.skeleton = skeleton;
        copies.push(copy);
      }
    }
    return drawableMeshes(copies);
  });
}
