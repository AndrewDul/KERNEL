import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js';
import { Scene } from '@babylonjs/core/scene.js';
import { createEnvironment, type LinearColor } from '../../game/environment.js';
import { downloadEarly, parseModel, parsePix } from '../../game/files.js';
import type { Quality } from '../../game/quality.js';
import { Backdrop } from './backdrop.js';
import { EmitterModel, Hologram } from './hologram.js';
import { PixFigure, type PixSpot } from './pixFigure.js';

/** Widok na scenie interfejsu. `plain` to okna i ekrany bez Pixa. */
export type StageView = 'menu' | 'inventory' | 'quests' | 'plain';

/** Po tylu milisekundach bez ruchu wskaźnika Pix patrzy znów przed siebie. */
const GAZE_TIME = 3500;

const SPOTS: Readonly<Record<'menu' | 'inventory', Record<'wide' | 'tall', PixSpot>>> = {
  menu: {
    wide: { x: 0.5, foot: 0.735, size: 0.61, turn: 0, room: 0 },
    tall: { x: 0.5, foot: 0.665, size: 0.61, turn: 0, room: 0 },
  },
  inventory: {
    wide: { x: 0.285, foot: 0.85, size: 0.72, turn: 0.43, room: 0.285 },
    tall: { x: 0.5, foot: 0.46, size: 0.35, turn: 0.43, room: 0.5 },
  },
};

/**
 * Scena interfejsu na silniku gry: Pix, projektory i tło. Rysuje się zamiast świata, gdy
 * otwarte jest menu albo panel, więc nigdy nie działają dwie sceny naraz.
 */
export class UiStage {
  readonly #pixFile: Quality['pix'];
  readonly #scene: Scene;
  readonly #canvas: HTMLCanvasElement;
  readonly #camera: FreeCamera;
  readonly #mirror: RenderTargetTexture;
  readonly #backdrop: Backdrop;
  readonly #pointer = { x: 0.5, y: 0.5, movedAt: -Infinity };
  #holograms: Hologram[] = [];
  #listeners: AbortController | undefined;
  #pix: PixFigure | undefined;
  #emitter: EmitterModel | undefined;
  #view: StageView = 'plain';
  #time = 0;
  #loading: Promise<void> | undefined;

  constructor(engine: AbstractEngine, canvas: HTMLCanvasElement, quality: Quality) {
    this.#canvas = canvas;
    const scene = new Scene(engine);
    this.#scene = scene;
    this.#pixFile = quality.pix;
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;
    scene.clearColor = new Color4(0, 0, 0, 1);
    this.#camera = new FreeCamera('UI camera', new Vector3(0, 0, 10), scene);
    this.#camera.setTarget(Vector3.Zero());
    this.#camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.#camera.minZ = 0.01;
    this.#camera.maxZ = 40;

    const sky = new HemisphericLight('UI sky', new Vector3(0, 1, 0.4), scene);
    sky.diffuse = new Color3(1, 0.88, 0.76);
    sky.groundColor = new Color3(0.3, 0.26, 0.34);
    sky.intensity = 0.22;
    const key = new DirectionalLight('UI key', new Vector3(0.5, -0.85, -0.9), scene);
    key.diffuse = new Color3(1, 0.87, 0.71);
    key.intensity = 1.35;
    const rim = new DirectionalLight('UI rim', new Vector3(-0.7, -0.35, 1), scene);
    rim.diffuse = new Color3(0.66, 0.48, 1);
    rim.intensity = 0.8;

    // Obraz samego Pixa, z którego tło robi odbicie w posadzce.
    this.#mirror = new RenderTargetTexture('UI mirror', { ratio: 0.5 }, scene, {
      generateMipMaps: true,
      type: Constants.TEXTURETYPE_HALF_FLOAT,
      samplingMode: Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
    });
    this.#mirror.clearColor = new Color4(0, 0, 0, 0);
    this.#mirror.activeCamera = this.#camera;
    this.#mirror.renderList = [];
    scene.customRenderTargets.push(this.#mirror);
    this.#backdrop = new Backdrop(scene, this.#mirror);

    const pipeline = new DefaultRenderingPipeline('UI film', true, scene, [this.#camera]);
    pipeline.samples = quality.name === 'low' ? 2 : 4;
    pipeline.bloomEnabled = true;
    pipeline.bloomThreshold = 0.7;
    pipeline.bloomWeight = 0.35;
    pipeline.bloomKernel = 64;
    pipeline.bloomScale = quality.bloomScale;
    pipeline.imageProcessingEnabled = true;
    // Kolory są dobrane do wzorca, więc mapowanie tonów by je zmieniło.
    pipeline.imageProcessing.toneMappingEnabled = false;
  }

  /** Wczytuje modele. Przed końcem widać już tło, wiązki i działające napisy. */
  load(): Promise<void> {
    this.#loading ??= this.#load();
    return this.#loading;
  }

  async #load(): Promise<void> {
    const scene = this.#scene;
    const files = [downloadEarly('ui/HoloEmitter.glb'), downloadEarly(this.#pixFile)] as const;
    const [emitter] = await Promise.all([
      files[0].then((bytes) => parseModel(new Uint8Array(bytes), scene)),
      createEnvironment(scene, studioColor).then((texture) => {
        scene.environmentTexture = texture;
        scene.environmentIntensity = 0.62;
      }),
    ]);
    const model = new EmitterModel(emitter);
    this.#emitter = model;
    for (const hologram of this.#holograms) {
      hologram.addModel(model);
    }
    const pix = new PixFigure(await parsePix(await files[1], scene), scene);
    this.#mirror.renderList = pix.meshes;
    this.#pix = pix;
  }

  /** Pokazuje widok i hologramy pod podanymi napisami. Te same napisy zachowują stan. */
  show(view: StageView, labels: readonly HTMLElement[]): void {
    if (this.#listeners === undefined) {
      this.#listen();
    }
    if (view !== this.#view) {
      this.#view = view;
      this.#pix?.reset();
    }
    const old = new Map(this.#holograms.map((hologram) => [hologram.element, hologram]));
    this.#holograms = labels.map((label, index) => {
      const known = old.get(label);
      if (known !== undefined) {
        old.delete(label);
        return known;
      }
      const hologram = new Hologram(label, index, this.#scene);
      if (this.#emitter !== undefined) {
        hologram.addModel(this.#emitter);
      }
      return hologram;
    });
    for (const hologram of old.values()) {
      hologram.dispose();
    }
  }

  /** Zwalnia hologramy i nasłuch wskaźnika. Modele zostają na następne otwarcie. */
  close(): void {
    this.#listeners?.abort();
    this.#listeners = undefined;
    for (const hologram of this.#holograms) {
      hologram.dispose();
    }
    this.#holograms = [];
    this.#pointer.movedAt = -Infinity;
    this.#pix?.reset();
    this.#scene.resetLastAnimationTimeFrame();
  }

  update(elapsed: number, isStill: boolean): void {
    const dt = Math.min(0.06, elapsed);
    if (!isStill) {
      this.#time += dt;
    }
    const frame = this.#canvas.getBoundingClientRect();
    const aspect = frame.width / Math.max(1, frame.height);
    this.#camera.orthoLeft = -aspect / 2;
    this.#camera.orthoRight = aspect / 2;
    this.#camera.orthoTop = 0.5;
    this.#camera.orthoBottom = -0.5;
    for (const hologram of this.#holograms) {
      hologram.update(frame, this.#time, dt, isStill);
    }
    const place = this.#updatePix(aspect, dt, isStill);
    this.#backdrop.update({
      aspect,
      time: this.#time,
      look: this.#view === 'menu' ? 'rain' : this.#view === 'inventory' ? 'grid' : 'plain',
      pix: place,
      spots: this.#holograms.flatMap(({ spot }) => (spot === undefined ? [] : [spot])),
    });
    this.#scene.render();
  }

  #updatePix(
    aspect: number,
    elapsed: number,
    isStill: boolean,
  ): { x: number; foot: number; size: number } | undefined {
    const view = this.#view;
    if (view !== 'menu' && view !== 'inventory') {
      this.#pix?.hide();
      return undefined;
    }
    const base = SPOTS[view][aspect < 1 ? 'tall' : 'wide'];
    const spot = view === 'menu' ? { ...base, size: Math.min(base.size, aspect * 0.87) } : base;
    const { x, y, movedAt } = this.#pointer;
    const gaze = { x, y, isRecent: performance.now() - movedAt < GAZE_TIME };
    const at = this.#pix?.update(spot, gaze, aspect, elapsed, isStill);
    return at === undefined ? undefined : { x: at, foot: spot.foot, size: spot.size };
  }

  #listen(): void {
    this.#listeners = new AbortController();
    const { signal } = this.#listeners;
    const aim = (event: PointerEvent): void => {
      this.#pointer.x = event.clientX / window.innerWidth;
      this.#pointer.y = event.clientY / window.innerHeight;
      this.#pointer.movedAt = performance.now();
    };
    window.addEventListener('pointermove', aim, { signal });
    window.addEventListener('pointerdown', aim, { signal });
    // Kursor wyjechał poza okno, więc Pix nie ma na co patrzeć.
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        this.#pointer.movedAt = -Infinity;
      },
      { signal },
    );
  }
}

/** Studio fotograficzne: duże ciepłe światło z góry z przodu i fioletowe z tyłu. */
function studioColor(direction: Vector3): LinearColor {
  const pixel: LinearColor = [0.085, 0.08, 0.085, 1];
  const add = (toLight: Vector3, color: readonly number[], sharpness: number): void => {
    const strength = Math.exp((Vector3.Dot(direction, toLight) - 1) * sharpness);
    pixel[0] += (color[0] ?? 0) * strength;
    pixel[1] += (color[1] ?? 0) * strength;
    pixel[2] += (color[2] ?? 0) * strength;
  };
  add(KEY_LIGHT, [2.2, 1.9, 1.5], 9);
  add(FILL_LIGHT, [0.7, 0.62, 0.52], 5);
  add(BACK_LEFT, [0.55, 0.32, 0.95], 8);
  add(BACK_RIGHT, [0.5, 0.3, 0.85], 8);
  return pixel;
}

const KEY_LIGHT = new Vector3(-0.45, 0.75, 0.6).normalize();
const FILL_LIGHT = new Vector3(0.8, 0.2, 0.6).normalize();
const BACK_LEFT = new Vector3(-0.9, 0.2, -0.5).normalize();
const BACK_RIGHT = new Vector3(0.9, 0.3, -0.5).normalize();
