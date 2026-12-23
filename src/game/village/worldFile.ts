/** Pliki świata z tools/village/pack.py: gzip, w środku opis JSON i surowe tablice. */

const TYPES = {
  Float32: Float32Array,
  Int16: Int16Array,
  Uint16: Uint16Array,
  Uint8: Uint8Array,
  Int8: Int8Array,
  Uint32: Uint32Array,
} as const;

type TypeName = keyof typeof TYPES;
type ArrayOf<T extends TypeName> = InstanceType<(typeof TYPES)[T]>;

interface Table {
  arrays: Record<string, { type: TypeName; offset: number; length: number }>;
}

/** Bok sektora w metrach. */
export const SECTOR = 64;

export class WorldFile<Meta = unknown> {
  readonly meta: Meta;
  readonly #table: Table['arrays'];
  readonly #bytes: ArrayBuffer;
  readonly #start: number;

  constructor(bytes: ArrayBuffer) {
    const length = new DataView(bytes).getUint32(0, true);
    const meta = JSON.parse(
      new TextDecoder().decode(new Uint8Array(bytes, 4, length)),
    ) as Table;
    this.meta = meta as Meta;
    this.#table = meta.arrays;
    this.#bytes = bytes;
    this.#start = 4 + length;
  }

  has(name: string): boolean {
    return name in this.#table;
  }

  get<T extends TypeName>(name: string, type: T): ArrayOf<T> {
    const entry = this.#table[name];
    if (entry?.type !== type) {
      throw new Error(`Plik świata nie ma tablicy ${name} typu ${type}.`);
    }
    return new TYPES[type](
      this.#bytes,
      this.#start + entry.offset,
      entry.length,
    ) as ArrayOf<T>;
  }
}

/** Rozpakowuje gzip. Serwer mógł zrobić to już sam, dlatego decydują pierwsze bajty pliku. */
export async function unpack(source: ArrayBuffer): Promise<ArrayBuffer> {
  const [first, second] = new Uint8Array(source, 0, 2);
  if (first !== 0x1f || second !== 0x8b) {
    return source;
  }
  const stream = new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export const VILLAGE_ASSETS = `${import.meta.env.BASE_URL}assets/village/`;

export async function fetchVillage(path: string): Promise<ArrayBuffer> {
  const response = await fetch(VILLAGE_ASSETS + path);
  if (!response.ok) {
    throw new Error(`Nie udało się pobrać ${path} (${String(response.status)}).`);
  }
  return response.arrayBuffer();
}

export async function loadWorldFile<Meta>(path: string): Promise<WorldFile<Meta>> {
  return new WorldFile<Meta>(await unpack(await fetchVillage(path)));
}
