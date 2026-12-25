import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Atmosphere } from './atmosphere.js';
import { isInside, isInsideCave, type Cave } from './layout.js';
import { MeshMerger } from './meshMerger.js';
import { NavGrid } from './navGrid.js';
import { isReplacedCollision, zoneSolids, type ScrapZone } from './scrap/zones.js';
import { SurfacePlugin } from './surfaceMaterial.js';
import { SurfaceMap } from './surfaceMap.js';
import { isNearFrame, type ViewArea } from './view.js';
import { isCut, wingFloor } from './office/wing.js';

interface GltfExtras {
  role?: string;
  group_id?: string;
}

/** Odczytuje extras węzła glTF. Siatka z kilkoma materiałami ma je na węźle nadrzędnym. */
function extrasOf(node: Node): GltfExtras {
  const metadata = node.metadata as { gltf?: { extras?: GltfExtras } } | null | undefined;
  const extras = metadata?.gltf?.extras;
  if (extras !== undefined) {
    return extras;
  }
  return node.parent === null ? {} : extrasOf(node.parent);
}

/** Czas zanikania dachu i elementów zasłaniających wnętrze, w sekundach. */
const FADE_TIME = 0.45;
/** Lista obiektów zmienia się dopiero po takim ruchu kamery, w metrach. */
const CULL_STEP = 2;
const SURFACE_AREA = { minX: -64, minZ: -64, size: 128, cells: 640 } as const;
/**
 * Od tej odległości od środka mapy wysokie ściany Kosza po stronie kamery rozstępują się
 * wokół Pixa (surfaceMaterial.ts). Kliknięcie przechodzi przez nie, jakby ich nie było.
 */
const NEAR_RIM = 61.8;
/** Reguły odsłaniania wnętrza jaskini, takie jak w shaderze mapy. */
const HIDDEN_ABOVE = 1;
const INNER_WALL = 3.8;
const CAVE_MARGIN = 0.2;
/** Poziomy odbić: posadzka i platforma. */
export const PLATEAU_HEIGHT = 2.4;

interface StaticMesh {
  mesh: AbstractMesh;
  center: Vector3;
  radius: number;
}

/** Jaskinie mapy mają po dwa prostokąty w shaderze, a korytarz i gabinet po jednym. */
const slotsOf = (index: number): readonly number[] => (index < 3 ? [index * 2, index * 2 + 1] : [index + 3]);

interface CaveState {
  cave: Cave;
  meshes: AbstractMesh[];
  /** Wysokość dachu, korony i innych części ukrywanych, gdy Pix jest w środku. */
  surface: SurfaceMap;
  inside: boolean;
  open: number;
}

/** Widoczna mapa: kopie elementów w kadrze, odsłanianie jaskiń i wysokość powierzchni. */
export class BinWorld {
  /** Siatki mapy w kadrze z zapasem. Z tej listy korzystają odbicia i cienie. */
  readonly inView: AbstractMesh[] = [];
  readonly materials: PBRMaterial[] = [];
  readonly surface = new SurfaceMap(SURFACE_AREA);
  /** To samo co `surface`, ale bez części jaskiń, które znikają po wejściu do środka. */
  readonly #fixedSurface = new SurfaceMap(SURFACE_AREA);
  readonly spill: BaseTexture;
  readonly #container: AssetContainer;
  readonly #caves: CaveState[];
  readonly #static: StaticMesh[] = [];
  #culled: ViewArea | undefined;
  #atmosphere: Atmosphere | undefined;

  constructor(
    container: AssetContainer,
    copies: ReadonlyMap<string, Float32Array>,
    caves: readonly Cave[],
  ) {
    this.#container = container;
    this.#caves = caves.map((cave) => ({
      cave,
      meshes: [],
      surface: new SurfaceMap(SURFACE_AREA),
      inside: false,
      open: 0,
    }));
    let spill: BaseTexture | null = null;
    for (const material of container.materials) {
      if (!(material instanceof PBRMaterial)) {
        continue;
      }
      this.materials.push(material);
      const isDeck = material.name === 'Deck';
      if (isDeck) {
        spill = material.emissiveTexture;
        material.emissiveTexture = null;
      }
      // Wtyczka rejestruje się w materiale sama.
      new SurfacePlugin(material, isDeck ? 'wet-floor' : 'map', () => this.#atmosphere);
    }
    if (spill === null) {
      throw new Error('Materiał Deck nie zawiera mapy poświaty.');
    }
    this.spill = spill;

    const merger = new MeshMerger();
    const merged = new Set<AbstractMesh>();
    for (const node of container.getNodes()) {
      const all = copies.get(node.name);
      if (all === undefined) {
        continue;
      }
      const { group_id: group = '' } = extrasOf(node);
      const parts = [node, ...node.getChildMeshes()].filter(
        (part): part is Mesh => part instanceof Mesh && part.getTotalVertices() > 0,
      );
      // Sklejone kopie to kilkanaście razy mniej wywołań rysowania niż osobne instancje.
      for (const part of parts) {
        merger.add(part, all, group);
        merged.add(part);
      }
    }

    for (const mesh of container.meshes) {
      if (mesh.getTotalVertices() === 0 || merged.has(mesh)) {
        continue;
      }
      mesh.computeWorldMatrix(true);
      const { group_id: group, role } = extrasOf(mesh);
      if (role !== 'CABLE') {
        this.surface.addMesh(mesh);
        const cave = this.#caves.find((state) => state.cave.groups.has(group ?? ''));
        (cave?.surface ?? this.#fixedSurface).addMesh(mesh);
      }
      merger.add(mesh, new Float32Array(mesh.getWorldMatrix().asArray()), group ?? '');
      merged.add(mesh);
    }

    const scene = container.scene;
    for (const { mesh, group } of merger.build(scene)) {
      scene.removeMesh(mesh);
      container.meshes.push(mesh);
      const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
      this.#static.push({ mesh, center: centerWorld.clone(), radius: radiusWorld });
      this.#caves.find(({ cave }) => cave.groups.has(group))?.meshes.push(mesh);
    }
    for (const mesh of merged) {
      mesh.dispose(true);
    }
    for (const mesh of container.meshes) {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.computeWorldMatrix(true);
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
    }
  }

  get meshes(): AbstractMesh[] {
    return this.#static.map(({ mesh }) => mesh);
  }

  /** Dodaje mapę do sceny. Od tej chwili materiały korzystają ze stanu otoczenia. */
  show(atmosphere: Atmosphere): void {
    this.#atmosphere = atmosphere;
    for (const [index, { cave }] of this.#caves.entries()) {
      const rooms = {
        minX: Math.min(...cave.rooms.map((room) => room.minX)),
        minZ: Math.min(...cave.rooms.map((room) => room.minZ)),
        maxX: Math.max(...cave.rooms.map((room) => room.maxX)),
        maxZ: Math.max(...cave.rooms.map((room) => room.maxZ)),
      };
      // Korytarz to strefa, która nie pokrywa się z żadnym pokojem.
      const hall = cave.areas.find(
        (area) => !isInside(rooms, (area.minX + area.maxX) / 2, (area.minZ + area.maxZ) / 2, 0),
      );
      for (const [offset, slot] of slotsOf(index).entries()) {
        const area = offset === 0 ? rooms : (hall ?? rooms);
        atmosphere.caveAreas.set([area.minX, area.minZ, area.maxX, area.maxZ], slot * 4);
      }
    }
    this.#container.addAllToScene();
  }

  /** Dach i ściany spoza mapy, które znikają razem z wnętrzem jaskini. */
  addCover(cave: string, mesh: AbstractMesh): void {
    this.#caves.find((state) => state.cave.id === cave)?.meshes.push(mesh);
  }

  /** Bryła, która zasłania widok i drogę strzału, dopóki jaskinia jest zamknięta. */
  addCaveSurface(cave: string, mesh: AbstractMesh): void {
    this.surface.addMesh(mesh);
    this.#caves.find((state) => state.cave.id === cave)?.surface.addMesh(mesh);
  }

  /** Dodaje do mapy wysokości obiekt spoza mapy, na przykład kontener. */
  addSurface(mesh: AbstractMesh): void {
    this.surface.addMesh(mesh);
    this.#fixedSurface.addMesh(mesh);
  }

  /**
   * Wysokość tego, co widać w miejscu (x, z) promienia widzenia na wysokości `rayY`.
   * Pomija to, co ukrywa odsłonięta jaskinia i ściany Kosza po stronie kamery, bo kliknięcie
   * ma trafić w widoczną za nimi podłogę. Te same reguły stosuje shader w surfaceMaterial.ts.
   * `seesInside` traktuje wszystkie jaskinie jak odsłonięte.
   */
  visibleHeight(x: number, z: number, rayY: number, seesInside = false): number {
    if (Math.max(x, z) > NEAR_RIM) {
      return 0;
    }
    let height = this.#fixedSurface.height(x, z);
    for (const { surface, open } of this.#caves) {
      if (open < 0.5 && !seesInside) {
        height = Math.max(height, surface.height(x, z));
      }
    }
    if (height <= HIDDEN_ABOVE) {
      return height;
    }
    // Promień trafia w podłogę w tym miejscu, bo kamera patrzy wzdłuż (−1, −1, −1).
    const floorX = x - rayY;
    const floorZ = z - rayY;
    for (const { cave, open } of this.#caves) {
      if ((open >= 0.5 || seesInside) && isInsideCave(cave, floorX, floorZ, CAVE_MARGIN)) {
        // W skrzydle z gabinetem hałda z mapy jest wycięta, więc zostaje sama podłoga.
        if (isCut(x, z)) {
          return 0;
        }
        // Zostają tylko niskie ścianki wewnątrz pokoi, reszta przed wnętrzem znika.
        const isInnerWall =
          height < INNER_WALL && isInsideCave(cave, x + 0.25, z + 0.25, CAVE_MARGIN);
        return isInnerWall ? height : 0;
      }
    }
    return height;
  }

  /** Jaskinie zakryte dachem, bo Pix jest na zewnątrz. */
  get closedCaves(): Cave[] {
    return this.#caves.filter(({ open }) => open < 0.5).map(({ cave }) => cave);
  }

  update(x: number, z: number, elapsed: number, view: ViewArea): void {
    for (const [index, state] of this.#caves.entries()) {
      // Różne progi wejścia i wyjścia zapobiegają migotaniu na granicy.
      const margin = state.inside ? 0.6 : 0.1;
      const { reveal } = state.cave;
      state.inside =
        isInsideCave(state.cave, x, z, margin) || (reveal !== undefined && isInside(reveal, x, z, margin - 0.1));
      const wanted = state.inside ? 1 : 0;
      if (state.open === wanted) {
        continue;
      }
      const step = elapsed / FADE_TIME;
      state.open =
        wanted > state.open ? Math.min(1, state.open + step) : Math.max(0, state.open - step);
      const eased = state.open * state.open * (3 - 2 * state.open);
      for (const mesh of state.meshes) {
        mesh.visibility = 1 - eased;
        mesh.setEnabled(state.open < 1);
      }
      for (const slot of slotsOf(index)) {
        this.#atmosphere?.caveOpen.set([eased], slot);
      }
      this.#culled = undefined;
    }
    this.#cull(view);
  }

  #cull(view: ViewArea): void {
    const last = this.#culled;
    if (
      last !== undefined &&
      Math.abs(view.x - last.x) < CULL_STEP &&
      Math.abs(view.z - last.z) < CULL_STEP &&
      Math.abs(view.halfHeight - last.halfHeight) < 1 &&
      Math.abs(view.halfWidth - last.halfWidth) < 1
    ) {
      return;
    }
    this.#culled = { ...view };
    this.inView.length = 0;
    for (const { mesh, center, radius } of this.#static) {
      if (mesh.isEnabled() && isNearFrame(view, center, radius)) {
        this.inView.push(mesh);
      }
    }
  }
}

/** Buduje siatkę ruchu z pliku The_Bin_Collision.glb i brył stert w strefach Z01–Z17. */
export function createNavGrid(
  container: AssetContainer,
  size: number,
  zones: readonly ScrapZone[],
): NavGrid {
  const walk: number[] = [];
  const solid: number[] = [];
  const point = new Vector3();
  for (const mesh of container.meshes) {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    if (positions === null || indices === null || isReplacedCollision(mesh.name)) {
      continue;
    }
    const matrix = mesh.computeWorldMatrix(true);
    const target = mesh.name.startsWith('COL_Walk') ? walk : solid;
    for (const index of indices) {
      Vector3.TransformCoordinatesFromFloatsToRef(
        positions[index * 3] ?? 0,
        positions[index * 3 + 1] ?? 0,
        positions[index * 3 + 2] ?? 0,
        matrix,
        point,
      );
      target.push(point.x, point.y, point.z);
    }
  }
  for (const value of zoneSolids(zones)) {
    solid.push(value);
  }
  walk.push(...wingFloor());
  return new NavGrid(
    { walk: new Float32Array(walk), solid: new Float32Array(solid) },
    { minX: -size / 2, minZ: -size / 2, sizeX: size, sizeZ: size, cell: 0.1, isCut },
  );
}
