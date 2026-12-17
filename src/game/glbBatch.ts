import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

interface GltfNode {
  name?: string;
  mesh?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: { role?: string; group_id?: string };
}

interface GltfDocument {
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
}

export interface BatchedGlb {
  bytes: Uint8Array;
  /** Nazwa węzła, który został w pliku, i macierze wszystkich jego kopii. */
  copies: Map<string, Float32Array>;
}

const HEADER = 12;
const CHUNK_HEADER = 8;

/**
 * Mapa zawiera tysiące węzłów LINK, które powtarzają kilkadziesiąt siatek. Ta funkcja zostawia
 * po jednym węźle na siatkę i grupę odsłaniania, a położenia kopii zwraca osobno.
 * Dzięki temu karta graficzna rysuje wszystkie kopie jednym poleceniem.
 */
export function batchLinks(source: ArrayBuffer): BatchedGlb {
  const header = new DataView(source);
  const jsonLength = header.getUint32(HEADER, true);
  const jsonStart = HEADER + CHUNK_HEADER;
  const document = JSON.parse(
    new TextDecoder().decode(new Uint8Array(source, jsonStart, jsonLength)),
  ) as GltfDocument;

  const matrices = new Map<string, number[]>();
  const representative = new Map<string, string>();
  for (const scene of document.scenes) {
    scene.nodes = scene.nodes.filter((index) => {
      const node = document.nodes[index];
      if (node?.extras?.role !== 'LINK' || node.mesh === undefined || node.name === undefined) {
        return true;
      }
      const key = `${String(node.mesh)}_${node.extras.group_id ?? ''}`;
      const first = representative.get(key);
      const name = first ?? node.name;
      if (first === undefined) {
        representative.set(key, name);
        matrices.set(name, []);
      }
      const matrix = Matrix.Compose(
        Vector3.FromArray(node.scale ?? [1, 1, 1]),
        Quaternion.FromArray(node.rotation ?? [0, 0, 0, 1]),
        Vector3.FromArray(node.translation ?? [0, 0, 0]),
      );
      matrices.get(name)?.push(...matrix.asArray());
      delete node.scale;
      delete node.rotation;
      delete node.translation;
      return first === undefined;
    });
  }

  const json = new TextEncoder().encode(JSON.stringify(document));
  const paddedLength = (json.length + 3) & ~3;
  const rest = new Uint8Array(source, jsonStart + jsonLength);
  const bytes = new Uint8Array(jsonStart + paddedLength + rest.length);
  bytes.set(new Uint8Array(source, 0, jsonStart));
  bytes.fill(0x20, jsonStart, jsonStart + paddedLength);
  bytes.set(json, jsonStart);
  bytes.set(rest, jsonStart + paddedLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, bytes.length, true);
  view.setUint32(HEADER, paddedLength, true);

  return {
    bytes,
    copies: new Map([...matrices].map(([name, list]) => [name, new Float32Array(list)])),
  };
}
