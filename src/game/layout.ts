/** Część pliku The_Bin_layout.json, z której korzysta gra. */
export interface BinLayout {
  version: string;
  grid: { size_uv: [number, number] };
  base: {
    caves: {
      id: string;
      rooms: Record<string, [number, number, number, number]>;
      threshold_uv: [number, number];
    }[];
  };
  layout_only: {
    future_piles: {
      id: string;
      anchor_uv: [number, number];
      materialized: boolean;
      collision_now: boolean;
    }[];
    anchors_uvh: Record<string, [number, number, number]>;
  };
  cutaway: Record<string, Record<string, (string | LayoutTrigger)[]>>;
  lighting: LayoutLight[];
}

interface LayoutTrigger {
  name: string;
  corners_uvh: [number, number, number][];
}

interface LayoutLight {
  uvh: [number, number, number];
  rgb: [number, number, number];
  power: number;
  radius: number;
}

export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Cave {
  id: string;
  /** Wartości extras.group_id węzłów ukrywanych, gdy Pix jest w środku. */
  groups: Set<string>;
  /** Strefy, w których wnętrze jest odsłonięte. */
  areas: Area[];
  /** Pokoje w kolejności z pliku, z literą jako nazwą. */
  rooms: (Area & { name: string })[];
  threshold: { x: number; z: number };
  /** Miejsce obok, z którego wnętrze też już widać, na przykład przedsionek przed korytarzem. */
  reveal?: Area;
}

/** Zamienia współrzędne planu [u, v] na metry w układzie glTF. */
export function readCaves(layout: BinLayout): Cave[] {
  const [sizeU, sizeV] = layout.grid.size_uv;
  return Object.entries(layout.cutaway).map(([id, entries]) => {
    const triggerKey = `${id}_Trigger`;
    const triggers = (entries[triggerKey] ?? []).filter((item) => typeof item !== 'string');
    const base = layout.base.caves.find((cave) => cave.id === id);
    if (base === undefined) {
      throw new Error(`Plik układu nie opisuje pokoi jaskini ${id}.`);
    }
    return {
      id,
      groups: new Set(Object.keys(entries).filter((name) => name !== triggerKey)),
      areas: triggers.map(({ corners_uvh: corners }) => {
        const xs = corners.map(([u]) => u - sizeU / 2);
        const zs = corners.map(([, v]) => v - sizeV / 2);
        return {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minZ: Math.min(...zs),
          maxZ: Math.max(...zs),
        };
      }),
      rooms: Object.entries(base.rooms).map(([name, [u0, v0, u1, v1]]) => ({
        name,
        minX: u0 - sizeU / 2,
        minZ: v0 - sizeV / 2,
        maxX: u1 - sizeU / 2,
        maxZ: v1 - sizeV / 2,
      })),
      threshold: {
        x: base.threshold_uv[0] - sizeU / 2,
        z: base.threshold_uv[1] - sizeV / 2,
      },
    };
  });
}

/** `margin` powiększa strefę o podaną liczbę metrów. */
export function isInsideCave(cave: Cave, x: number, z: number, margin: number): boolean {
  return cave.areas.some((area) => isInside(area, x, z, margin));
}

/** Z tej odległości od progu kot idący do domu może jeszcze ruszyć sam, w metrach. */
const DOORSTEP = 8;

/** Dom razem z korytarzem i placem przed wejściem, na którym czeka szereg kotów. */
export function isNearHome(cave: Cave, x: number, z: number): boolean {
  const { threshold } = cave;
  return (
    isInsideCave(cave, x, z, 0) || Math.hypot(x - threshold.x, z - threshold.z) < DOORSTEP
  );
}

export function isInside(area: Area, x: number, z: number, margin: number): boolean {
  return (
    x >= area.minX - margin &&
    x <= area.maxX + margin &&
    z >= area.minZ - margin &&
    z <= area.maxZ + margin
  );
}

export interface LocalLight {
  x: number;
  y: number;
  z: number;
  rgb: [number, number, number];
  /** Zasięg w metrach, gdy ma być mniejszy od zwykłego. */
  range?: number;
  /** Światło osłonięte ścianami nie zostawia odblasku na mokrej podłodze po drugiej stronie. */
  isEnclosed?: boolean;
  /** Mnożnik jasności. Mała lampka blisko mebli świeci dużo słabiej niż neon. */
  strength?: number;
}

/** Silne lampy przy ziemi, które mogą oświetlać postacie jako światła punktowe. */
export function readLocalLights(layout: BinLayout): LocalLight[] {
  const [sizeU, sizeV] = layout.grid.size_uv;
  return layout.lighting
    .filter(({ power, uvh }) => power >= 100 && uvh[2] < 6)
    .map(({ uvh: [u, v, height], rgb }) => ({
      x: u - sizeU / 2,
      y: height,
      z: v - sizeV / 2,
      rgb,
    }));
}

/** Punkt przygotowany w układzie mapy, na przykład GUARDIAN albo CHEST. */
export function readAnchor(
  layout: BinLayout,
  name: string,
): { x: number; y: number; z: number } {
  const anchor = layout.layout_only.anchors_uvh[name];
  if (anchor === undefined) {
    throw new Error(`Mapa nie ma punktu ${name}.`);
  }
  const [sizeU, sizeV] = layout.grid.size_uv;
  return { x: anchor[0] - sizeU / 2, y: anchor[2], z: anchor[1] - sizeV / 2 };
}
