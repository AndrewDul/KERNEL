import { frameQueue } from '../game/village/villageLoader.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import '@babylonjs/core/Shaders/depth.vertex.js';
import '@babylonjs/core/Shaders/depth.fragment.js';
import '@babylonjs/core/Rendering/depthRendererSceneComponent.js';
import { DepthRenderer } from '@babylonjs/core/Rendering/depthRenderer.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CameraRig } from '../game/cameraRig.js';
import type { Boat } from '../game/village/boat.js';
import type { Buildings } from '../game/village/buildings.js';
import { WATER_LEVEL, type Climate } from '../game/village/climate.js';
import type { Flora } from '../game/village/flora.js';
import type { Gates } from '../game/village/gates.js';
import type { Instances } from '../game/village/instances.js';
import type { Lamps } from '../game/village/lamps.js';
import type { SectorManager } from '../game/village/sectors.js';
import type { VillageGrid } from '../game/village/villageGrid.js';
import type { PostProcessing } from '../game/postprocess.js';
import { DAY_LOOK, lookOf, type DayLight } from '../game/village/dayLight.js';
import { ELEVATION_SIN } from '../game/view.js';
import { MAP_HEIGHTS, MAP_SHEETS, RISE } from '../ui/map/projection.js';
import { clipScene, createSides, cutOut, save } from './mapBaker.js';

/**
 * Narzędzie deweloperskie: zapisuje mapę rozdziału 2 z prawdziwych modeli gry. Otwórz wieś
 * z wysoką jakością i wpisz w konsoli `await kernelBakeMap()`. Pobrane pliki przenieś do
 * public/assets/map/pierwszy-oddech.
 */
export interface BakeVillage {
  scene: Scene;
  rig: CameraRig;
  climate: Climate;
  sectors: SectorManager;
  light: DayLight;
  buildings: Buildings;
  instances: Instances;
  flora: Flora;
  gates: Gates;
  boat: Boat;
  grid: VillageGrid;
  lamps: Lamps;
  postProcessing: PostProcessing;
}

const SHEET = MAP_SHEETS['pierwszy-oddech'];
/** Postacie, których nie ma na mapie. */
const ACTORS = new Set(['Pix', 'Mol', 'Echo', 'Merchant', 'Innkeeper']);

/** Piksele obrazu na metr. */
const DENSITY = 10;
const CAMERA_DISTANCE = 220;
const SUN = { half: 185, distance: 200 } as const;
const NOWHERE = 900;
const MAP_HOUR = 15;

export async function bakeVillageMap(parts: BakeVillage): Promise<Record<string, Blob>> {
  const { scene, grid, climate } = parts;
  const engine = scene.getEngine();
  const canvas = engine.getRenderingCanvas();
  if (canvas === null) {
    throw new Error('Silnik nie ma płótna.');
  }
  // Pętla gry przestawiałaby kamerę między klatkami. Po zapisie trzeba odświeżyć stronę.
  engine.stopRenderLoop();
  frameQueue.rush();
  // Mapa pokazuje wieś zawsze w tym samym świetle letniego popołudnia.
  climate.setHour(MAP_HOUR);
  parts.lamps.update(climate.sky);
  parts.postProcessing.setLook({
    ...lookOf(climate.sky, DAY_LOOK),
    clearColor: new Color4(0, 0, 0, 1),
    vignette: 0,
  });
  const sides = createSides(scene, SHEET, climate, (x, z) =>
    Math.max(WATER_LEVEL, grid.floorHeight(x, z) ?? WATER_LEVEL),
  );
  const shoot = async (
    density: number,
    isShown: (mesh: AbstractMesh) => boolean,
    frames: number,
  ): Promise<HTMLCanvasElement> => {
    const copy = document.createElement('canvas');
    copy.width = Math.round(SHEET.width * density);
    copy.height = Math.round(SHEET.height * density);
    for (let frame = 0; frame < frames; frame++) {
      engine.setSize(copy.width, copy.height, true);
      await aim(parts);
      for (const mesh of scene.meshes) {
        mesh.layerMask = isShown(mesh) ? 0x0fffffff : 0;
      }
      scene.render();
      copy.getContext('2d')?.drawImage(canvas, 0, 0);
      await scene.whenReadyAsync();
    }
    return copy;
  };
  const isActor = (mesh: AbstractMesh): boolean => {
    for (let node = mesh.parent; node !== null; node = node.parent) {
      if (ACTORS.has(node.name)) {
        return true;
      }
    }
    // Zwierzęta, sowa, łódka i kręgi na wodzie ruszają się, więc nie zostają na obrazie.
    return /^(efekt|Target|zwierzę|Owl|krąg|lustro|światło|lodka|lodz_|cuma)/.test(mesh.name);
  };
  clipScene(scene, SHEET);
  const color = await shoot(DENSITY, (mesh) => !isActor(mesh), 8);
  const ground = new Set<AbstractMesh>([
    ...parts.sectors.terrains,
    ...parts.sectors.waters,
  ]);
  const floor = await shoot(DENSITY / 2, (mesh) => ground.has(mesh), 4);
  const heights = await bakeHeights(
    parts,
    (mesh) => !isActor(mesh) && mesh.material?.name !== 'rośliny',
  );
  for (const side of sides) {
    side.setEnabled(false);
  }
  return {
    'map.webp': await save(dropLoose(cutOut(color, 0)), 'image/webp', 0.86),
    'map-floor.webp': await save(cutOut(floor, 0), 'image/webp', 0.8),
    'map-heights.png': await save(heights, 'image/png'),
  };
}

/** Usuwa kawałki koron, które po odcięciu brzegu wiszą w powietrzu bez połączenia z makietą. */
function dropLoose(image: HTMLCanvasElement): HTMLCanvasElement {
  const context = image.getContext('2d');
  if (context === null) {
    return image;
  }
  const { width, height } = image;
  const picture = context.getImageData(0, 0, width, height);
  const isJoined = new Uint8Array(width * height);
  const queue = [Math.floor(height / 2) * width + Math.floor(width / 2)];
  for (let index = queue.pop(); index !== undefined; index = queue.pop()) {
    if (isJoined[index] === 1 || (picture.data[index * 4 + 3] ?? 0) === 0) {
      continue;
    }
    isJoined[index] = 1;
    const column = index % width;
    if (column > 0) {
      queue.push(index - 1);
    }
    if (column < width - 1) {
      queue.push(index + 1);
    }
    if (index >= width) {
      queue.push(index - width);
    }
    if (index < width * (height - 1)) {
      queue.push(index + width);
    }
  }
  isJoined.forEach((joined, index) => {
    // Czysta czerń to tło widoczne w prześwitach między drzewami.
    const at = index * 4;
    const isEmpty =
      picture.data[at] === 0 && picture.data[at + 1] === 0 && picture.data[at + 2] === 0;
    if (joined === 0 || isEmpty) {
      picture.data[index * 4 + 3] = 0;
    }
  });
  context.putImageData(picture, 0, 0);
  return image;
}

/**
 * Wysokość powierzchni w każdym pikselu, policzona z głębi. Wycięte liście, wiatr i kopie
 * modeli rysuje wbudowany generator głębi.
 */
async function bakeHeights(
  parts: BakeVillage,
  isShown: (mesh: AbstractMesh) => boolean,
): Promise<HTMLCanvasElement> {
  const { scene, rig } = parts;
  const engine = scene.getEngine();
  const image = document.createElement('canvas');
  image.width = Math.round((SHEET.width * DENSITY) / 2);
  image.height = Math.round((SHEET.height * DENSITY) / 2);
  engine.setSize(image.width, image.height, true);
  await aim(parts);
  for (const mesh of scene.meshes) {
    mesh.layerMask = 0x0fffffff;
  }
  const depth = new DepthRenderer(
    scene,
    Constants.TEXTURETYPE_FLOAT,
    rig.camera,
    false,
    Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    true,
  );
  const map = depth.getDepthMap();
  map.renderList = scene.meshes.filter(isShown);
  scene.customRenderTargets.push(map);
  for (let frame = 0; frame < 6; frame++) {
    engine.setSize(image.width, image.height, true);
    scene.render();
    // Shadery głębi kompilują się w tle.
    await pause(300);
  }
  const data = await map.readPixels();
  scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(map), 1);
  const context = image.getContext('2d');
  if (!(data instanceof Float32Array) || context === null) {
    throw new Error('Nie udało się odczytać głębi.');
  }
  const stride = data.length / (image.width * image.height);
  const picture = context.createImageData(image.width, image.height);
  for (let row = 0; row < image.height; row++) {
    for (let column = 0; column < image.width; column++) {
      const index = row * image.width + column;
      const far = Math.abs(
        data[((image.height - 1 - row) * image.width + column) * stride] ?? 0,
      );
      let code = 0;
      if (far > 1 && far < CAMERA_DISTANCE * 2) {
        const up = (0.5 - (row + 0.5) / image.height) * SHEET.height;
        const y = SHEET.focusY + up * RISE - (far - CAMERA_DISTANCE) * ELEVATION_SIN;
        const share = Math.max(
          0,
          Math.min(1, (y - MAP_HEIGHTS.lowest) / MAP_HEIGHTS.span),
        );
        code = Math.round(1 + share * 254);
      }
      picture.data.set([code, code, code, 255], index * 4);
    }
  }
  context.putImageData(picture, 0, 0);
  return image;
}

/** Ustawia kamerę i słońce na cały świat i czeka, aż wczyta się wszystko, co widać. */
async function aim(parts: BakeVillage): Promise<void> {
  const {
    rig,
    climate,
    sectors,
    light,
    buildings,
    instances,
    flora,
    gates,
    boat,
    scene,
  } = parts;
  const { camera, view } = rig;
  const center = new Vector3(SHEET.middle, SHEET.focusY, SHEET.middle);
  const { width, height } = SHEET;
  camera.position.copyFrom(
    center.add(new Vector3(1, 1, 1).normalize().scale(CAMERA_DISTANCE)),
  );
  camera.maxZ = CAMERA_DISTANCE * 2.2;
  camera.orthoLeft = -width / 2;
  camera.orthoRight = width / 2;
  camera.orthoTop = height / 2;
  camera.orthoBottom = -height / 2;
  Object.assign(view, {
    ...{ x: SHEET.middle, y: SHEET.focusY, z: SHEET.middle },
    halfWidth: width / 2,
    halfHeight: height / 2,
  });
  climate.focus.copyFrom(center);
  climate.hero.set(NOWHERE, 0, NOWHERE);
  climate.friend.set(NOWHERE, 0, NOWHERE);
  climate.viewWidth = width;
  climate.setPixelSize(MAP_PIXEL);
  await sectors.update(view);
  buildings.update(1, climate.hero, view, climate.shade);
  instances.update(1, view, climate.pixelSize, climate.shade);
  gates.update(0, view);
  boat.update(climate, view);
  flora.update(view, climate);
  light.update(view, climate.sky);
  await pause(400);
  instances.update(1, view, climate.pixelSize, climate.shade);
  const sun = scene.getLightByName('słońce');
  if (sun instanceof DirectionalLight) {
    sun.orthoLeft = sun.orthoBottom = -SUN.half;
    sun.orthoRight = sun.orthoTop = SUN.half;
    sun.shadowMaxZ = SUN.distance * 2;
    sun.position = center.subtract(sun.direction.scale(SUN.distance));
    sun.getShadowGenerator()?.getShadowMap()?.resetRefreshCounter();
  }
}

/** Mapa pokazuje spokojne, dalekie warianty. */
const MAP_PIXEL = 0.03;

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
