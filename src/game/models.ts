import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import type { Quality } from './quality.js';
import { SurfacePlugin } from './surfaceMaterial.js';

/** Warianty modeli od najdokładniejszego. Ten sam plik jest pobierany tylko raz. */
export const MODEL_FILES = {
  high: {
    medusa: ['Medusa.glb', 'Medusa_LOD1.glb', 'Medusa_LOD2.glb'],
    cat: 'Cat_01.glb',
    guardian: 'Vault_07.glb',
  },
  medium: {
    medusa: ['Medusa_LOD1.glb', 'Medusa_LOD2.glb'],
    cat: 'Cat_01_LOD1.glb',
    guardian: 'Vault_07.glb',
  },
  low: {
    medusa: ['Medusa_LOD2.glb'],
    cat: 'Cat_01_LOD2.glb',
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
      // Wtyczka rejestruje się w materiale sama.
      new SurfacePlugin(material, 'character', atmosphere);
    }
  }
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

/** Model jednej postaci albo przedmiotu na własnym węźle: przód +Z, początek na podłodze. */
export class Model {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly nodes: ReadonlyMap<string, TransformNode>;

  constructor(
    name: string,
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
  ) {
    prepareMaterials(container, atmosphere);
    this.node = new TransformNode(name, scene);
    container.addAllToScene();
    this.nodes = nodesByName(container.rootNodes);
    for (const root of container.rootNodes) {
      root.parent = this.node;
    }
    this.meshes = drawableMeshes(container.meshes);
  }
}
