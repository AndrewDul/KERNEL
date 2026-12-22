const HEADER = 12;
const CHUNK_HEADER = 8;

/** Opis sceny z pliku GLB. Pola, których gra nie zmienia, przechodzą dalej bez zmian. */
export interface GltfDocument {
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
  meshes?: { primitives: GltfPrimitive[] }[];
  materials?: GltfMaterial[];
  accessors?: { count: number }[];
  skins?: unknown[];
  animations?: unknown[];
}

export interface GltfNode {
  name?: string;
  mesh?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: { role?: string; group_id?: string; sector_path?: string };
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
}

interface GltfMaterial {
  pbrMetallicRoughness?: { baseColorTexture?: unknown; metallicRoughnessTexture?: unknown };
  normalTexture?: unknown;
  occlusionTexture?: unknown;
  emissiveTexture?: unknown;
}

/** Zmienia opis sceny w kopii pliku GLB. Dane siatek i tekstur zostają nietknięte. */
export function editGlb(
  source: ArrayBuffer,
  edit: (document: GltfDocument) => void,
): Uint8Array {
  const jsonLength = new DataView(source).getUint32(HEADER, true);
  const jsonStart = HEADER + CHUNK_HEADER;
  const document = JSON.parse(
    new TextDecoder().decode(new Uint8Array(source, jsonStart, jsonLength)),
  ) as GltfDocument;
  edit(document);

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
  return bytes;
}

/**
 * Sam kształt modelu: bez tekstur i zwykle bez animacji. Służy wariantom LOD, które korzystają
 * z materiałów i szkieletu głównego pliku.
 */
export function shapeOnly(source: ArrayBuffer, keepsAnimations = false): Uint8Array {
  return editGlb(source, (document) => {
    if (!keepsAnimations) {
      delete document.animations;
    }
    for (const material of document.materials ?? []) {
      delete material.pbrMetallicRoughness?.baseColorTexture;
      delete material.pbrMetallicRoughness?.metallicRoughnessTexture;
      delete material.normalTexture;
      delete material.occlusionTexture;
      delete material.emissiveTexture;
    }
  });
}

/**
 * Same barwy modelu: kolor i świecenie wszystkich materiałów. Loader wczytuje tylko materiały
 * użyte w scenie, dlatego każdy dostaje najmniejszą siatkę z pliku.
 */
export function coloursOnly(source: ArrayBuffer): Uint8Array {
  return editGlb(source, (document) => {
    const count = ({ indices }: GltfPrimitive): number =>
      document.accessors?.[indices ?? -1]?.count ?? Infinity;
    const [smallest] = (document.meshes ?? [])
      .flatMap(({ primitives }) => primitives)
      .sort((a, b) => count(a) - count(b));
    if (smallest === undefined || document.materials === undefined) {
      throw new Error('Plik kota nie zawiera siatek albo materiałów.');
    }
    const attributes = Object.fromEntries(
      Object.entries(smallest.attributes).filter(([name]) => !/^(JOINTS|WEIGHTS)_/.test(name)),
    );
    document.meshes = [
      {
        primitives: document.materials.map((_, material) => ({
          ...smallest,
          attributes,
          material,
        })),
      },
    ];
    document.nodes = [{ name: 'colours', mesh: 0 }];
    document.scenes = [{ nodes: [0] }];
    delete document.skins;
    delete document.animations;
    for (const material of document.materials) {
      delete material.pbrMetallicRoughness?.metallicRoughnessTexture;
      delete material.normalTexture;
      delete material.occlusionTexture;
    }
  });
}
