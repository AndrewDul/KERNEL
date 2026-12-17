import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Scene } from '@babylonjs/core/scene.js';

/**
 * Rysuje raz wszystkie podane siatki, zanim zniknie ekran wczytywania. Karta graficzna
 * przyjmuje wtedy ich tekstury i shadery, więc gra nie zacina się przy pierwszym spotkaniu.
 */
export async function warmUp(scene: Scene, meshes: readonly AbstractMesh[]): Promise<void> {
  const disabled = new Set<Node>();
  for (const mesh of meshes) {
    for (let node: Node | null = mesh; node !== null; node = node.parent) {
      if (!node.isEnabled(false)) {
        disabled.add(node);
        node.setEnabled(true);
      }
    }
  }
  const culled = meshes.filter((mesh) => !mesh.alwaysSelectAsActiveMesh);
  for (const mesh of culled) {
    mesh.alwaysSelectAsActiveMesh = true;
  }
  await scene.whenReadyAsync();
  // Odbicia i cienie odświeżają się na zmianę, dlatego potrzebne są dwie klatki.
  scene.render();
  scene.render();
  for (const mesh of culled) {
    mesh.alwaysSelectAsActiveMesh = false;
  }
  for (const node of disabled) {
    node.setEnabled(false);
  }
}
