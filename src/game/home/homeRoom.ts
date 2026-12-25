import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { morphKey, takeClips, type ClipLibrary } from '../animation/clips.js';
import { nodesByName, prepareMaterial, prepareMaterials, requireNode, type AtmosphereSource } from '../models.js';
import type { Obstacle, Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import { LodSwitch } from '../sharedBody.js';
import { distanceToBox, toWorld } from '../structures.js';
import { isInFrame, type ViewArea } from '../view.js';
import { Furniture } from './furniture.js';
import type { HomeLight } from './homeLights.js';
import { HOME_LAYOUT, type HomeRoomName } from './homeLayout.js';
import { RoomMesh, SoftMesh, type Influence, type RoomPart, type SoftPart } from './roomMesh.js';
import { DESK_SCALE, WORKSTATION } from './workstation.js';

/** Środki pokoi i promień, w którym mieszczą się wszystkie ich meble. */
const ROOM_CENTRES: Readonly<Record<HomeRoomName, Vec2>> = {
  A: { x: -46.5, z: -55 },
  B: { x: -34.5, z: -54.5 },
};
const ROOM_RADIUS = 8;
/** Najmniejsza liczba pikseli na metr dla dwóch dokładniejszych wariantów siatek. */
const LOD_PIXELS = [56, 24] as const;
/** Otwierane książki. Tylko one mają osobne, wyginane kartki. */
const OPENABLE = new Set(['read', 'special']);
/** Tłok taboretu. Schowany mieści się cały w kolumnie. */
const POST = { height: 0.4, diameter: 0.055 } as const;
/** Wskazówka godzinowa i minutowa zegara obracają się co tyle sekund. */
const CLOCK_EVERY = 1;

/** Barwy lamp razem z ich siłą. */
const WARM = [3.4, 1.72, 0.6] as const;
const STRIP = [4.3, 2.15, 0.8] as const;
const TURQUOISE = [0.35, 1.25, 1.2] as const;
const MONITOR = [0.16, 0.62, 0.52] as const;
/** Punkt tuż przed ekranem monitora w układzie biurka, w skali 1. */
const MONITOR_FRONT = { x: 0.08, y: 0.95, z: 0.3 } as const;

/** Świecąca część: klosz lampy, skala radia albo ekran szafy, z niezależną jasnością. */
export class Glow {
  readonly material: PBRMaterial;
  readonly #colour: Color3;
  readonly #albedo: Color3;
  #level = -1;

  constructor(material: PBRMaterial, level: number) {
    this.material = material;
    this.#colour = material.emissiveColor.clone();
    this.#albedo = material.albedoColor.clone();
    this.level = level;
  }

  /** Jasność od 0 (zgaszone) do 1 (pełna). */
  get level(): number {
    return this.#level;
  }

  set level(level: number) {
    if (level === this.#level) {
      return;
    }
    this.#level = level;
    // Zgaszony klosz nie jest czarny, tylko przygaszony jak szkło w półmroku.
    // Zmiana składowych, a nie całego koloru, bo podstawienie nowego każe silnikowi sprawdzić
    // od nowa wszystkie siatki sceny, a migoczący ekran robi to w każdej klatce.
    this.#colour.scaleToRef(0.02 + 0.98 * level, this.material.emissiveColor);
    Color3.LerpToRef(
      this.#colour.scale(0.25),
      this.#albedo,
      Math.min(1, level),
      this.material.albedoColor,
    );
  }

  set tint(colour: Color3 | undefined) {
    const { level } = this;
    this.#colour.copyFrom(colour ?? this.#colour);
    this.#level = -1;
    this.level = level;
  }
}

/** Meble i przedmioty obu pokoi Patcha: siatki, ruchome części, światła i kolizje. */
export class HomeRoom {
  readonly meshes: AbstractMesh[] = [];
  /** Klipy legowiska wspólne dla wszystkich kotów. */
  readonly catClips: ClipLibrary;
  readonly lights: readonly HomeLight[];
  /** Postacie, przed którymi zatrzymują się drzwi i szuflady. */
  actors: readonly Obstacle[] = [];
  readonly #pieces = new Map<string, Furniture>();
  readonly #children = new Map<Furniture, Furniture[]>();
  readonly #rigid: { room: HomeRoomName; mesh: RoomMesh; nodes: readonly TransformNode[] }[] = [];
  readonly #owners = new Map<TransformNode, Furniture>();
  readonly #lods: Readonly<Record<HomeRoomName, LodSwitch[]>> = { A: [], B: [] };
  readonly #glows = new Map<string, Glow>();
  readonly #pages = new Map<string, AbstractMesh[]>();
  readonly #influences = new Map<string, Influence>();
  readonly #shown: Record<HomeRoomName, boolean> = { A: true, B: true };
  #clockIn = 0;
  /** Żarówka lampy warsztatowej. Jedzie za ruchomym ramieniem. */
  readonly #benchBulb = new Vector3();
  readonly #bulbOffset = new Vector3();

  constructor(
    containers: readonly AssetContainer[],
    scene: Scene,
    atmosphere: AtmosphereSource,
  ) {
    const clips = new Map(containers.flatMap((container) => [...takeClips(container)]));
    this.catClips = new Map([...clips].filter(([name]) => !name.includes('_')));
    for (const container of containers) {
      for (const texture of container.textures) {
        scene.addTexture(texture);
      }
      for (const material of container.materials) {
        scene.addMaterial(material);
      }
    }
    const roots = nodesByName(containers.flatMap(({ rootNodes }) => rootNodes));
    const catRoot = roots.get('CatClips');
    const sources = new Map(
      [...new Set(HOME_LAYOUT.map(({ model }) => model))].map((model) => [
        model,
        requireNode(roots, model),
      ]),
    );
    const getInfluences = (): ReadonlyMap<string, Influence> => this.#influences;
    for (const placement of HOME_LAYOUT) {
      const { id, model, parent, slot } = placement;
      const owner = parent === undefined ? undefined : this.get(parent);
      const source = sources.get(model);
      if (source === undefined) {
        throw new Error(`Plik mebli nie ma modelu ${model}.`);
      }
      const own = new Map([...clips].filter(([name]) => name.startsWith(`${model}_`)));
      const base = owner === undefined ? null : slot === undefined ? owner.node : owner.find(slot);
      const piece = new Furniture(placement, source, base, scene, own, getInfluences);
      this.#pieces.set(id, piece);
      if (owner !== undefined) {
        this.#children.set(owner, [...(this.#children.get(owner) ?? []), piece]);
      }
    }
    this.#buildMeshes(sources, scene);
    this.#addPost(scene, atmosphere);
    // Kopie materiałów świateł powstają wcześniej, bo wtyczki świata nie da się skopiować.
    for (const container of containers) {
      prepareMaterials(container, atmosphere);
    }
    for (const glow of this.#glows.values()) {
      prepareMaterial(glow.material, atmosphere);
    }
    for (const mesh of containers.flatMap(({ meshes }) => meshes)) {
      mesh.dispose(false, false);
    }
    catRoot?.dispose();

    this.lights = this.#createLights();
    this.setClock(new Date());
  }

  get(id: string): Furniture {
    const piece = this.#pieces.get(id);
    if (piece === undefined) {
      throw new Error(`W domu Patcha nie ma ${id}.`);
    }
    return piece;
  }

  get pieces(): Iterable<Furniture> {
    return this.#pieces.values();
  }

  /** Świecąca część mebla. `Amber` to ciepłe światło, a `Signal` turkusowy ekran. */
  glow(id: string, material: 'Amber' | 'Signal' = 'Amber'): Glow {
    const glow = this.#glows.get(`${id} ${material}`);
    if (glow === undefined) {
      throw new Error(`${id} nie ma części świecącej ${material}.`);
    }
    return glow;
  }

  /** Kartki widać tylko w otwartej książce, więc zamknięta nie dokłada pracy karcie. */
  showPages(id: string, isShown: boolean): void {
    for (const page of this.#pages.get(id) ?? []) {
      page.setEnabled(isShown);
    }
  }

  /** Zabiera przedmiot ze sceny albo go oddaje. */
  setPresent(id: string, isPresent: boolean): void {
    const piece = this.get(id);
    piece.node.scaling.setAll(isPresent ? 1 : 0);
    piece.refreshMatrices();
    piece.isDirty = true;
  }

  addTo(grid: NavGrid): void {
    for (const piece of this.#pieces.values()) {
      if (piece.structure.solids.length > 0) {
        grid.addStructure(piece.structure);
      }
    }
  }

  setClock(time: Date): void {
    const minutes = time.getMinutes() + time.getSeconds() / 60;
    const hours = (time.getHours() % 12) + minutes / 60;
    const clock = this.get('clock');
    for (const [name, share] of [
      ['MinuteHand', minutes / 60],
      ['HourHand', hours / 12],
    ] as const) {
      const hand = clock.find(name);
      hand.rotationQuaternion?.set(0, 0, -Math.sin(share * Math.PI), Math.cos(share * Math.PI));
    }
    clock.refreshMatrices();
    clock.isDirty = true;
  }

  update(dt: number, view: ViewArea, pixelsHigh: number): void {
    this.#clockIn -= dt;
    if (this.#clockIn <= 0) {
      this.#clockIn = CLOCK_EVERY;
      this.setClock(new Date());
    }
    for (const piece of this.#pieces.values()) {
      piece.update(dt, (before, after) =>
        this.actors.some(({ x, z, radius }) => {
          const gap = distanceToBox(after, x, z);
          return gap < radius && gap < distanceToBox(before, x, z) - 1e-5;
        }),
      );
    }
    this.#sync();
    const pixelsPerMetre = pixelsHigh / (view.halfHeight * 2);
    for (const room of ['A', 'B'] as const) {
      const isShown = isInFrame(view, { ...ROOM_CENTRES[room], y: 1 }, ROOM_RADIUS);
      this.#shown[room] = isShown;
      for (const lod of this.#lods[room]) {
        lod.update(isShown ? pixelsPerMetre : undefined);
      }
    }
  }

  /** Przepisuje do siatek położenia części, które ruszyły się od ostatniej klatki. */
  #sync(): void {
    const dirty = new Set<Furniture>();
    const mark = (piece: Furniture): void => {
      dirty.add(piece);
      for (const child of this.#children.get(piece) ?? []) {
        if (!child.isHeld) {
          child.refreshMatrices();
          mark(child);
        }
      }
    };
    for (const piece of this.#pieces.values()) {
      if (piece.isDirty) {
        mark(piece);
        piece.isDirty = false;
      }
    }
    if (dirty.size === 0) {
      return;
    }
    Vector3.TransformCoordinatesToRef(
      this.#bulbOffset,
      this.get('bench').find('LampHead').getWorldMatrix(),
      this.#benchBulb,
    );
    for (const { mesh, nodes } of this.#rigid) {
      for (const node of nodes) {
        const owner = this.#owners.get(node);
        if (owner !== undefined && dirty.has(owner)) {
          mesh.move(node);
        }
      }
    }
  }

  #buildMeshes(sources: ReadonlyMap<string, TransformNode>, scene: Scene): void {
    const rigid = new Map<
      string,
      { room: HomeRoomName; material: Material; parts: RoomPart[]; glow?: string }
    >();
    const soft = new Map<HomeRoomName, { material: Material; parts: SoftPart[] }>();
    for (const piece of this.#pieces.values()) {
      const { room } = piece.placement;
      const source = sources.get(piece.model);
      for (const { name, shapes, material } of readShapes(source)) {
        const node = piece.find(name);
        this.#owners.set(node, piece);
        if (shapes[0]?.morphTargetManager) {
          if (piece.model === 'Book' || piece.model === 'Simulacra') {
            this.#addPage(piece, node, shapes[0]);
            continue;
          }
          const group = soft.get(room) ?? { material, parts: [] };
          group.parts.push({ key: `${piece.id} ${name}`, node, shapes });
          soft.set(room, group);
          continue;
        }
        // Każde światło ma własny materiał, więc gaśnie niezależnie od pozostałych.
        if (piece.id === 'bench' && material.name === 'Amber' && shapes[0] !== undefined) {
          this.#bulbOffset.copyFrom(shapes[0].getBoundingInfo().boundingBox.center);
        }
        const isGlow = material.name === 'Amber' || material.name === 'Signal';
        const key = isGlow ? `${piece.id} ${material.name}` : `${room} ${material.name}`;
        const group = rigid.get(key) ?? { room, material, parts: [] };
        group.parts.push({ node, shapes });
        rigid.set(key, isGlow ? { ...group, glow: key } : group);
      }
    }
    for (const [key, { room, material, parts, glow }] of rigid) {
      let own = material;
      if (glow !== undefined && material instanceof PBRMaterial) {
        const copy: PBRMaterial = material.clone(`Home ${key}`);
        // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
        own = copy;
        this.#glows.set(glow, new Glow(copy, 1));
      }
      const mesh = new RoomMesh(`Home ${key}`, scene, parts, own);
      this.#rigid.push({ room, mesh, nodes: parts.map(({ node }) => node) });
      this.#addLevels(room, mesh.levels);
    }
    for (const [room, { material, parts }] of soft) {
      const mesh = new SoftMesh(`Home ${room} soft`, scene, parts, material);
      for (const [key, influence] of mesh.influences) {
        this.#influences.set(key, influence);
      }
      this.#addLevels(room, mesh.levels);
    }
  }

  /** Tłok siłownika pod siedziskiem taboretu. Wysuwa się z kolumny, gdy siedzisko jedzie w górę. */
  #addPost(scene: Scene, atmosphere: AtmosphereSource): void {
    const post = CreateCylinder(
      'Stool post',
      { height: POST.height, diameter: POST.diameter, tessellation: 20 },
      scene,
    );
    const metal = new PBRMaterial('Stool post', scene);
    metal.albedoColor = new Color3(0.32, 0.33, 0.36);
    metal.metallic = 0.9;
    metal.roughness = 0.32;
    prepareMaterial(metal, atmosphere);
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    post.material = metal;
    post.parent = this.get('stool').find('Swivel');
    post.position.y = 0.02 - POST.height / 2;
    post.isPickable = false;
    post.receiveShadows = true;
    this.meshes.push(post);
  }

  #addLevels(room: HomeRoomName, levels: readonly Mesh[]): void {
    this.#lods[room].push(new LodSwitch(levels.map((mesh) => [mesh]), LOD_PIXELS));
    this.meshes.push(...levels);
  }

  #addPage(piece: Furniture, node: TransformNode, source: AbstractMesh): void {
    if (!OPENABLE.has(piece.id) || !(source instanceof Mesh)) {
      return;
    }
    const page = source.clone(`${piece.id} ${source.name}`, node);
    // Kopia ma położenie z pliku, a tu niesie je już węzeł kartki.
    page.position.setAll(0);
    page.rotationQuaternion = null;
    page.rotation.setAll(0);
    page.isPickable = false;
    page.receiveShadows = true;
    page.alwaysSelectAsActiveMesh = true;
    const morphs = source.morphTargetManager?.clone();
    if (morphs !== undefined) {
      page.morphTargetManager = morphs;
      for (let index = 0; index < morphs.numTargets; index++) {
        this.#influences.set(
          `${piece.id} ${morphKey(source.name, index)}`,
          morphs.getTarget(index),
        );
      }
    }
    page.setEnabled(false);
    this.#pages.set(piece.id, [...(this.#pages.get(piece.id) ?? []), page]);
    this.meshes.push(page);
  }

  #createLights(): HomeLight[] {
    const panel = this.get('panel');
    const always = (): number => 1;
    const lampLight = (id: string): HomeLight => {
      const glow = this.glow(id);
      return {
        at: this.get(id).point('LightOrigin'),
        range: 5.5,
        rgb: WARM,
        level: () => glow.level,
      };
    };
    const bulb = this.glow('bench');
    const screen = this.glow('panel', 'Signal');
    // Listwy przy ścianach należą do mapy. Tu oświetlają meble, które przy nich stoją.
    const strip = (x: number, y: number, z: number, range: number): HomeLight => ({
      at: new Vector3(x, y, z),
      range,
      rgb: STRIP,
      level: always,
    });
    const monitor = toWorld(
      WORKSTATION,
      MONITOR_FRONT.x * DESK_SCALE,
      MONITOR_FRONT.z * DESK_SCALE,
    );
    return [
      { at: this.#benchBulb, range: 4.5, rgb: WARM, level: () => bulb.level },
      lampLight('lamp'),
      lampLight('lantern'),
      { at: panel.at(0, 1.6, 0.95), range: 3.2, rgb: TURQUOISE, level: () => screen.level },
      {
        at: new Vector3(monitor.x, MONITOR_FRONT.y * DESK_SCALE, monitor.z),
        range: 2.4,
        rgb: MONITOR,
        level: always,
      },
      strip(-46.5, 2.9, -54.9, 9),
      strip(-35, 2.9, -54.6, 8.5),
    ];
  }
}

/** Siatki modelu z ich wariantami LOD. */
function readShapes(
  source: TransformNode | undefined,
): { name: string; shapes: AbstractMesh[]; material: Material }[] {
  const meshes = (source?.getChildMeshes() ?? []).filter(
    (mesh) => mesh instanceof AbstractMesh && mesh.getTotalVertices() > 0,
  );
  return meshes
    .filter(({ name }) => !name.includes('@'))
    .map((mesh) => {
      if (mesh.material === null) {
        throw new Error(`Siatka ${mesh.name} nie ma materiału.`);
      }
      const simpler = [1, 2].flatMap((level) =>
        meshes.filter(({ name }) => name === `${mesh.name}@${String(level)}`),
      );
      return { name: mesh.name, shapes: [mesh, ...simpler], material: mesh.material };
    });
}
