import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import type { Quality } from './quality.js';
import { SurfacePlugin } from './surfaceMaterial.js';

/**
 * Koty mają ten sam kształt, szkielet i ruchy, a różnią się kolorem i świeceniem. Dlatego
 * kształt wczytuje się tylko w dwóch wersjach, które inaczej układają łaty na pancerzu:
 * z CAT_02 korzystają też CAT_01, CAT_03 i CAT_06, a z CAT_04 także CAT_05. Z plików w `colours`
 * gra bierze same barwy. CAT_02 ma je już w pierwszym pliku kształtu.
 */
const CAT_COLOURS_FULL = {
  CAT_01: 'Cat_01_LOD1.glb',
  CAT_03: 'Cat_03_LOD1.glb',
  CAT_04: 'Cat_04_LOD1.glb',
  CAT_05: 'Cat_05_LOD1.glb',
  CAT_06: 'Cat_06_LOD1.glb',
} as const;
const CAT_COLOURS_SMALL = {
  CAT_01: 'Cat_01_LOD2.glb',
  CAT_03: 'Cat_03_LOD2.glb',
  CAT_04: 'Cat_04_LOD2.glb',
  CAT_05: 'Cat_05_LOD2.glb',
  CAT_06: 'Cat_06_LOD2.glb',
} as const;

/** Warianty modeli od najdokładniejszego. Ten sam plik jest pobierany tylko raz. */
export const MODEL_FILES = {
  high: {
    medusa: ['Medusa.glb', 'Medusa_LOD1.glb', 'Medusa_LOD2.glb'],
    cats: {
      shapes: [
        ['Cat_02.glb', 'Cat_02_LOD1.glb', 'Cat_02_LOD2.glb'],
        ['Cat_04.glb', 'Cat_04_LOD1.glb', 'Cat_04_LOD2.glb'],
      ],
      colours: CAT_COLOURS_FULL,
    },
    guardian: 'Vault_07.glb',
  },
  medium: {
    medusa: ['Medusa_LOD1.glb', 'Medusa_LOD2.glb'],
    cats: {
      shapes: [
        ['Cat_02_LOD1.glb', 'Cat_02_LOD2.glb'],
        ['Cat_04_LOD1.glb', 'Cat_04_LOD2.glb'],
      ],
      colours: CAT_COLOURS_FULL,
    },
    guardian: 'Vault_07.glb',
  },
  low: {
    medusa: ['Medusa_LOD2.glb'],
    cats: { shapes: [['Cat_02_LOD2.glb'], ['Cat_04_LOD2.glb']], colours: CAT_COLOURS_SMALL },
    guardian: 'Vault_07_Lite.glb',
  },
} as const satisfies Record<Quality['name'], unknown>;

/** Stan sceny potrzebny materiałom. Powstaje po wczytaniu modeli, stąd funkcja. */
export type AtmosphereSource = () => Atmosphere | undefined;

/** Dodaje do materiałów modelu mgłę, poświatę neonów i zanikanie wspólne dla całej gry. */
export function prepareMaterials(
  container: AssetContainer,
  atmosphere: AtmosphereSource,
): void {
  for (const material of container.materials) {
    if (material instanceof PBRMaterial) {
      prepareMaterial(material, atmosphere);
    }
  }
}

export function prepareMaterial(material: PBRMaterial, atmosphere: AtmosphereSource): void {
  // Wtyczka rejestruje się w materiale sama.
  new SurfacePlugin(material, 'character', atmosphere);
}

/** Siatki z geometrią. Postaci jest mało, więc o ich rysowaniu decyduje gra, a nie Babylon. */
export function drawableMeshes(meshes: readonly AbstractMesh[]): AbstractMesh[] {
  const drawable = meshes.filter((mesh) => mesh.getTotalVertices() > 0);
  for (const mesh of drawable) {
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.alwaysSelectAsActiveMesh = true;
  }
  return drawable;
}

/** Węzły i siatki pod podanymi korzeniami według nazw. */
export function nodesByName(roots: readonly Node[]): Map<string, TransformNode> {
  const nodes = new Map<string, TransformNode>();
  for (const root of roots) {
    for (const node of [root, ...root.getDescendants(false)]) {
      if (node instanceof TransformNode && !nodes.has(node.name)) {
        nodes.set(node.name, node);
      }
    }
  }
  return nodes;
}

export function requireNode(
  nodes: ReadonlyMap<string, TransformNode>,
  name: string,
): TransformNode {
  const node = nodes.get(name);
  if (node === undefined) {
    throw new Error(`Model nie zawiera węzła ${name}.`);
  }
  return node;
}

/**
 * Model jednej postaci albo przedmiotu na własnym węźle: przód +Z, początek na podłodze.
 * `scale` powiększa go względem pliku (GAME_SCALE).
 */
export class Model {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly nodes: ReadonlyMap<string, TransformNode>;

  constructor(
    name: string,
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    scale = 1,
  ) {
    prepareMaterials(container, atmosphere);
    this.node = new TransformNode(name, scene);
    // Skala na własnym węźle, więc kości i punkty modelu są w niej od razu w świecie.
    this.node.scaling.setAll(scale);
    container.addAllToScene();
    this.nodes = nodesByName(container.rootNodes);
    for (const root of container.rootNodes) {
      root.parent = this.node;
    }
    this.meshes = drawableMeshes(container.meshes);
  }
}
