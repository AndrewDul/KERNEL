import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from '../game/atmosphere.js';
import type { CameraRig } from '../game/cameraRig.js';
import type { Devices } from '../game/devices/devices.js';
import type { Lighting } from '../game/lighting.js';
import type { Population } from '../game/population.js';
import type { RestoreContainer } from '../game/props/restoreContainer.js';
import type { Reflections } from '../game/reflections.js';
import type { ScrapField } from '../game/scrap/scrapField.js';
import type { BinWorld } from '../game/world.js';
import { MAP_HEIGHTS, MAP_SHEETS, type MapSheet } from '../ui/map/projection.js';

/**
 * Narzędzie deweloperskie: zapisuje obrazy do public/assets/map z prawdziwych modeli gry.
 * Po zmianie układu The Bin uruchom `npm run dev`, otwórz stronę w Chrome z wysoką jakością,
 * poczekaj w menu na wczytanie świata i wpisz w konsoli `await kernelBakeMap()`. Potem
 * przenieś pobrane pliki do public/assets/map i odśwież stronę. Gra dla graczy nie zawiera
 * tego kodu.
 */
export interface BakeWorld {
  scene: Scene;
  rig: CameraRig;
  atmosphere: Atmosphere;
  world: BinWorld;
  scrap: ScrapField;
  devices: Devices;
  container: RestoreContainer;
  population: Population;
  lighting: Lighting;
  reflections: Reflections;
}

const SHEET = MAP_SHEETS['the-bin'];
/** Piksele obrazu na metr. */
const DENSITY = 17;
const SPRITE = { size: 9, density: 26 } as const;
const CAMERA_DISTANCE = 170;
/** Połowa boku cienia obejmującego całą mapę i odległość księżyca. */
const MOON = { half: 95, distance: 130 } as const;
/** Daleko od mapy, więc żadna jaskinia się nie otwiera i ściany się nie rozstępują. */
const NOWHERE = 500;

export async function bakeMap(parts: BakeWorld): Promise<Record<string, Blob>> {
  const { scene, atmosphere, population } = parts;
  const engine = scene.getEngine();
  const canvas = engine.getRenderingCanvas();
  if (canvas === null) {
    throw new Error('Silnik nie ma płótna.');
  }
  clipScene(scene, SHEET);
  scene.clearColor = new Color4(0, 0, 0, 1);
  for (const pipeline of scene.postProcessRenderPipelineManager.supportedPipelines) {
    if (pipeline instanceof DefaultRenderingPipeline) {
      pipeline.imageProcessing.vignetteEnabled = false;
      pipeline.imageProcessing.exposure = 2;
    }
  }
  const sides = createSides(scene, SHEET, atmosphere, (x, z) =>
    parts.world.surface.height(x, z),
  );
  const model = new Set<AbstractMesh>([
    ...parts.world.meshes,
    ...parts.scrap.meshes,
    ...parts.devices.meshes,
    ...parts.container.meshes,
    ...population.guardian.meshes,
    ...sides,
  ]);
  const hidden = [...scene.meshes].filter((mesh) => !model.has(mesh));
  const center = new Vector3(0, SHEET.focusY, 0);
  const whole = { center, width: SHEET.width, height: SHEET.height };

  // Każdy obraz kopiuje się od razu po narysowaniu, bo płótno nie zachowuje zawartości.
  const shoot = async (
    shot: { center: Vector3; width: number; height: number },
    density: number,
    isShown: (mesh: AbstractMesh) => boolean,
    frames = 6,
  ): Promise<HTMLCanvasElement> => {
    const width = Math.round(shot.width * density);
    const height = Math.round(shot.height * density);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    for (let frame = 0; frame < frames; frame++) {
      engine.setSize(width, height, true);
      aim(parts, shot, height);
      for (const mesh of scene.meshes) {
        mesh.visibility = isShown(mesh) ? 1 : 0;
      }
      scene.render();
      copy.getContext('2d')?.drawImage(canvas, 0, 0);
      await scene.whenReadyAsync();
    }
    return copy;
  };

  const color = await shoot(whole, DENSITY, (mesh) => !hidden.includes(mesh));
  const floor = await shoot(
    whole,
    DENSITY / 2,
    ({ material }) => material?.name === 'Deck',
  );
  const heights = await bakeHeights(scene, SHEET, model, population.guardian.meshes, () =>
    shoot(whole, DENSITY / 2, (mesh) => !hidden.includes(mesh), 3),
  );

  const [unit] = population.medusas.units;
  if (unit === undefined) {
    throw new Error('Na mapie nie ma MEDUS.');
  }
  for (const side of sides) {
    side.setEnabled(false);
  }
  scene.clipPlane = scene.clipPlane2 = scene.clipPlane3 = scene.clipPlane4 = null;
  const own = new Set<AbstractMesh>(unit.node.getChildMeshes());
  const place = { center: unit.node.position, width: SPRITE.size, height: SPRITE.size };
  atmosphere.hero.set(NOWHERE, 0, NOWHERE);
  const medusa = await shoot(place, SPRITE.density, (mesh) => own.has(mesh));

  return {
    'map.webp': await save(cutOut(color, DENSITY * 5), 'image/webp', 0.86),
    'map-floor.webp': await save(cutOut(floor, 0), 'image/webp', 0.8),
    'map-heights.png': await save(heights, 'image/png'),
    'medusa.webp': await save(cutOut(medusa, 0), 'image/webp', 0.9),
  };
}

/** Odcina wszystko poza makietą. */
export function clipScene(scene: Scene, { near, far }: MapSheet): void {
  scene.clipPlane = new Plane(1, 0, 0, -near - 0.1);
  scene.clipPlane2 = new Plane(0, 0, 1, -near - 0.1);
  scene.clipPlane3 = new Plane(-1, 0, 0, far);
  scene.clipPlane4 = new Plane(0, 0, -1, far);
}

function aim(
  { rig, atmosphere, world, scrap, devices, container, population, lighting, reflections, scene }: BakeWorld,
  { center, width, height }: { center: Vector3; width: number; height: number },
  pixelsHigh: number,
): void {
  const { view } = rig;
  const camera: Camera = rig.camera;
  camera.position.copyFrom(center.add(new Vector3(1, 1, 1).normalize().scale(CAMERA_DISTANCE)));
  camera.maxZ = CAMERA_DISTANCE * 2.5;
  camera.orthoLeft = -width / 2;
  camera.orthoRight = width / 2;
  camera.orthoTop = height / 2;
  camera.orthoBottom = -height / 2;
  Object.assign(view, { x: center.x, y: center.y, z: center.z });
  Object.assign(view, { halfWidth: width / 2, halfHeight: height / 2 });
  atmosphere.focus.copyFrom(center);
  atmosphere.hero.set(NOWHERE, 0, NOWHERE);
  atmosphere.heroRadius = 0.01;
  atmosphere.viewWidth = width;
  atmosphere.rain = 0;
  const away = { x: NOWHERE, z: NOWHERE };
  world.update(NOWHERE, NOWHERE, 1, view);
  scrap.update(0, view, pixelsHigh, away);
  devices.update(0, view, pixelsHigh, away);
  container.cull(view);
  population.medusas.update(0, 0, undefined, view, pixelsHigh);
  lighting.update(view, center, 1);
  const moon = scene.getLightByName('moon');
  if (moon instanceof DirectionalLight) {
    moon.orthoLeft = moon.orthoBottom = -MOON.half;
    moon.orthoRight = moon.orthoTop = MOON.half;
    moon.shadowMaxZ = MOON.distance * 2;
    moon.position = center.subtract(moon.direction.scale(MOON.distance));
    moon.getShadowGenerator()?.getShadowMap()?.resetRefreshCounter();
  }
  reflections.update(view, atmosphere);
}

/** Boki makiety od krawędzi stert do podstawy, z siatką i świecącą dolną krawędzią. */
export function createSides(
  scene: Scene,
  sheet: MapSheet,
  { focus }: { focus: Vector3 },
  surface: (x: number, z: number) => number,
): Mesh[] {
  const { near, far, bottom } = sheet;
  const STEPS = 1240;
  const material = new ShaderMaterial(
    'map sides',
    scene,
    { vertexSource: VERTEX, fragmentSource: sidesFor(sheet) },
    {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'focus'],
    },
  );
  material.backFaceCulling = false;
  material.onBindObservable.add(() => {
    material.setVector3('focus', focus);
  });
  return ([true, false] as const).map((isEast) => {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= STEPS; i++) {
      const along = far + ((near - far) * i) / STEPS;
      const at = (value: number, inward: number): [number, number] =>
        isEast ? [near - inward, value] : [value, near - inward];
      let top = 0.1;
      for (let k = -2; k <= 2; k++) {
        top = Math.max(top, surface(...at(along + k * 0.1, 0.3)));
      }
      const [x, z] = at(along, -0.02);
      positions.push(x, bottom, z, x, top, z);
      if (i < STEPS) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const mesh = new Mesh('map side', scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  });
}

/** Ten sam kadr, w którym odcień szarości to wysokość powierzchni nad posadzką. */
export async function bakeHeights(
  scene: Scene,
  sheet: MapSheet,
  model: ReadonlySet<AbstractMesh>,
  /** Modele ze szkieletem, których ten prosty shader nie odczytuje. */
  skinned: readonly AbstractMesh[],
  shoot: () => Promise<HTMLCanvasElement>,
): Promise<HTMLCanvasElement> {
  const material = new ShaderMaterial(
    'map heights',
    scene,
    { vertexSource: VERTEX, fragmentSource: heightsFor(sheet) },
    { attributes: ['position'], uniforms: ['world', 'viewProjection'] },
  );
  material.backFaceCulling = false;
  const looks = [...model].map((mesh) => [mesh, mesh.material] as const);
  for (const [mesh] of looks) {
    if (skinned.includes(mesh)) {
      mesh.layerMask = 0;
    }
    mesh.material = material;
  }
  scene.postProcessesEnabled = false;
  const image = await shoot();
  scene.postProcessesEnabled = true;
  for (const [mesh, look] of looks) {
    mesh.material = look;
  }
  return image;
}

/** Usuwa czarne tło. `reach` to zasięg w pikselach poświaty neonów, która staje się przejrzysta. */
export function cutOut(image: HTMLCanvasElement, reach: number): HTMLCanvasElement {
  const { width, height } = image;
  const context = image.getContext('2d');
  if (context === null) {
    throw new Error('Przeglądarka nie udostępnia płótna 2D.');
  }
  const picture = context.getImageData(0, 0, width, height);
  const pixels = picture.data;
  const light = (index: number): number =>
    Math.max(pixels[index * 4] ?? 0, pixels[index * 4 + 1] ?? 0, pixels[index * 4 + 2] ?? 0);
  // 0: model, 1: tło, 2: poświata.
  const kind = new Uint8Array(width * height);
  let front: number[] = [];
  const visit = (index: number, limit: number, value: number, next: number[]): void => {
    if (kind[index] === 0 && light(index) < limit) {
      kind[index] = value;
      next.push(index);
    }
  };
  const around = (index: number, call: (next: number) => void): void => {
    const x = index % width;
    if (x > 0) call(index - 1);
    if (x < width - 1) call(index + 1);
    if (index >= width) call(index - width);
    if (index < width * (height - 1)) call(index + width);
  };
  for (let x = 0; x < width; x++) {
    visit(x, 8, 1, front);
    visit((height - 1) * width + x, 8, 1, front);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width, 8, 1, front);
    visit(y * width + width - 1, 8, 1, front);
  }
  const background: number[] = [];
  while (front.length > 0) {
    const next: number[] = [];
    for (const index of front) {
      background.push(index);
      around(index, (other) => {
        visit(other, 8, 1, next);
      });
    }
    front = next;
  }
  front = background;
  for (let step = 0; step < reach && front.length > 0; step++) {
    const next: number[] = [];
    for (const index of front) {
      // Poświata jaśnieje łagodnie, a krawędź modelu to nagły skok.
      const limit = Math.min(70, light(index) + 9);
      around(index, (other) => {
        visit(other, limit, 2, next);
      });
    }
    front = next;
  }
  for (let index = 0; index < kind.length; index++) {
    if (kind[index] === 1) {
      pixels[index * 4 + 3] = 0;
    } else if (kind[index] === 2) {
      const alpha = Math.max(1, light(index));
      for (let channel = 0; channel < 3; channel++) {
        pixels[index * 4 + channel] = ((pixels[index * 4 + channel] ?? 0) * 255) / alpha;
      }
      pixels[index * 4 + 3] = alpha;
    }
  }
  context.putImageData(picture, 0, 0);
  return image;
}

export function save(
  image: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    image.toBlob(
      (blob) => {
        if (blob === null) {
          reject(new Error('Nie udało się zapisać obrazu.'));
        } else {
          resolve(blob);
        }
      },
      type,
      quality,
    );
  });
}

/** Pobiera gotowe pliki na dysk. */
export function download(files: Record<string, Blob>): void {
  for (const [name, blob] of Object.entries(files)) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
  }
}

const VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vPlace;
void main(){
  vec4 place = world * vec4(position, 1.0);
  vPlace = place.xyz;
  gl_Position = viewProjection * place;
}`;

const heightsFor = ({ near, far }: MapSheet): string => `
precision highp float;
varying vec3 vPlace;
void main(){
  if (max(vPlace.x, vPlace.z) > ${(near + 0.1).toFixed(2)}
    || min(vPlace.x, vPlace.z) < ${far.toFixed(2)}) { discard; }
  float share = clamp((vPlace.y - ${MAP_HEIGHTS.lowest.toFixed(1)}) / ${MAP_HEIGHTS.span.toFixed(1)}, 0.0, 1.0);
  gl_FragColor = vec4(vec3((1.0 + share * 254.0) / 255.0), 1.0);
}`;

const sidesFor = ({ bottom }: MapSheet): string => `
precision highp float;
varying vec3 vPlace;
uniform vec3 focus;
void main(){
  float up = vPlace.y - ${bottom.toFixed(1)};
  bool isEast = vPlace.x > vPlace.z;
  float along = isEast ? vPlace.z : vPlace.x;
  float columns = smoothstep(0.93, 1.0, abs(fract(along / 4.0) * 2.0 - 1.0));
  float rows = smoothstep(0.90, 1.0, abs(fract(up / 2.5) * 2.0 - 1.0));
  vec3 color = mix(vec3(0.006, 0.006, 0.016), vec3(0.012, 0.009, 0.028), clamp(up / 10.0, 0.0, 1.0));
  color += vec3(0.045, 0.025, 0.10) * (columns * 0.35 + rows * 0.5);
  color += vec3(0.56, 1.2, 2.56) * exp(-up * 5.0);
  // Kanał alfa przenosi głębię do okluzji, tak jak w materiałach mapy.
  gl_FragColor = vec4(color * (isEast ? 0.8 : 1.1), dot(vPlace - focus, vec3(-0.57735)));
}`;
