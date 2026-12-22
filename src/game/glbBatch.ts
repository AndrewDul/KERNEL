import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { editGlb } from './glb.js';
import { isReplacedSector } from './scrap/zones.js';

export interface BatchedGlb {
  bytes: Uint8Array;
  /** Nazwa węzła, który został w pliku, i macierze wszystkich jego kopii. */
  copies: Map<string, Float32Array>;
}

/**
 * Mapa zawiera tysiące węzłów LINK, które powtarzają kilkadziesiąt siatek. Ta funkcja zostawia
 * po jednym węźle na siatkę i grupę odsłaniania, a położenia kopii zwraca osobno.
 * Dzięki temu karta graficzna rysuje wszystkie kopie jednym poleceniem. Pomija dekoracje stref,
 * w których stoją nowe sterty.
 */
export function batchLinks(source: ArrayBuffer): BatchedGlb {
  const matrices = new Map<string, number[]>();
  const representative = new Map<string, string>();
  const bytes = editGlb(source, (document) => {
    for (const scene of document.scenes) {
      scene.nodes = scene.nodes.filter((index) => {
        const node = document.nodes[index];
        if (isReplacedSector(node?.extras?.sector_path)) {
          return false;
        }
        if (
          node?.extras?.role !== 'LINK' ||
          node.mesh === undefined ||
          node.name === undefined
        ) {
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
  });

  return {
    bytes,
    copies: new Map([...matrices].map(([name, list]) => [name, new Float32Array(list)])),
  };
}
