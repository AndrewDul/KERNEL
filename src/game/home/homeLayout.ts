/**
 * Ustawienie mebli i drobiazgów w domu Patcha (jaskinia C01). Metry, przód modelu +Z, obrót
 * wokół osi Y. Rzeczy z `parent` mają położenie w układzie mebla, na którym stoją.
 *
 * Pokój A leży na x od −53,5 do −39,5, pokój B na x od −39,5 do −29,5, a oba na z od −59,5 do
 * −49,5. Punktem wyjścia był plan z paczki. Zmiany względem niego opisują komentarze.
 */

export type HomeModel =
  | 'Banner'
  | 'Bed'
  | 'Bench'
  | 'Book'
  | 'Bookcase'
  | 'Clock'
  | 'Crate'
  | 'Dracaena'
  | 'Fern'
  | 'Ficus'
  | 'Flowers'
  | 'Iron'
  | 'Ivy'
  | 'Lamp'
  | 'Lantern'
  | 'Monstera'
  | 'Mug'
  | 'Nest'
  | 'Nightstand'
  | 'Notebook'
  | 'PCB'
  | 'Panel'
  | 'Radio'
  | 'Rug'
  | 'Screw'
  | 'Screwdriver'
  | 'Shelf'
  | 'Sideboard'
  | 'Simulacra'
  | 'SnakePlant'
  | 'Stool'
  | 'Wardrobe';

export type HomeRoomName = 'A' | 'B';

export interface Placement {
  id: string;
  model: HomeModel;
  room: HomeRoomName;
  position: readonly [x: number, y: number, z: number];
  yaw?: number;
  /** Mebel, na którym stoi przedmiot, i jego węzeł, na przykład wnętrze szuflady. */
  parent?: string;
  slot?: string;
}

const QUARTER = Math.PI / 2;
/** Tyle metrów od środka legowiska kot staje przed skokiem. */
export const NEST_APPROACH = 1.62;

/** Legowiska wzdłuż bliższych kamerze ścian. Każde ma własne dojście od strony niskiego brzegu. */
const NESTS: readonly (readonly [x: number, z: number, yaw: number])[] = [
  [-30.35, -54.75, -QUARTER + 0.08],
  [-30.45, -53.1, -QUARTER - 0.1],
  [-30.75, -50.9, -QUARTER * 1.5],
  [-32.45, -50.4, Math.PI + 0.08],
  [-34.15, -50.5, Math.PI - 0.12],
  [-35.8, -50.35, Math.PI + 0.05],
];

/**
 * Rośliny w lukach między meblami. Stoją tyłem do ściany, bo z tej strony mają krótsze liście, i
 * poza zasięgiem drzwi, szuflad oraz miejsc, z których Pix i Patch używają mebli.
 */
const PLANTS: readonly Placement[] = [
  // Róg między biurkiem a warsztatem.
  { id: 'plant 1', model: 'Ficus', room: 'A', position: [-52.8, 0, -58.8], yaw: 0.35 },
  { id: 'plant 2', model: 'Fern', room: 'A', position: [-52.93, 0, -56.7], yaw: QUARTER },
  { id: 'plant 3', model: 'Monstera', room: 'A', position: [-52.9, 0, -51.3], yaw: QUARTER },
  { id: 'plant 4', model: 'SnakePlant', room: 'A', position: [-47.47, 0, -59.05] },
  { id: 'plant 5', model: 'Dracaena', room: 'A', position: [-44.38, 0, -58.9] },
  { id: 'plant 6', model: 'Monstera', room: 'A', position: [-40.08, 0, -58.9] },
  { id: 'plant 7', model: 'Ficus', room: 'B', position: [-33.38, 0, -58.95], yaw: 0.2 },
];

export const HOME_LAYOUT: readonly Placement[] = [
  // Pokój A: warsztat, komoda z półką i szafa połączeniowa wzdłuż północnej ściany.
  { id: 'bench', model: 'Bench', room: 'A', position: [-49.6, 0, -58.35] },
  { id: 'stool', model: 'Stool', room: 'A', position: [-49.6, 0, -57.8] },
  // Narzędzia leżą bliżej krawędzi niż w planie i rękojeścią do siedzącego. Z głębi blatu nikt
  // by ich nie dosięgnął.
  {
    id: 'iron',
    model: 'Iron',
    room: 'A',
    parent: 'bench',
    position: [0.42, 1.034, 0.36],
    yaw: Math.PI,
  },
  {
    id: 'screwdriver',
    model: 'Screwdriver',
    room: 'A',
    parent: 'bench',
    position: [-0.42, 1.034, 0.36],
    yaw: Math.PI,
  },
  { id: 'screw', model: 'Screw', room: 'A', parent: 'bench', position: [0.29, 1.034, 0.52] },
  { id: 'pcb', model: 'PCB', room: 'A', parent: 'bench', position: [0, 1.034, 0.38] },
  { id: 'sideboard', model: 'Sideboard', room: 'A', position: [-46.1, 0, -58.5] },
  { id: 'radio', model: 'Radio', room: 'A', parent: 'sideboard', position: [-0.6, 1.101, 0.2] },
  {
    id: 'flowers',
    model: 'Flowers',
    room: 'A',
    parent: 'sideboard',
    position: [0.638, 1.101, 0.16],
  },
  {
    id: 'notebook',
    model: 'Notebook',
    room: 'A',
    parent: 'sideboard',
    position: [0.023, 1.101, 0.3],
    yaw: 0.2,
  },
  { id: 'shelf', model: 'Shelf', room: 'A', position: [-46.1, 1.63, -59.01] },
  { id: 'ivy', model: 'Ivy', room: 'A', parent: 'shelf', position: [0.718, 0.439, 0] },
  { id: 'clock', model: 'Clock', room: 'A', parent: 'shelf', position: [0.162, 0.439, 0] },
  ...[0, 1, 2, 3, 4, 5].map(
    (index): Placement => ({
      id: `volume ${String(index)}`,
      model: 'Book',
      room: 'A',
      parent: 'shelf',
      position: [-0.804 + index * 0.094, 0.439, 0.126],
      yaw: QUARTER,
    }),
  ),
  { id: 'banner', model: 'Banner', room: 'A', position: [-43.85, 1.34, -59.12] },
  // Bliżej środka niż w planie, bo Patch przy dźwigni wchodził plecami w ścianę działową.
  { id: 'panel', model: 'Panel', room: 'A', position: [-41.75, 0, -58.45] },

  // Pokój B: regał, szafa, łóżko i kąt kotów.
  { id: 'bookcase', model: 'Bookcase', room: 'B', position: [-37.8, 0, -58.55] },
  {
    id: 'special',
    model: 'Simulacra',
    room: 'B',
    parent: 'bookcase',
    position: [-0.123, 0.957, 0.269],
  },
  {
    id: 'read',
    model: 'Book',
    room: 'B',
    parent: 'bookcase',
    position: [-0.343, 0.913, 0.28],
    yaw: QUARTER,
  },
  { id: 'mug', model: 'Mug', room: 'B', parent: 'bookcase', position: [-0.248, 0.913, -0.124] },
  { id: 'wardrobe', model: 'Wardrobe', room: 'B', position: [-35.1, 0, -58.45] },
  // Szafka nocna stoi po stronie, z której się wsiada do łóżka. Od ściany nie dało się podejść.
  { id: 'bed', model: 'Bed', room: 'B', position: [-30.6, 0, -57.6] },
  { id: 'nightstand', model: 'Nightstand', room: 'B', position: [-32.2, 0, -58.7] },
  { id: 'lamp', model: 'Lamp', room: 'B', parent: 'nightstand', position: [0, 0.951, 0] },
  { id: 'rug', model: 'Rug', room: 'B', position: [-34.3, 0, -54.1], yaw: 0.35 },
  ...NESTS.map(
    ([x, z, yaw], index): Placement => ({
      id: `nest ${String(index + 1)}`,
      model: 'Nest',
      room: 'B',
      position: [x, 0, z],
      yaw,
    }),
  ),
  // Latarnia stoi na skrzynce przy legowiskach. Na regale nikt nie sięgał do włącznika.
  { id: 'crate', model: 'Crate', room: 'B', position: [-37.7, 0, -50.55], yaw: 0.25 + Math.PI },
  { id: 'lantern', model: 'Lantern', room: 'B', parent: 'crate', position: [0, 0.282, 0] },

  ...PLANTS,

  // Zawartość szuflad i szaf. Jedzie razem z nimi.
  {
    id: 'spare driver',
    model: 'Screwdriver',
    room: 'A',
    parent: 'bench',
    slot: 'ItemSlot_D3',
    position: [0.1, 0, 0.12],
    yaw: QUARTER,
  },
  {
    id: 'spare board',
    model: 'PCB',
    room: 'A',
    parent: 'bench',
    slot: 'ItemSlot_D6',
    position: [0, 0, 0.12],
    yaw: 0.15,
  },
  {
    id: 'sideboard mug',
    model: 'Mug',
    room: 'A',
    parent: 'sideboard',
    slot: 'ItemSlot_1',
    position: [-0.42, 0, 0.22],
    yaw: 0.6,
  },
  {
    id: 'atlas',
    model: 'Notebook',
    room: 'B',
    parent: 'bookcase',
    slot: 'ItemSlot_D1',
    position: [0, 0, 0.05],
    yaw: -0.15,
  },
  {
    id: 'diary',
    model: 'Notebook',
    room: 'B',
    parent: 'nightstand',
    slot: 'ItemSlot_D3',
    position: [0, 0, 0.02],
    yaw: 0.1,
  },
  {
    id: 'wardrobe mug',
    model: 'Mug',
    room: 'B',
    parent: 'wardrobe',
    slot: 'ItemSlot_0',
    position: [-0.4, 0, 0.3],
    yaw: 0.4,
  },
  {
    id: 'wardrobe log',
    model: 'Notebook',
    room: 'B',
    parent: 'wardrobe',
    slot: 'ItemSlot_D2',
    position: [0, 0, 0.05],
    yaw: 0.2,
  },
];

/** Mebel, który ma legowisko danego kota. */
export function nestOf(cat: string): string {
  return `nest ${String(Number(cat.slice(-2)))}`;
}
