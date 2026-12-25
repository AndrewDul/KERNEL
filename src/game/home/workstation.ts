import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips, type ClipLibrary } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import type { LocalLight } from '../layout.js';
import { GAME_SCALE } from '../gameScale.js';
import { Model, requireNode, type AtmosphereSource } from '../models.js';
import { toWorld, type BoxFootprint, type Structure } from '../structures.js';
import { isInFrame, type ViewArea } from '../view.js';
import { Screen } from './screen.js';

export interface WorkstationModels {
  desk: AssetContainer;
  chair: AssetContainer;
  computer: AssetContainer;
  lamp: AssetContainer;
  mug: AssetContainer;
}

/** Skala całego stanowiska. Meble i przedmioty na nich rosną razem, więc do siebie pasują. */
export const DESK_SCALE = GAME_SCALE.workstation;

/**
 * Ustawienia w układzie biurka z manifestu paczki: +Z w stronę krzesła, +X w prawo.
 * Ten układ, tak jak wszystkie wymiary biurka w kodzie, jest w skali 1. `point` zamienia go
 * na metry świata.
 */
const PLACES = {
  desk: [0, 0, 0],
  chair: [0.15, 0, 0.21],
  computer: [0.08, 0.5635, 0],
  lamp: [0.576, 0.5635, -0.079],
  mug: [-0.57, 0.5635, 0.115],
} as const;

/** Biurko stoi tyłem do zachodniej ściany domu Patcha, ekranem w stronę kamery. */
export const WORKSTATION = { x: -52.55, z: -54, yaw: Math.PI / 2 } as const;

/** Obrys biurka i wsuniętego krzesła: środek i połowy boków w układzie biurka. */
const SOLIDS = [
  { x: 0, z: 0, halfX: 0.74, halfZ: 0.36 },
  { x: 0.15, z: 0.3, halfX: 0.22, halfZ: 0.14 },
] as const;

export type ChairClip = 'Chair_Out' | 'Chair_In' | 'Chair_ToWork' | 'Chair_FromWork';
export type DrawerIndex = 0 | 1 | 2;
export const DRAWERS = [0, 1, 2] as const;

const LAMP_RGB: LocalLight['rgb'] = [1, 0.56, 0.2];

/** Bryły stanowiska na mapie. Osobno, bo testy sprawdzają nimi przejścia bez modeli. */
export function createDeskStructure(): Structure {
  const solids = SOLIDS.map(({ x, z, halfX, halfZ }): BoxFootprint => {
    const center = toWorld(WORKSTATION, x * DESK_SCALE, z * DESK_SCALE);
    return {
      ...center,
      yaw: WORKSTATION.yaw,
      halfX: halfX * DESK_SCALE,
      halfZ: halfZ * DESK_SCALE,
    };
  });
  return {
    x: WORKSTATION.x,
    z: WORKSTATION.z,
    radius: 0.95 * DESK_SCALE,
    solids,
    floorAt: () => undefined,
  };
}

/** Miejsce pracy Patcha: biurko z szufladami, krzesło, komputer, lampka i kubek. */
export class Workstation {
  readonly meshes: AbstractMesh[];
  readonly structure = createDeskStructure();
  readonly screen: Screen;
  readonly mug: TransformNode;
  readonly lampLight: LocalLight;
  readonly #node: TransformNode;
  readonly #chair: ClipMixer;
  readonly #carriage: TransformNode;
  readonly #drawers: readonly { mixer: ClipMixer; node: TransformNode; slot: TransformNode }[];
  readonly #bulbs: PBRMaterial[] = [];
  readonly #bulbColor = new Color3(1, 0.32, 0.043);
  #isLampOn = true;
  /** Kto korzysta z biurka. Rezerwacja zapobiega siadaniu dwóch postaci na jednym krześle. */
  user: 'pix' | 'mol' | undefined;

  constructor(models: WorkstationModels, scene: Scene, atmosphere: AtmosphereSource) {
    this.#node = new TransformNode('Workstation', scene);
    this.#node.position.set(WORKSTATION.x, 0, WORKSTATION.z);
    this.#node.rotation.y = WORKSTATION.yaw;
    this.#node.scaling.setAll(DESK_SCALE);

    const chairClips = takeClips(models.chair);
    const deskClips = takeClips(models.desk);
    shareFoundry(models);
    const place = (name: keyof typeof PLACES): Model => {
      const model = new Model(`Mol ${name}`, models[name], scene, atmosphere);
      model.node.parent = this.#node;
      const [x, y, z] = PLACES[name];
      model.node.position.set(x, y, z);
      return model;
    };
    const desk = place('desk');
    const chair = place('chair');
    const computer = place('computer');
    const lamp = place('lamp');
    const mug = place('mug');
    this.mug = mug.node;
    this.meshes = [desk, chair, computer, lamp, mug].flatMap(({ meshes }) => meshes);

    this.#chair = new ClipMixer(chairClips, chair.nodes);
    this.#carriage = requireNode(chair.nodes, 'Carriage');
    this.#drawers = DRAWERS.map((index) => {
      const name = `Drawer_0${String(index + 1)}`;
      const clips: ClipLibrary = new Map(
        [...deskClips].filter(([clip]) => clip.startsWith(name)),
      );
      return {
        mixer: new ClipMixer(clips, desk.nodes),
        node: requireNode(desk.nodes, name),
        slot: requireNode(desk.nodes, `ItemSlot_${String(index + 1)}`),
      };
    });

    this.screen = new Screen(scene);
    for (const material of [...models.computer.materials, ...models.lamp.materials]) {
      if (!(material instanceof PBRMaterial)) {
        continue;
      }
      if (material.name === 'CRT_Screen') {
        material.emissiveTexture = this.screen.texture;
        material.emissiveColor = Color3.White();
        material.emissiveIntensity = 1.15;
      } else if (material.name === 'Bulb_Amber') {
        this.#bulbs.push(material);
      }
    }
    const bulb = this.point(0.403, 0.92, 0.039);
    this.lampLight = {
      x: bulb.x,
      y: bulb.y,
      z: bulb.z,
      rgb: LAMP_RGB,
      range: 3.5 * DESK_SCALE,
      strength: 0.07,
      isEnclosed: true,
    };
    this.#node.computeWorldMatrix(true);
  }

  /** Punkt podany w układzie biurka w skali 1, w metrach świata. */
  point(x: number, y: number, z: number): Vector3 {
    const world = toWorld(WORKSTATION, x * DESK_SCALE, z * DESK_SCALE);
    return new Vector3(world.x, y * DESK_SCALE, world.z);
  }

  /** Kierunek podany w układzie biurka. */
  direction(x: number, y: number, z: number): Vector3 {
    const world = toWorld({ x: 0, z: 0, yaw: WORKSTATION.yaw }, x, z);
    return new Vector3(world.x, y, world.z).normalize();
  }

  /** O ile krzesło jest odsunięte od biurka, w układzie biurka. */
  get chairOffset(): number {
    return this.#carriage.position.z;
  }

  playChair(clip: ChairClip): void {
    this.#chair.play(clip, { loop: false, fade: 0 });
  }

  moveDrawer(index: DrawerIndex, isOpen: boolean): void {
    const name = `Drawer_0${String(index + 1)}_${isOpen ? 'Open' : 'Close'}`;
    this.#drawers[index]?.mixer.play(name, { loop: false, fade: 0 });
  }

  drawerOffset(index: DrawerIndex): number {
    return this.#drawers[index]?.node.position.z ?? 0;
  }

  /** Węzeł wnętrza szuflady, na którym leży przedmiot. */
  drawerSlot(index: DrawerIndex): TransformNode {
    const drawer = this.#drawers[index];
    if (drawer === undefined) {
      throw new Error(`Biurko nie ma szuflady ${String(index)}.`);
    }
    return drawer.slot;
  }

  get isLampOn(): boolean {
    return this.#isLampOn;
  }

  set isLampOn(isOn: boolean) {
    this.#isLampOn = isOn;
    for (const bulb of this.#bulbs) {
      bulb.emissiveColor = isOn ? this.#bulbColor : this.#bulbColor.scale(0.015);
    }
  }

  /** Odkłada kubek na podstawkę. */
  returnMug(): void {
    const [x, y, z] = PLACES.mug;
    this.mug.position.set(x, y, z);
    this.mug.rotation.set(0, 0, 0);
  }

  update(dt: number, view: ViewArea): void {
    const isVisible = isInFrame(
      view,
      { x: WORKSTATION.x, y: 0, z: WORKSTATION.z },
      1.8 * DESK_SCALE,
    );
    this.#node.setEnabled(isVisible);
    for (const mixer of [this.#chair, ...this.#drawers.map((drawer) => drawer.mixer)]) {
      if (mixer.current !== undefined) {
        mixer.advance(dt);
        mixer.apply();
      }
    }
    this.screen.update(dt, isVisible);
  }
}

/** Wszystkie meble mają ten sam atlas, więc gra trzyma go w pamięci tylko raz. */
function shareFoundry(models: WorkstationModels): void {
  const shared = models.desk.materials.find(({ name }) => name === 'Foundry');
  if (shared === undefined) {
    throw new Error('Biurko nie ma materiału Foundry.');
  }
  for (const container of [models.chair, models.computer, models.lamp, models.mug]) {
    for (const mesh of container.meshes) {
      if (mesh.material?.name === 'Foundry') {
        mesh.material = shared;
      }
    }
    const spare = container.materials.filter(({ name }) => name === 'Foundry');
    container.materials = container.materials.filter(({ name }) => name !== 'Foundry');
    for (const material of spare) {
      material.dispose();
    }
  }
}
