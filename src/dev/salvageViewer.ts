import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Scene } from '@babylonjs/core/scene.js';
import { startEngine } from '../engine.js';
import { createEnvironment } from '../game/environment.js';
import { downloadEarly, parseModel, type ModelFile } from '../game/files.js';
import { ITEM_IDS, type ItemId } from '../game/items/defs.js';
import { HeroLook, heroOf } from '../game/salvage/heroMaterial.js';
import { GRAPHS, type GraphOwner } from '../game/salvage/graphs.js';
import { LOOKS } from '../game/salvage/looks.js';
import { mergeSalvage, SalvageModel } from '../game/salvage/salvageModel.js';

/**
 * Studio modeli z odzysku, tylko w `npm run dev` pod adresem `?odzysk`. Robi zdjęcia prawdziwych
 * modeli w jednym świetle: ikony do plecaka (przezroczyste tło) i plansze do oceny.
 */
export interface SalvagePhoto {
  model: string;
  /** Tylko ten węzeł, na przykład `board/ram`. */
  only?: string;
  /** Kroki, które są już zdjęte. */
  off?: readonly string[];
  level?: 0 | 1;
  /** Kąt kamery w stopniach: obrót wokół osi pionowej i wysokość. */
  yaw?: number;
  tilt?: number;
  /** Obrót modelu w stopniach (X, Y, Z), na przykład postawiony komputer. */
  turn?: readonly [number, number, number];
  width?: number;
  height?: number;
  /** Wysokość kadru w metrach. Bez niej kadr dopasowuje się do modelu. */
  zoom?: number;
  background?: string;
}

const SAMPLES = 3;
/** Na ikonie sowa jest taka, jaką Pix znajduje, a EMP nie ma jeszcze modułu skupiającego. */
const ICON_OFF: Readonly<Partial<Record<ItemId, readonly string[]>>> = {
  owlBody: ['ram', 'disk', 'wingL', 'wingR', 'hatch', 'hatchLatch'],
  emp: ['focus', 'focusScrews'],
};

export async function openSalvageViewer(canvas: HTMLCanvasElement): Promise<void> {
  const { engine } = startEngine(canvas, 1, console.error, () => undefined);
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0, 0, 0, 0);
  const image = scene.imageProcessingConfiguration;
  image.toneMappingEnabled = true;
  image.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  image.exposure = 1.25;
  image.contrast = 1.08;
  const camera = new FreeCamera('photo', Vector3.Zero(), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.05;
  camera.maxZ = 40;
  new HemisphericLight('sky', new Vector3(0, 1, 0), scene).intensity = 0.42;
  const key = new DirectionalLight('key', new Vector3(-0.55, -0.9, -0.5), scene);
  key.intensity = 2.5;
  key.diffuse = new Color3(1, 0.96, 0.9);
  const edge = new DirectionalLight('edge', new Vector3(0.7, -0.25, 0.6), scene);
  edge.intensity = 0.9;
  edge.diffuse = new Color3(0.55, 0.8, 1);
  scene.environmentTexture = await createEnvironment(scene, ({ x, y, z }) => {
    // Duże okno światła z lewej i chłodny brzeg z prawej dają metalom czytelne odblaski.
    const window = Math.max(0, x * 0.5 + y * 0.75 + z * 0.42) ** 6 * 5;
    const light = 0.22 + 0.4 * Math.max(0, y) + window;
    return [light, light * 0.98, light * 0.98 + 0.12 * Math.max(0, -x), 1];
  });

  const file: ModelFile = 'the-bin/quality-lab/S_Disc_A_LOD0.glb';
  const carrier = await parseModel(new Uint8Array(await downloadEarly(file)), scene, file);
  const shell = carrier.materials.find(({ name }) => name === 'Shell');
  if (!(shell instanceof PBRMaterial)) {
    throw new Error('Brakuje materiału Shell.');
  }
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  scene.addMaterial(shell);
  for (const texture of carrier.textures) {
    scene.addTexture(texture);
  }
  const sources = new Map<string, Promise<AssetContainer>>();
  const load = (name: string, level: 0 | 1): Promise<AssetContainer> => {
    const path = `salvage/${name}_LOD${String(level)}.glb`;
    const loading =
      sources.get(path) ??
      downloadEarly(path as ModelFile).then((bytes) => parseModel(new Uint8Array(bytes), scene));
    sources.set(path, loading);
    return loading;
  };

  const heroes = new Map<string, Promise<PBRMaterial>>();
  const paintOf = (model: string): Promise<PBRMaterial> => {
    const hero = heroOf(model);
    if (hero === undefined) {
      return Promise.resolve(shell);
    }
    const loading =
      heroes.get(hero) ??
      (async () => {
        const look = new HeroLook(scene, hero, false);
        await look.ready;
        return look.createMaterial(hero, hero === 'emp' ? 1.1 : 0);
      })();
    heroes.set(hero, loading);
    return loading;
  };

  const photo = async (options: SalvagePhoto): Promise<HTMLCanvasElement> => {
    const { model, only, off = [], level = 0, yaw = 38, tilt = 32, turn = [0, 0, 0] } = options;
    const { width = 512, height = 512, background } = options;
    const [source, material] = await Promise.all([load(model, level), paintOf(model)]);
    const meshes: AbstractMesh[] = [];
    const isOff = (step: string): boolean => off.includes(step);
    const graph = GRAPHS[model as GraphOwner] as (typeof GRAPHS)[GraphOwner] | undefined;
    /** Przewody i śruby pod założoną osłoną nie wystają przez nią na zdjęciu. */
    const isCovered = (step: string): boolean =>
      graph
        ?.find(({ id }) => id === step.split('/')[0])
        ?.behind.some((id) => !isOff(id) && graph.find((other) => other.id === id)?.kind === 'cover') ===
      true;
    const merged = mergeSalvage(
      'photo',
      source,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      material,
      scene,
      (step, { of, fits }) =>
        (fits === undefined || fits.startsWith('molLegOld')) &&
        !isOff(step) && (of === undefined || !isOff(of)) && (only !== undefined || !isCovered(step)),
      only,
    );
    if (merged === undefined) {
      throw new Error(`Model ${model} nie ma ${only ?? 'siatek'}.`);
    }
    const [rx, ry, rz] = turn.map((angle) => (angle * Math.PI) / 180) as [number, number, number];
    merged.rotationQuaternion = Quaternion.RotationYawPitchRoll(ry, rx, rz);
    merged.computeWorldMatrix(true);
    merged.refreshBoundingInfo();
    meshes.push(merged);
    const { minimumWorld, maximumWorld, vectorsWorld } = merged.getBoundingInfo().boundingBox;
    const center = Vector3.Center(minimumWorld, maximumWorld);
    const a = (yaw * Math.PI) / 180;
    const b = (tilt * Math.PI) / 180;
    camera.position = center.add(
      new Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).scale(10),
    );
    camera.setTarget(center);
    camera.computeWorldMatrix();
    const view = camera.getViewMatrix(true);
    const spread = vectorsWorld.map((corner) => Vector3.TransformCoordinates(corner, view));
    const wide = Math.max(...spread.map(({ x }) => Math.abs(x))) * 2;
    const tall = Math.max(...spread.map(({ y }) => Math.abs(y))) * 2;
    const zoom = options.zoom ?? Math.max(tall, (wide * height) / width) * 1.06;
    camera.orthoTop = zoom / 2;
    camera.orthoBottom = -zoom / 2;
    camera.orthoRight = (zoom / 2) * (width / height);
    camera.orthoLeft = -camera.orthoRight;

    const size = { width: width * SAMPLES, height: height * SAMPLES };
    const target = new RenderTargetTexture('photo', size, scene, false, true);
    target.samples = 4;
    target.clearColor = new Color4(0, 0, 0, 0);
    target.renderList = meshes;
    target.activeCamera = camera;
    scene.customRenderTargets.push(target);
    scene.activeCamera = camera;
    await scene.whenReadyAsync();
    scene.render();
    scene.render();
    const pixels = new Uint8Array((await target.readPixels())?.buffer ?? new ArrayBuffer(0));
    scene.customRenderTargets.length = 0;
    target.dispose();
    merged.dispose(false, false);

    const full = document.createElement('canvas');
    full.width = size.width;
    full.height = size.height;
    const data = new ImageData(size.width, size.height);
    for (let y = 0; y < size.height; y++) {
      const from = (size.height - 1 - y) * size.width * 4;
      data.data.set(pixels.subarray(from, from + size.width * 4), y * size.width * 4);
    }
    full.getContext('2d')?.putImageData(data, 0, 0);
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    const paint = result.getContext('2d');
    if (paint !== null) {
      if (background !== undefined) {
        paint.fillStyle = background;
        paint.fillRect(0, 0, width, height);
      }
      paint.imageSmoothingQuality = 'high';
      paint.drawImage(full, 0, 0, width, height);
    }
    return result;
  };
  const toText = async (picture: HTMLCanvasElement, type: string, quality: number): Promise<string> =>
    new Promise((resolve) => {
      resolve(picture.toDataURL(type, quality).replace(/^data:.*?,/, ''));
    });

  Object.assign(window, {
    kernelSalvage: {
      scene,
      load,
      SalvageModel,
      photo: async (options: SalvagePhoto, type = 'image/png', quality = 0.9) =>
        toText(await photo(options), type, quality),
      /** Ikona do plecaka i dziennika: jeden kadr, światło i margines dla wszystkich rzeczy. */
      ids: ITEM_IDS,
      icon: async (id: ItemId, size = 192) => {
        const { model, only, icon, yaw = 35, tilt = 32 } = LOOKS[id];
        const options: SalvagePhoto = { model, yaw, tilt, width: size, height: size };
        const off = ICON_OFF[id];
        if (off !== undefined) {
          options.off = off;
        }
        if (only !== undefined) {
          options.only = only;
        }
        if (icon !== undefined) {
          options.turn = icon;
        }
        return toText(await photo(options), 'image/webp', 0.92);
      },
      /** Kilka zdjęć na jednej planszy. */
      sheet: async (columns: number, photos: readonly SalvagePhoto[], type = 'image/jpeg') => {
        const [first] = photos;
        const { width = 512, height = 512 } = first ?? {};
        const board = document.createElement('canvas');
        board.width = width * columns;
        board.height = height * Math.ceil(photos.length / columns);
        const paint = board.getContext('2d');
        for (const [index, options] of photos.entries()) {
          const x = (index % columns) * width;
          const y = Math.floor(index / columns) * height;
          paint?.drawImage(await photo({ background: '#2a2f3c', width, height, ...options }), x, y);
        }
        return toText(board, type, 0.9);
      },
    },
  });
}
