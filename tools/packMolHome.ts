/// <reference types="node" />
/**
 * Składa meble domu Patcha w dwa pliki dla gry. Uruchamia się je ręcznie po zmianie modeli:
 *
 *   node tools/packMolHome.ts <katalog rozpakowanej paczki KERNEL_Mol_Home_Complete>
 *
 * Paczka ma osobny plik na każdy model i wariant LOD, a w każdym te same tekstury. Tu
 * wszystkie modele trafiają do jednego pliku z jednym kompletem tekstur, a warianty LOD
 * dostają wspólne węzły ruchome. Dzięki temu zmiana wariantu nie przerywa ruchu szuflady ani
 * drzwi. Geometria, klipy i tekstury przechodzą bez zmian.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
  normalized?: boolean;
}
interface Primitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  targets?: Record<string, number>[];
}
interface GltfNode {
  name: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: unknown;
}
interface Animation {
  name: string;
  samplers: { input: number; output: number; interpolation?: string }[];
  channels: { sampler: number; target: { node: number; path: string } }[];
}
interface Material {
  name: string;
  [key: string]: unknown;
}
interface Gltf {
  asset: { version: string; generator?: string };
  scene: number;
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
  meshes: { name?: string; primitives: Primitive[]; weights?: number[]; extras?: unknown }[];
  materials: Material[];
  textures: { source: number }[];
  images: { name: string; bufferView: number; mimeType: string }[];
  accessors: Accessor[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
    target?: number;
  }[];
  buffers: { byteLength: number }[];
  animations?: Animation[];
}
interface Source {
  gltf: Gltf;
  data: Buffer;
}

const MODELS = [
  ...['Bench', 'Stool', 'Sideboard', 'Shelf', 'Panel', 'Bookcase', 'Wardrobe', 'Bed'],
  ...['Nightstand', 'Rug', 'Nest', 'Iron', 'Screwdriver', 'Screw', 'PCB', 'Ivy', 'Flowers'],
  ...['Clock', 'Book', 'Simulacra', 'Radio', 'Notebook', 'Lamp', 'Lantern', 'Mug', 'Crate'],
  'Banner',
];
/** Punkty demonstracji. Gra sama wyznacza miejsca, w których stają postacie. */
const UNUSED = new Set(['ApproachPoint', 'ExitPoint', 'InteractionPoint', 'Zone']);
const COMPONENT_BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const [folder] = process.argv.slice(2);
if (folder === undefined) {
  throw new Error('Podaj katalog rozpakowanej paczki.');
}

function readGlb(file: string): Source {
  const bytes = readFileSync(file);
  const length = bytes.readUInt32LE(12);
  return {
    gltf: JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as Gltf,
    data: bytes.subarray(28 + length),
  };
}

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) {
    throw new Error(`Brakuje: ${what}.`);
  }
  return value;
}

class Pack {
  readonly #gltf: Gltf = {
    asset: { version: '2.0', generator: 'KERNEL packMolHome' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    textures: [],
    images: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
    animations: [],
  };
  readonly #chunks: Buffer[] = [];
  #length = 0;
  /** Identyczne dane, na przykład klucze czasu klipów, są w pliku tylko raz. */
  readonly #known = new Map<string, number>();

  view(data: Buffer, target?: number): number {
    const key = `${String(target)}:${data.toString('base64')}`;
    const known = this.#known.get(key);
    if (known !== undefined) {
      return known;
    }
    const padding = (4 - (data.length % 4)) % 4;
    this.#gltf.bufferViews.push({
      buffer: 0,
      byteOffset: this.#length,
      byteLength: data.length,
      ...(target === undefined ? {} : { target }),
    });
    this.#chunks.push(data, Buffer.alloc(padding));
    this.#length += data.length + padding;
    const index = this.#gltf.bufferViews.length - 1;
    this.#known.set(key, index);
    return index;
  }

  accessor({ gltf, data }: Source, index: number, target?: number): number {
    const source = must(gltf.accessors[index], 'accessor');
    const view = must(gltf.bufferViews[source.bufferView], 'bufferView');
    const size =
      must(COMPONENT_BYTES[source.componentType], 'typ składowej') *
      must(COMPONENTS[source.type], 'typ wektora');
    const stride = view.byteStride ?? size;
    const start = (view.byteOffset ?? 0) + (source.byteOffset ?? 0);
    const packed = Buffer.alloc(source.count * size);
    for (let i = 0; i < source.count; i++) {
      data.copy(packed, i * size, start + i * stride, start + i * stride + size);
    }
    const copy: Accessor = { ...source, bufferView: this.view(packed, target) };
    delete copy.byteOffset;
    this.#gltf.accessors.push(copy);
    return this.#gltf.accessors.length - 1;
  }

  /** Materiały powtarzają się w plikach, więc rozpoznaje je nazwa. */
  material(source: Source, index: number, textures: string): number {
    const material = must(source.gltf.materials[index], 'materiał');
    const known = this.#gltf.materials.findIndex(({ name }) => name === material.name);
    if (known >= 0) {
      return known;
    }
    const copy = structuredClone(material);
    const link = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) {
        return;
      }
      for (const [key, child] of Object.entries(value)) {
        if (key.endsWith('Texture')) {
          const slot = child as { index: number };
          const image = must(
            source.gltf.images[must(source.gltf.textures[slot.index], 'tekstura').source],
            'obraz',
          );
          slot.index = this.#texture(image.name, textures);
        } else {
          link(child);
        }
      }
    };
    link(copy);
    this.#gltf.materials.push(copy);
    return this.#gltf.materials.length - 1;
  }

  #texture(name: string, size: string): number {
    // Atlasy różnią się tylko rozdzielczością, a okładka książki ma jedną.
    const file = name === 'cover' ? name : name.replace(/^\d+/, size);
    const known = this.#gltf.images.findIndex((image) => image.name === file);
    if (known >= 0) {
      return known;
    }
    const png = readFileSync(
      path.join(must(folder, 'katalog'), 'game/textures', `${file}.png`),
    );
    this.#gltf.images.push({ name: file, bufferView: this.view(png), mimeType: 'image/png' });
    this.#gltf.textures.push({ source: this.#gltf.images.length - 1 });
    return this.#gltf.textures.length - 1;
  }

  mesh(source: Source, index: number, textures: string): number {
    const mesh = must(source.gltf.meshes[index], 'siatka');
    this.#gltf.meshes.push({
      ...mesh,
      primitives: mesh.primitives.map((primitive) => ({
        ...primitive,
        attributes: this.#attributes(source, primitive.attributes),
        ...(primitive.indices === undefined
          ? {}
          : { indices: this.accessor(source, primitive.indices, 34963) }),
        ...(primitive.material === undefined
          ? {}
          : { material: this.material(source, primitive.material, textures) }),
        ...(primitive.targets === undefined
          ? {}
          : { targets: primitive.targets.map((target) => this.#attributes(source, target)) }),
      })),
    });
    return this.#gltf.meshes.length - 1;
  }

  #attributes(source: Source, attributes: Record<string, number>): Record<string, number> {
    return Object.fromEntries(
      Object.entries(attributes).map(([name, index]) => [
        name,
        this.accessor(source, index, 34962),
      ]),
    );
  }

  node(node: GltfNode, parent?: number): number {
    this.#gltf.nodes.push(node);
    const index = this.#gltf.nodes.length - 1;
    if (parent === undefined) {
      must(this.#gltf.scenes[0], 'scena').nodes.push(index);
    } else {
      const owner = must(this.#gltf.nodes[parent], 'węzeł');
      (owner.children ??= []).push(index);
    }
    return index;
  }

  /** Dodaje model: pierwszy plik daje węzły i klipy, kolejne tylko siatki prostszych wariantów. */
  model(levels: readonly Source[], textures: string): void {
    const [base, ...simpler] = levels;
    const main = must(base, 'model');
    const copies = new Map<number, number>();
    const visit = (index: number, parent?: number): void => {
      const source = must(main.gltf.nodes[index], 'węzeł');
      if (UNUSED.has(source.name)) {
        return;
      }
      const { children = [], mesh, ...rest } = source;
      const copy = this.node({ ...rest }, parent);
      copies.set(index, copy);
      if (mesh !== undefined) {
        const target = must(this.#gltf.nodes[copy], 'węzeł');
        target.mesh = this.mesh(main, mesh, textures);
        for (const [level, other] of simpler.entries()) {
          const same = must(
            other.gltf.nodes.find(({ name }) => name === source.name),
            `siatka ${source.name} w wariancie ${String(level + 1)}`,
          );
          this.node(
            {
              ...rest,
              name: `${source.name}@${String(level + 1)}`,
              mesh: this.mesh(other, must(same.mesh, 'siatka'), textures),
            },
            parent,
          );
        }
      }
      for (const child of children) {
        visit(child, copy);
      }
    };
    visit(must(main.gltf.scenes[0]?.nodes[0], 'korzeń'));
    this.animations(main, copies, (name) => name);
  }

  animations(
    source: Source,
    nodes: ReadonlyMap<number, number>,
    rename: (name: string) => string | undefined,
  ): void {
    for (const { name, samplers, channels } of source.gltf.animations ?? []) {
      const wanted = rename(name);
      if (wanted === undefined) {
        continue;
      }
      this.#gltf.animations?.push({
        name: wanted,
        samplers: samplers.map((sampler) => ({
          ...sampler,
          input: this.accessor(source, sampler.input),
          output: this.accessor(source, sampler.output),
        })),
        channels: channels.flatMap(({ sampler, target }) => {
          const node = nodes.get(target.node);
          return node === undefined ? [] : [{ sampler, target: { ...target, node } }];
        }),
      });
    }
  }

  /** Klipy legowiska działają na wszystkie koty. Trafiają tu same kości, bez siatek. */
  catClips(source: Source): void {
    const parent = this.node({ name: 'CatClips' });
    const copies = new Map<number, number>();
    for (const { name, channels } of source.gltf.animations ?? []) {
      for (const { target } of channels) {
        // Skok i obrót całego ciała liczy gra, bo legowiska i koty stoją w różnych miejscach.
        const isLimb = source.gltf.nodes[target.node]?.name !== 'Root';
        if (name.includes('_LOD2_') && isLimb && !copies.has(target.node)) {
          const bone = must(source.gltf.nodes[target.node], 'kość');
          copies.set(target.node, this.node({ name: bone.name }, parent));
        }
      }
    }
    this.animations(source, copies, (name) => name.split('_LOD2_')[1]);
  }

  write(file: string): void {
    this.#gltf.buffers = [{ byteLength: this.#length }];
    const json = Buffer.from(JSON.stringify(this.#gltf));
    const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
    const header = Buffer.alloc(20);
    header.write('glTF', 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(28 + text.length + this.#length, 8);
    header.writeUInt32LE(text.length, 12);
    header.write('JSON', 16);
    const chunk = Buffer.alloc(8);
    chunk.writeUInt32LE(this.#length, 0);
    chunk.write('BIN\0', 4);
    const bytes = Buffer.concat([header, text, chunk, ...this.#chunks]);
    writeFileSync(file, bytes);
    process.stdout.write(`${file}: ${(bytes.length / 1e6).toFixed(2)} MB\n`);
  }
}

/** Wskazówki zegara: kąt w pliku i skala długości. Godzinowa jest krótsza. */
const CLOCK_HANDS = [
  { name: 'MinuteHand', side: -1, angle: 61, length: 1 },
  { name: 'HourHand', side: 1, angle: -49, length: 0.68 },
];
const CLOCK_CENTRE = [0, 0.2, 0.091];

/**
 * W pliku zegara wskazówki są nieruchomą częścią koperty. Tu dostają własne węzły na osi
 * tarczy, w pozycji na godzinie dwunastej, żeby gra mogła pokazywać nimi czas.
 */
function splitClockHands({ gltf, data }: Source): void {
  const node = must(
    gltf.nodes.find(({ mesh }) => mesh !== undefined),
    'zegar',
  );
  const mesh = must(gltf.meshes[must(node.mesh, 'siatka zegara')], 'siatka zegara');
  const primitive = must(mesh.primitives[0], 'bryła zegara');
  const read = (index: number): DataView => {
    const { bufferView, byteOffset = 0 } = must(gltf.accessors[index], 'accessor');
    const start =
      data.byteOffset + (gltf.bufferViews[bufferView]?.byteOffset ?? 0) + byteOffset;
    return new DataView(data.buffer, start);
  };
  const indexAccessor = must(primitive.indices, 'indeksy');
  const { componentType, count } = must(gltf.accessors[indexAccessor], 'indeksy');
  const indices = read(indexAccessor);
  const positions = read(must(primitive.attributes.POSITION, 'pozycje'));
  const groups = new Map<number, number[]>([
    [0, []],
    [-1, []],
    [1, []],
  ]);
  for (let i = 0; i < count; i += 3) {
    const corners = [0, 1, 2].map((k) =>
      componentType === 5123
        ? indices.getUint16((i + k) * 2, true)
        : indices.getUint32((i + k) * 4, true),
    );
    const mean = (axis: number): number =>
      corners.reduce((sum, v) => sum + positions.getFloat32((v * 3 + axis) * 4, true), 0) / 3;
    const near = Math.min(...corners.map((v) => positions.getFloat32((v * 3 + 2) * 4, true)));
    const isHand = near > 0.08 && Math.hypot(mean(0), mean(1) - 0.2) < 0.14 && mean(1) > 0.19;
    const isRim = near < 0.0895 && Math.hypot(mean(0), mean(1) - 0.2) > 0.12;
    const side = isHand && !isRim ? Math.sign(mean(0)) || 1 : 0;
    must(groups.get(side), 'grupa').push(...corners);
  }
  const addPart = (side: number): number => {
    const bytes = Buffer.from(new Uint16Array(must(groups.get(side), 'grupa')).buffer);
    const extended = must(chunks.get(gltf), 'dane');
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: extended.length,
      byteLength: bytes.length,
    });
    chunks.set(
      gltf,
      Buffer.concat([extended, bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]),
    );
    gltf.accessors.push({
      bufferView: gltf.bufferViews.length - 1,
      componentType: 5123,
      count: bytes.length / 2,
      type: 'SCALAR',
    });
    return gltf.accessors.length - 1;
  };
  const chunks = new Map<Gltf, Buffer>([[gltf, data]]);
  const root = must(gltf.nodes[must(gltf.scenes[0]?.nodes[0], 'korzeń')], 'korzeń');
  mesh.primitives = [{ ...primitive, indices: addPart(0) }];
  for (const { name, side, angle, length } of CLOCK_HANDS) {
    gltf.meshes.push({ primitives: [{ ...primitive, indices: addPart(side) }] });
    const turn = (-angle * Math.PI) / 180;
    const [cx = 0, cy = 0, cz = 0] = CLOCK_CENTRE;
    const first = gltf.nodes.length;
    gltf.nodes.push(
      { name, translation: CLOCK_CENTRE, children: [first + 1] },
      { name: `${name}Length`, scale: [1, length, 1], children: [first + 2] },
      {
        name: `${name}Shape`,
        mesh: gltf.meshes.length - 1,
        rotation: [0, 0, Math.sin(turn / 2), Math.cos(turn / 2)],
        translation: [
          -(cx * Math.cos(turn) - cy * Math.sin(turn)),
          -(cx * Math.sin(turn) + cy * Math.cos(turn)),
          -cz,
        ],
      },
    );
    (root.children ??= []).push(first);
  }
  extendedData.set(gltf, must(chunks.get(gltf), 'dane'));
}

const extendedData = new Map<Gltf, Buffer>();

const target = new URL('../public/assets/models/home/', import.meta.url);
const variants = [
  { file: 'Mol_Home.glb', textures: '1024', levels: ['', '_LOD1', '_LOD2'] },
  { file: 'Mol_Home_Lite.glb', textures: '512', levels: ['_LOD1', '_LOD2'] },
];
for (const { file, textures, levels } of variants) {
  const pack = new Pack();
  for (const model of MODELS) {
    const files = levels.map((level) =>
      readGlb(
        path.join(folder, level === '' ? 'game/models' : 'game/lite', `${model}${level}.glb`),
      ),
    );
    if (model === 'Clock') {
      for (const source of files) {
        splitClockHands(source);
        source.data = extendedData.get(source.gltf) ?? source.data;
      }
    }
    pack.model(files, textures);
  }
  pack.catClips(readGlb(path.join(folder, 'game/actors/Cat_02_LOD2.glb')));
  pack.write(new URL(file, target).pathname.replace(/^\/(\w:)/, '$1'));
}
