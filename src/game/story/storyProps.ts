import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { GAME_SCALE } from '../gameScale.js';
import { DESK_SCALE } from '../home/workstation.js';
import { drawableMeshes, prepareMaterial, type AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import { isInFrame, type ViewArea } from '../view.js';
import { PLACES, PLATE_SLOTS } from './places.js';

const ITEMS = GAME_SCALE.items;
/** Wymiary w skali 1. Węzły przedmiotów są powiększone o GAME_SCALE.items. */
export const BLOCK_HEIGHT = 0.2;
const PLATE_THICKNESS = 0.05;

/**
 * Przedmioty misji, których nie ma w żadnej paczce modeli: kartka, bloki danych, płyta
 * strażnika, przewód i rzeczy z szuflad. Powstają z prostych brył, więc łatwo je podmienić.
 */
export class StoryProps {
  readonly meshes: AbstractMesh[];
  readonly note: TransformNode;
  readonly blocks: readonly TransformNode[];
  readonly plate: TransformNode;
  /** Baterie w jaskiniach, w kolejności z pliku places.ts. */
  readonly batteries: readonly TransformNode[];
  /** Rzeczy w szufladach od najniższej: kursor, notatki i bateria. */
  readonly drawerItems: readonly [TransformNode, TransformNode, TransformNode];
  readonly #scene: Scene;
  readonly #grid: NavGrid;
  readonly #glow: PBRMaterial;
  readonly #plateGlow: PBRMaterial;
  readonly #cableMaterial: PBRMaterial;
  #cable: Mesh | undefined;
  #time = 0;
  /** Ile bloków leży na płycie. Z każdym świeci mocniej. */
  power = 0;

  constructor(scene: Scene, atmosphere: AtmosphereSource, grid: NavGrid) {
    this.#scene = scene;
    this.#grid = grid;
    const material = (
      name: string,
      color: [number, number, number],
      metallic: number,
      roughness: number,
      glow?: [number, number, number],
    ): PBRMaterial => {
      const result = new PBRMaterial(name, scene);
      result.albedoColor = Color3.FromArray(color);
      result.metallic = metallic;
      result.roughness = roughness;
      if (glow !== undefined) {
        result.emissiveColor = Color3.FromArray(glow);
      }
      prepareMaterial(result, atmosphere);
      return result;
    };
    const steel = material('Data steel', [0.09, 0.1, 0.13], 0.8, 0.42);
    this.#glow = material('Data glow', [0.01, 0.02, 0.03], 0, 0.3, [0.05, 0.9, 1]);
    this.#plateGlow = material('Plate glow', [0.02, 0.02, 0.02], 0, 0.3, [1, 0.45, 0.1]);
    const brass = material('Old brass', [0.5, 0.3, 0.1], 0.9, 0.38);
    const red = material('Battery red', [0.45, 0.04, 0.06], 0.1, 0.45);
    const paper = material('Note paper', [0.82, 0.76, 0.6], 0, 0.85, [0.24, 0.21, 0.15]);
    const pages = material('Mol pages', [0.8, 0.72, 0.52], 0, 0.85, [0.1, 0.085, 0.05]);
    this.#cableMaterial = material('Link cable', [0.02, 0.02, 0.025], 0.2, 0.5, [0, 0.2, 0.25]);

    this.note = new TransformNode('Torn note', scene);
    const sheet = this.#part(
      CreateGround('note', { width: 0.34, height: 0.42 }, scene),
      this.note,
      paper,
      [0, 0.02, 0],
    );
    sheet.rotation.y = 0.5;
    paper.albedoTexture = drawNote(scene);
    paper.backFaceCulling = false;
    pages.backFaceCulling = false;

    this.blocks = PLACES.blocks.map((_, index) => {
      const node = new TransformNode(`Data block ${String(index + 1)}`, scene);
      const half = BLOCK_HEIGHT / 2;
      this.#part(
        CreateBox('block', { width: 0.25, height: BLOCK_HEIGHT, depth: 0.2 }, scene),
        node,
        steel,
        [0, half, 0],
      );
      for (const y of [0.055, 0.1, 0.145]) {
        this.#part(
          CreateBox('block light', { width: 0.256, height: 0.014, depth: 0.15 }, scene),
          node,
          this.#glow,
          [0, y, 0],
        );
      }
      for (const x of [-0.1, 0.1]) {
        this.#part(
          CreateBox(
            'block rim',
            { width: 0.03, height: BLOCK_HEIGHT + 0.012, depth: 0.212 },
            scene,
          ),
          node,
          brass,
          [x, half, 0],
        );
      }
      return node;
    });

    const charge = material('Battery glow', [0.01, 0.03, 0.02], 0, 0.3, [0.15, 1, 0.45]);
    this.batteries = PLACES.batteries.map((place, index) => {
      const node = new TransformNode(`Cave battery ${String(index + 1)}`, scene);
      const layers = [
        { diameter: 0.13, height: 0.16, y: 0.11, look: red },
        { diameter: 0.136, height: 0.03, y: 0.03, look: brass },
        { diameter: 0.136, height: 0.03, y: 0.19, look: brass },
        { diameter: 0.134, height: 0.022, y: 0.11, look: charge },
        { diameter: 0.05, height: 0.03, y: 0.22, look: brass },
      ];
      for (const { diameter, height, y, look } of layers) {
        const layer = CreateCylinder('cell', { diameter, height, tessellation: 24 }, scene);
        this.#part(layer, node, look, [0, y, 0]);
      }
      // Świecący krąg na podłodze, żeby baterię było widać w ciemnym pokoju.
      this.#part(
        CreateTorus('cell ring', { diameter: 0.34, thickness: 0.012, tessellation: 40 }, scene),
        node,
        charge,
        [0, 0.012, 0],
      );
      this.#stand(node, place);
      return node;
    });

    this.plate = new TransformNode('Power plate', scene);
    this.#part(
      CreateCylinder(
        'plate',
        { diameterBottom: 1.16, diameterTop: 1.06, height: PLATE_THICKNESS, tessellation: 8 },
        scene,
      ),
      this.plate,
      steel,
      [0, PLATE_THICKNESS / 2, 0],
    );
    this.#part(
      CreateTorus('plate ring', { diameter: 0.92, thickness: 0.03, tessellation: 40 }, scene),
      this.plate,
      this.#plateGlow,
      [0, PLATE_THICKNESS, 0],
    );

    const cursor = new TransformNode('Bent cursor', scene);
    const arrow = this.#part(
      CreatePolyhedron('cursor', { type: 0, size: 0.045 }, scene),
      cursor,
      this.#glow,
      [0, 0.04, 0],
    );
    arrow.scaling.set(0.7, 0.35, 1.5);
    const notes = new TransformNode('Mol notes', scene);
    for (const [index, turn] of [0.1, -0.15, 0.04].entries()) {
      const page = this.#part(
        CreateGround('page', { width: 0.15, height: 0.19 }, scene),
        notes,
        pages,
        [0, 0.015 + index * 0.006, 0],
      );
      page.rotation.y = turn;
    }
    const battery = new TransformNode('Battery', scene);
    const body = this.#part(
      CreateCylinder('battery', { diameter: 0.07, height: 0.14, tessellation: 20 }, scene),
      battery,
      red,
      [0, 0.04, 0],
    );
    const cap = this.#part(
      CreateCylinder('battery cap', { diameter: 0.072, height: 0.03, tessellation: 20 }, scene),
      battery,
      brass,
      [0.08, 0.04, 0],
    );
    body.rotation.z = Math.PI / 2;
    cap.rotation.z = Math.PI / 2;
    this.drawerItems = [cursor, notes, battery];
    for (const node of [this.note, this.plate, ...this.blocks, ...this.batteries]) {
      node.scaling.setAll(ITEMS);
    }
    // Rzeczy w szufladach leżą w powiększonym już biurku.
    for (const node of this.drawerItems) {
      node.scaling.setAll(ITEMS / DESK_SCALE);
    }

    this.meshes = drawableMeshes(
      [
        this.note,
        this.plate,
        ...this.blocks,
        ...this.batteries,
        ...this.drawerItems,
      ].flatMap((node) =>
        node.getChildMeshes(),
      ),
    );
    this.#stand(this.note, PLACES.note);
    this.#stand(this.plate, PLACES.plate);
  }

  /** Stawia blok w miejscu z mapy. */
  layBlock(index: number): void {
    const place = PLACES.blocks[index];
    const block = this.blocks[index];
    if (place !== undefined && block !== undefined) {
      block.parent = null;
      block.rotation.set(0, index * 1.1, 0);
      this.#stand(block, place);
    }
  }

  /** Stawia blok na kolejnym miejscu płyty. */
  placeBlock(index: number, slot: number): void {
    const block = this.blocks[index];
    if (block !== undefined) {
      const { x, y, z } = this.platePoint(slot);
      block.parent = null;
      block.rotation.set(0, slot * 0.4, 0);
      block.position.set(x, y, z);
    }
  }

  platePoint(slot: number): Vector3 {
    const offset = PLATE_SLOTS[slot] ?? { x: 0, z: 0 };
    const { x, y, z } = this.plate.position;
    return new Vector3(x + offset.x * ITEMS, y + PLATE_THICKNESS * ITEMS, z + offset.z * ITEMS);
  }

  /** Rozwiesza przewód między wtyczką Pixa a strażnikiem. */
  connect(from: Vector3, to: Vector3): void {
    this.disconnect();
    const path: Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const share = i / 24;
      const point = Vector3.Lerp(from, to, share);
      point.y -= Math.sin(Math.PI * share) * 0.22 * GAME_SCALE.pix;
      path.push(point);
    }
    this.#cable = CreateTube(
      'link',
      { path, radius: 0.018 * GAME_SCALE.pix, tessellation: 8 },
      this.#scene,
    );
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    this.#cable.material = this.#cableMaterial;
    this.#cable.isPickable = false;
    this.#cable.alwaysSelectAsActiveMesh = true;
  }

  disconnect(): void {
    this.#cable?.dispose();
    this.#cable = undefined;
  }

  update(dt: number, view: ViewArea): void {
    this.#time += dt;
    const pulse = 0.75 + 0.25 * Math.sin(this.#time * 2.6);
    this.#glow.emissiveColor.set(0.05 * pulse, 0.9 * pulse, pulse);
    const charge = (0.12 + this.power * 0.45) * (0.8 + 0.2 * Math.sin(this.#time * 5));
    this.#plateGlow.emissiveColor.set(charge, charge * 0.45, charge * 0.1);
    const flow = 0.5 + 0.5 * Math.sin(this.#time * 12);
    this.#cableMaterial.emissiveColor.set(0, 0.25 + flow * 0.5, 0.3 + flow * 0.6);
    for (const node of [this.note, this.plate, ...this.blocks]) {
      if (node.parent === null && node.metadata !== 'taken') {
        node.setEnabled(isInFrame(view, node.position, ITEMS));
      }
    }
  }

  /** Chowa przedmiot, który Pix już zabrał. */
  take(node: TransformNode): void {
    node.metadata = 'taken';
    node.setEnabled(false);
  }

  #stand(node: TransformNode, { x, z }: Vec2): void {
    node.position.set(x, this.#grid.floorHeight(x, z) ?? 0, z);
  }

  #part(
    mesh: Mesh,
    parent: TransformNode,
    material: PBRMaterial,
    [x, y, z]: [number, number, number],
  ): Mesh {
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    // Babylon składa klasy materiałów z mixinów, więc reguła nie rozpoznaje dziedziczenia.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    mesh.material = material;
    return mesh;
  }
}

/** Kartka w kratkę z oderwanym dołem i początkiem kodu. */
function drawNote(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture('Torn note', { width: 128, height: 160 }, scene, true);
  const context = texture.getContext() as CanvasRenderingContext2D;
  context.fillStyle = '#efe4c4';
  context.fillRect(0, 0, 128, 160);
  context.strokeStyle = 'rgb(70 90 150 / 35%)';
  for (let y = 18; y < 160; y += 14) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(128, y);
    context.stroke();
  }
  context.fillStyle = '#232842';
  context.font = '700 62px Georgia, serif';
  context.fillText('1', 30, 84);
  context.font = '700 40px Georgia, serif';
  context.fillText('…', 64, 84);
  context.fillStyle = '#5a4a34';
  context.beginPath();
  context.moveTo(0, 160);
  for (let x = 0; x <= 128; x += 8) {
    context.lineTo(x, 128 + ((x * 7) % 19));
  }
  context.lineTo(128, 160);
  context.fill();
  texture.update(true);
  return texture;
}
