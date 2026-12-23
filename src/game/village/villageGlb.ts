import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { setBounds } from './terrain.js';
import type { ModelPart, Triple, VillageModel } from './modelFile.js';
import { jobs } from './villageLoader.js';

export { parseModel, type ModelPart, type PartMaterial, type VillageModel } from './modelFile.js';

/** Buduje siatki modeli odczytanych przez modelFile.ts. */

const models = new Map<string, Promise<VillageModel>>();

/** Pobiera model raz. Pamięć zwalnia `forgetModels` przy zamykaniu świata. */
export function loadModel(name: string): Promise<VillageModel> {
  let model = models.get(name);
  if (model === undefined) {
    model = jobs.run({ kind: 'model', name });
    model.catch(() => models.delete(name));
    models.set(name, model);
  }
  return model;
}

export function forgetModels(): void {
  models.clear();
}

export function forgetModel(name: string): void {
  models.delete(name);
}

function moved(positions: Float32Array, [x, y, z]: Triple): Float32Array {
  if (x === 0 && y === 0 && z === 0) {
    return positions;
  }
  return positions.map((value, index) => value + (index % 3 === 0 ? x : index % 3 === 1 ? y : z));
}

/** Alfa liścia decyduje, ile próbek piksela zakrywa. Inne materiały mają w alfa głębię. */
function coverSamples(mesh: Mesh): void {
  const engine = mesh.getEngine();
  if (!(engine instanceof Engine)) {
    return;
  }
  const { _gl: gl } = engine;
  // Mapa cieni też woła `onBeforeDraw`, ale bez `onAfterRender`, więc włącza to tylko obraz.
  let isImage = false;
  mesh.onBeforeRenderObservable.add(() => {
    isImage = true;
  });
  mesh.onBeforeDrawObservable.add(() => {
    if (isImage) {
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
  });
  mesh.onAfterRenderObservable.add(() => {
    isImage = false;
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  });
}

/** `isBaked` dolicza oś obrotu do pozycji. Tak rysują się modele w wielu kopiach. */
export function buildPart(
  name: string,
  part: ModelPart,
  scene: Scene,
  material: Material,
  isBaked = false,
): Mesh {
  const engine = scene.getEngine();
  const mesh = new Mesh(name, scene);
  const add = (
    data: Float32Array | Int8Array | Uint8Array | Uint16Array,
    kind: string,
    size: number,
    type: number,
    stride: number,
  ): void => {
    mesh.setVerticesBuffer(
      new VertexBuffer(
        engine,
        data,
        kind,
        false,
        false,
        stride,
        false,
        0,
        size,
        type,
        type !== VertexBuffer.FLOAT,
        true,
      ),
    );
  };
  mesh.setVerticesBuffer(
    new VertexBuffer(
      engine,
      isBaked ? moved(part.positions, part.pivot) : part.positions,
      VertexBuffer.PositionKind,
      false,
    ),
  );
  add(part.normals, VertexBuffer.NormalKind, 3, VertexBuffer.BYTE, 4);
  add(part.uvs, 'vUv', 2, VertexBuffer.UNSIGNED_SHORT, 4);
  add(part.tints, 'vTint', 4, VertexBuffer.UNSIGNED_BYTE, 4);
  if (part.codes !== undefined) {
    add(part.codes, 'vCode', 2, VertexBuffer.UNSIGNED_SHORT, 4);
  }
  if (part.sways !== undefined) {
    add(part.sways, 'vSway', 4, VertexBuffer.UNSIGNED_BYTE, 4);
  }
  if (part.rounds !== undefined) {
    add(part.rounds, 'vRound', 3, VertexBuffer.BYTE, 4);
  }
  if (part.roots !== undefined && part.axes !== undefined) {
    add(part.roots, 'vCluster', 4, VertexBuffer.FLOAT, 16);
    add(part.axes, 'vAxis', 3, VertexBuffer.BYTE, 4);
  }
  if (part.material === 'Leaf') {
    // Przebieg cieni wycina kształt liści zwykłym testem alfa, więc czyta standardowe UV.
    add(part.uvs, VertexBuffer.UVKind, 2, VertexBuffer.UNSIGNED_SHORT, 4);
  }
  mesh.setIndices(part.indices, part.positions.length / 3);
  setBounds(mesh, part.low, part.high);
  mesh.doNotSyncBoundingInfo = false;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  if (part.material === 'Leaf') {
    coverSamples(mesh);
  }
  return mesh;
}

/**
 * Bliźniak siatki liści, który zapisuje samą głębię. Właściwe liście liczą potem światło tylko
 * tam, gdzie je widać, a nie w każdej z kilkunastu warstw korony.
 */
export function buildLeafDepth(leaves: Mesh, material: Material): Mesh {
  const twin = new Mesh(`${leaves.name} (głębia)`, leaves.getScene());
  leaves.geometry?.applyToMesh(twin);
  // Kopie są wspólne: bufory macierzy leżą w geometrii, a ich liczba w tym obiekcie.
  Reflect.set(
    twin,
    '_thinInstanceDataStorage',
    Reflect.get(leaves, '_thinInstanceDataStorage'),
  );
  twin.material = material;
  twin.isPickable = false;
  twin.alwaysSelectAsActiveMesh = true;
  twin.doNotSyncBoundingInfo = true;
  twin.freezeWorldMatrix();
  coverSamples(twin);
  return twin;
}
