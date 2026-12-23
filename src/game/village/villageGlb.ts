import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { setBounds } from './terrain.js';
import { fetchVillage, unpack } from './worldFile.js';

/**
 * Czyta modele z tools/village/mesh.py: zwykłe GLB z danymi w małych typach. Zwykły loader
 * zostawiłby przesunięcie i skalę w węźle, a kopie drzew i płotów potrzebują gotowych pozycji.
 */

const JSON_CHUNK = 0x4e4f534a;
const MAGIC = 0x46546c67;
const SHORT = 5123;

type Triple = [number, number, number];

interface Accessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: string;
  min?: Triple;
  max?: Triple;
}

interface GltfDocument {
  scenes: { extras?: Record<string, unknown> }[];
  nodes: {
    name: string;
    mesh: number;
    translation: Triple;
    scale: Triple;
    extras: { pivot: Triple; hinge?: number; spin?: number };
  }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: Accessor[];
  bufferViews: { byteOffset: number; byteLength: number; byteStride?: number }[];
}

export type PartMaterial = 'Solid' | 'Glass' | 'Leaf';

/** Część modelu, na przykład dach albo skrzydło drzwi. Pozycje liczą się od osi obrotu. */
export interface ModelPart {
  name: string;
  material: PartMaterial;
  pivot: Triple;
  /** Strona zawiasów skrzydła: −1 lewa, 1 prawa. */
  hinge: number;
  /** Stały obrót wokół osi Z w radianach na sekundę. */
  spin: number;
  low: Triple;
  high: Triple;
  positions: Float32Array;
  normals: Int8Array;
  uvs: Uint16Array;
  codes: Uint16Array | undefined;
  tints: Uint8Array;
  /** Tylko liście: faza i ruchliwość oraz normalna korony. */
  sways: Uint8Array | undefined;
  rounds: Int8Array | undefined;
  indices: Uint16Array | Uint32Array;
}

export interface VillageModel {
  parts: ModelPart[];
  extras: Record<string, unknown>;
}

export function parseModel(bytes: ArrayBuffer): VillageModel {
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== MAGIC || view.getUint32(16, true) !== JSON_CHUNK) {
    throw new Error('To nie jest plik GLB.');
  }
  const jsonLength = view.getUint32(12, true);
  const document = JSON.parse(
    new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)),
  ) as GltfDocument;
  const start = 28 + jsonLength;
  const place = (index: number): { offset: number; count: number; accessor: Accessor } => {
    const accessor = document.accessors[index];
    const buffer = accessor && document.bufferViews[accessor.bufferView];
    if (accessor === undefined || buffer === undefined) {
      throw new Error('Uszkodzony plik GLB.');
    }
    return { offset: start + buffer.byteOffset, count: accessor.count, accessor };
  };
  const parts = document.nodes.map((node): ModelPart => {
    const primitive = document.meshes[node.mesh]?.primitives[0];
    if (primitive === undefined) {
      throw new Error(`Węzeł ${node.name} nie ma siatki.`);
    }
    const { attributes } = primitive;
    const attribute = (name: string): ReturnType<typeof place> => {
      const index = attributes[name];
      if (index === undefined) {
        throw new Error(`Węzeł ${node.name} nie ma atrybutu ${name}.`);
      }
      return place(index);
    };
    const { offset, count } = attribute('POSITION');
    const packed = new Int16Array(bytes, offset, count * 4);
    const positions = new Float32Array(count * 3);
    const low: Triple = [Infinity, Infinity, Infinity];
    const high: Triple = [-Infinity, -Infinity, -Infinity];
    const { pivot, hinge = 0, spin = 0 } = node.extras;
    for (const axis of [0, 1, 2] as const) {
      const scale = node.scale[axis] / 32767;
      const shift = node.translation[axis] - pivot[axis];
      for (let i = 0; i < count; i++) {
        const value = (packed[i * 4 + axis] ?? 0) * scale + shift;
        positions[i * 3 + axis] = value;
        low[axis] = Math.min(low[axis], value);
        high[axis] = Math.max(high[axis], value);
      }
    }
    const uv = attribute('TEXCOORD_0');
    const indices = place(primitive.indices);
    const [, name = '', material = 'Solid'] = node.name.split('/');
    return {
      name,
      material: material as PartMaterial,
      pivot,
      hinge,
      spin,
      low,
      high,
      positions,
      normals: new Int8Array(bytes, attribute('NORMAL').offset, count * 4),
      uvs: new Uint16Array(bytes, uv.offset, count * 2),
      codes:
        'TEXCOORD_1' in attributes
          ? new Uint16Array(bytes, attribute('TEXCOORD_1').offset, count * 2)
          : undefined,
      tints: new Uint8Array(bytes, attribute('COLOR_0').offset, count * 4),
      sways:
        '_SWAY' in attributes
          ? new Uint8Array(bytes, attribute('_SWAY').offset, count * 4)
          : undefined,
      rounds:
        '_ROUND' in attributes
          ? new Int8Array(bytes, attribute('_ROUND').offset, count * 4)
          : undefined,
      indices:
        indices.accessor.componentType === SHORT
          ? new Uint16Array(bytes, indices.offset, indices.count)
          : new Uint32Array(bytes, indices.offset, indices.count),
    };
  });
  return { parts, extras: document.scenes[0]?.extras ?? {} };
}

const models = new Map<string, Promise<VillageModel>>();

/** Pobiera model raz. Pamięć zwalnia `forgetModels` przy zamykaniu świata. */
export function loadModel(name: string): Promise<VillageModel> {
  let model = models.get(name);
  if (model === undefined) {
    model = fetchVillage(`modele/${name}.glb.gz`).then(unpack).then(parseModel);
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

/** `isBaked` dolicza oś obrotu do pozycji. Tak rysują się modele w wielu kopiach. */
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
    add(part.sways, 'vSway', 2, VertexBuffer.UNSIGNED_BYTE, 4);
  }
  if (part.rounds !== undefined) {
    add(part.rounds, 'vRound', 3, VertexBuffer.BYTE, 4);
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
