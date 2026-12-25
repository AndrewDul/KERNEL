import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { prepareMaterial, type AtmosphereSource } from '../models.js';
import type { Structure } from '../structures.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { SalvageModel } from '../salvage/salvageModel.js';
import { INK } from './arcadeGame.js';
import { HEIGHT, Raster, WIDTH } from './raster.js';

/** Automat stoi przy północnej ścianie jaskini na wschodzie, z dala od przejść i znalezisk. */
export const ARCADE = { x: 57.2, z: -8.55, yaw: 0 } as const;
/** Miejsce Pixa przed pulpitem. */
export const PLAYER = { x: -0.13, z: 0.88 } as const;

const RAD = Math.PI / 180;
/** Te same liczby co w tools/hero/arcade.py. */
const SCREEN = { center: new Vector3(0, 1.8, 0.05), tilt: -10 * RAD, halfWidth: 0.4, halfHeight: 0.3 } as const;
const MARQUEE = { center: new Vector3(0, 2.425, 0.195), tilt: 0.13, halfWidth: 0.407, halfHeight: 0.095 } as const;
/** Czarny brzeg wokół obrazu w pikselach gry, żeby rama kineskopu nie ucinała wyniku. */
const EDGE = { x: 10, y: 8 } as const;
/** Zakrzywienie szkła kineskopu w metrach. */
const BULGE = 0.02;

/** Kształt podstawy dla tras i kolizji. */
export function arcadeStructure(): Structure {
  return {
    x: ARCADE.x,
    z: ARCADE.z,
    radius: 0.85,
    solids: [{ x: ARCADE.x, z: ARCADE.z + 0.02, yaw: ARCADE.yaw, halfX: 0.5, halfZ: 0.5 }],
    floorAt: () => undefined,
  };
}

/** Obudowa w świecie: ruchome sterowniki, obraz kineskopu i podświetlony szyld. */
export class Cabinet {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly raster: Raster;
  readonly #model: SalvageModel;
  readonly #small: HTMLCanvasElement;
  readonly #texture: DynamicTexture;
  readonly #screenPaint: PBRMaterial;
  readonly #signPaint: PBRMaterial;
  readonly #scale: number;
  readonly #lines: HTMLCanvasElement;
  #time = 0;
  /** Wychylenie dżojstika i wciśnięcie przycisków od 0 do 1. */
  readonly stick = { x: 0, y: 0 };
  readonly buttons = { buttonA: 0, buttonB: 0, buttonS: 0 };

  private constructor(model: SalvageModel, scene: Scene, atmosphere: AtmosphereSource, isSmall: boolean) {
    this.#model = model;
    this.node = model.root;
    this.node.position.set(ARCADE.x, 0, ARCADE.z);
    this.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), ARCADE.yaw);
    // Całkowita wielokrotność pikseli gry, więc każdy piksel jest równym kwadratem.
    this.#scale = isSmall ? 3 : 4;
    this.#small = createCanvas(WIDTH, HEIGHT);
    const context = this.#small.getContext('2d');
    if (context === null) {
      throw new Error('Przeglądarka nie daje płótna dla automatu.');
    }
    this.raster = new Raster(context);
    const size = {
      width: (WIDTH + 2 * EDGE.x) * this.#scale,
      height: (HEIGHT + 2 * EDGE.y) * this.#scale,
    };
    this.#lines = scanLines(size.width, size.height, this.#scale);
    this.#texture = new DynamicTexture('arcade screen', size, scene, true);
    this.#texture.anisotropicFilteringLevel = 8;
    this.#screenPaint = glass('arcade screen', this.#texture, scene, atmosphere);
    const screen = curvedPane('arcade screen', SCREEN.halfWidth, SCREEN.halfHeight, BULGE, scene);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    screen.material = this.#screenPaint;
    screen.position.copyFrom(SCREEN.center).addInPlace(tilted(SCREEN.tilt, 0, 0, -0.04));
    screen.rotation.x = SCREEN.tilt;
    const sign = new DynamicTexture('arcade sign', { width: 656, height: 152 }, scene, true);
    drawSign(sign);
    this.#signPaint = glass('arcade sign', sign, scene, atmosphere);
    const marquee = curvedPane('arcade sign', MARQUEE.halfWidth, MARQUEE.halfHeight, 0.004, scene);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    marquee.material = this.#signPaint;
    marquee.position.copyFrom(MARQUEE.center).addInPlace(tilted(MARQUEE.tilt, 0, 0, 0.0005));
    marquee.rotation.x = MARQUEE.tilt;
    for (const pane of [screen, marquee]) {
      pane.parent = this.node;
    }
    this.meshes = [...model.meshes, screen, marquee];
    // Tekstura jest gotowa dopiero po pierwszym rysunku, a ekran wczytywania czeka na wszystkie.
    this.raster.clear(INK.night);
    this.present(0, true);
  }

  static async load(
    library: SalvageLibrary,
    scene: Scene,
    atmosphere: AtmosphereSource,
    isSmall: boolean,
  ): Promise<Cabinet> {
    const [source, look] = await Promise.all([library.load('arcade', isSmall ? 1 : 0), library.look('arcade')]);
    const paint = look.createMaterial('arcade', 1.2);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    return new Cabinet(new SalvageModel('arcade', source, paint, scene), scene, atmosphere, isSmall);
  }

  /** Punkt w układzie automatu, w metrach świata. */
  at(x: number, y: number, z: number): Vector3 {
    return new Vector3(x, y, z)
      .applyRotationQuaternionInPlace(this.node.rotationQuaternion ?? Quaternion.Identity())
      .addInPlace(this.node.position);
  }

  /** Cztery rogi obrazu gry w świecie. Kadr musi pokazać je wszystkie. */
  get screenCorners(): Vector3[] {
    return [-1, 1].flatMap((x) =>
      [-1, 1].map((y) =>
        Vector3.TransformCoordinates(
          tilted(SCREEN.tilt, x * SCREEN.halfWidth, y * SCREEN.halfHeight, 0).addInPlace(SCREEN.center),
          this.node.computeWorldMatrix(true),
        ),
      ),
    );
  }

  get screenCenter(): Vector3 {
    return this.at(SCREEN.center.x, SCREEN.center.y, SCREEN.center.z);
  }

  /** Środek kuli dżojstika albo wierzch przycisku, na których leżą dłonie Pixa. */
  touchPoint(name: 'stick' | 'buttonA' | 'buttonB' | 'buttonS'): Vector3 {
    const node = this.#model.nodes.get(name)?.node;
    const up = name === 'stick' ? 0.135 : 0.018;
    return node === undefined
      ? this.at(0, 1.1, 0.3)
      : Vector3.TransformCoordinates(new Vector3(0, 0, up), node.computeWorldMatrix(true));
  }

  /** Przenosi stan sterowników na model. Gałka odchyla się wokół przegubu pod blatem. */
  moveControls(dt: number, x: number, y: number, pressed: { a: boolean; b: boolean; start: boolean }): void {
    const share = 1 - Math.exp(-26 * dt);
    this.stick.x += (x - this.stick.x) * share;
    this.stick.y += (y - this.stick.y) * share;
    const stick = this.#model.nodes.get('stick');
    if (stick !== undefined) {
      const lean = Quaternion.RotationAxis(new Vector3(0, 1, 0), this.stick.x * 0.3).multiply(
        Quaternion.RotationAxis(new Vector3(1, 0, 0), this.stick.y * 0.3),
      );
      (stick.node.rotationQuaternion ??= new Quaternion()).copyFrom(stick.rest.rotation.multiply(lean));
    }
    for (const [name, isDown] of [
      ['buttonA', pressed.a],
      ['buttonB', pressed.b],
      ['buttonS', pressed.start],
    ] as const) {
      this.buttons[name] += (Number(isDown) - this.buttons[name]) * share;
      const entry = this.#model.nodes.get(name);
      if (entry !== undefined) {
        const down = new Vector3(0, 0, -0.009 * this.buttons[name]).applyRotationQuaternionInPlace(entry.rest.rotation);
        entry.node.position.copyFrom(entry.rest.position).addInPlace(down);
      }
    }
  }

  /** Przenosi mały obraz na kineskop: ostre piksele, linie, wolny jasny pas i odrobina szumu. */
  present(dt: number, isCalm: boolean): void {
    this.#time += dt;
    const context = this.#texture.getContext() as CanvasRenderingContext2D;
    const { width, height } = this.#texture.getSize();
    context.imageSmoothingEnabled = false;
    context.globalAlpha = 1;
    context.fillStyle = '#010208';
    context.fillRect(0, 0, width, height);
    const scale = this.#scale;
    context.drawImage(this.#small, EDGE.x * scale, EDGE.y * scale, WIDTH * scale, HEIGHT * scale);
    context.drawImage(this.#lines, 0, 0);
    if (!isCalm) {
      const band = ((this.#time * 90) % (height * 1.5)) - height * 0.25;
      context.fillStyle = 'rgb(190 220 255 / 4%)';
      context.fillRect(0, band, width, height * 0.16);
    }
    this.#texture.update(false);
    // Stary zasilacz: jasność lekko faluje, ale nigdy nie miga ostro.
    const hum = isCalm ? 0 : 0.035 * Math.sin(this.#time * 11) * Math.sin(this.#time * 2.3);
    this.#screenPaint.emissiveIntensity = 1.9 + hum;
    this.#signPaint.emissiveIntensity = 1.05 + hum * 2;
  }

  setEnabled(isOn: boolean): void {
    this.node.setEnabled(isOn);
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Stała nakładka: ciemniejszy brzeg każdego wiersza pikseli i przyciemnione rogi. */
function scanLines(width: number, height: number, scale: number): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    return canvas;
  }
  context.fillStyle = 'rgb(0 0 10 / 34%)';
  for (let y = scale - 1; y < height; y += scale) {
    context.fillRect(0, y, width, 1);
  }
  context.fillStyle = 'rgb(0 0 10 / 12%)';
  for (let x = scale - 1; x < width; x += scale) {
    context.fillRect(x, 0, 1, height);
  }
  const edge = context.createRadialGradient(width / 2, height / 2, height * 0.45, width / 2, height / 2, width * 0.66);
  edge.addColorStop(0, 'rgb(0 0 8 / 0%)');
  edge.addColorStop(1, 'rgb(0 0 8 / 62%)');
  context.fillStyle = edge;
  context.fillRect(0, 0, width, height);
  return canvas;
}

function drawSign(texture: DynamicTexture): void {
  const context = texture.getContext() as CanvasRenderingContext2D;
  const small = createCanvas(WIDTH, 60);
  const inner = small.getContext('2d');
  if (inner === null) {
    return;
  }
  const raster = new Raster(inner);
  raster.rect(0, 0, 164, 38, '#1a0f3c');
  raster.rect(0, 26, 164, 12, '#3a1458');
  for (let i = 0; i < 9; i++) {
    raster.rect(i * 20 - 2, 26, 1, 12, INK.pink);
  }
  raster.rect(0, 25, 164, 1, INK.pink);
  raster.rect(0, 31, 164, 1, '#8a2a7a');
  raster.text('KERNEL', 11, 5, INK.cyan, 2);
  raster.text('ARCADE', 84, 5, INK.amber, 2);
  raster.rect(6, 22, 152, 1, INK.white);
  context.imageSmoothingEnabled = false;
  context.drawImage(small, 0, 0, 164, 38, 0, 0, 656, 152);
  texture.update(false);
}

/** Szkło: ciemne, gładkie i świecące obrazem, więc łapie też odbicia jaskini. */
function glass(name: string, texture: DynamicTexture, scene: Scene, atmosphere: AtmosphereSource): PBRMaterial {
  const paint = new PBRMaterial(name, scene);
  paint.albedoColor = new Color3(0.01, 0.012, 0.016);
  paint.metallic = 0;
  paint.roughness = 0.16;
  paint.emissiveTexture = texture;
  paint.emissiveColor = Color3.White();
  paint.backFaceCulling = false;
  prepareMaterial(paint, atmosphere);
  return paint;
}

const tilted = (angle: number, x: number, y: number, z: number): Vector3 =>
  new Vector3(x, y, z).applyRotationQuaternionInPlace(Quaternion.RotationAxis(new Vector3(1, 0, 0), angle));

/** Lekko wypukła szyba przodem do +Z. Wiersz 0 obrazu jest u góry. */
function curvedPane(name: string, halfWidth: number, halfHeight: number, bulge: number, scene: Scene): Mesh {
  const [columns, rows] = [14, 10];
  const data = new VertexData();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const x = (column / columns) * 2 - 1;
      const y = 1 - (row / rows) * 2;
      positions.push(x * halfWidth, y * halfHeight, bulge * (1 - (x * x + y * y) / 2));
      const normal = new Vector3((bulge * x) / halfWidth, (bulge * y) / halfHeight, 1).normalize();
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(column / columns, row / rows);
      if (row < rows && column < columns) {
        const a = row * (columns + 1) + column;
        const b = a + columns + 1;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}
