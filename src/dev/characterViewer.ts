import '@babylonjs/core/Engines/Extensions/engine.query.js';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.query.js';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery.js';
import '@babylonjs/core/Shaders/ShadersInclude/pbrDebug.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { SkeletonViewer } from '@babylonjs/core/Debug/skeletonViewer.js';
import { EngineInstrumentation } from '@babylonjs/core/Instrumentation/engineInstrumentation.js';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';
import { startEngine } from '../engine.js';
import { Atmosphere } from '../game/atmosphere.js';
import { CameraRig, ZOOM } from '../game/cameraRig.js';
import { Character } from '../game/character.js';
import { computeSky, createSky, type SkyState } from '../game/daytime/skyState.js';
import { downloadModels, parsePix } from '../game/files.js';
import { GAME_SCALE } from '../game/gameScale.js';
import { prepareMaterial } from '../game/models.js';
import { BIT_FILE, createBit } from '../game/npc/characters/bitProp.js';
import type { CharacterId } from '../game/npc/characters/cast.js';
import { EMOTIONS, type Emotion } from '../game/npc/characters/expressions.js';
import { shineLantern } from '../game/npc/characters/lantern.js';
import {
  characterFiles,
  loadCharacter,
  StoryCharacter,
} from '../game/npc/characters/storyCharacter.js';
import { createPostProcessing } from '../game/postprocess.js';
import { QUALITY, type QualityName } from '../game/quality.js';
import { DAY_LOOK, DayLight, lookOf } from '../game/village/dayLight.js';
import { VILLAGE_QUALITY } from '../game/village/villageQuality.js';

const ALL: readonly CharacterId[] = ['echo', 'merchant', 'innkeeper'];
const NAMES = { echo: 'Echo', merchant: 'Handlarka', innkeeper: 'Karczmarz' } as const;
/** Podglądy map materiału z trybu diagnostycznego silnika. */
const VIEWS = {
  'Obraz gry': 0,
  'Base Color': 20,
  'Normal (mapa)': 32,
  'Normal (wynik)': 5,
  Roughness: 63,
  Metallic: 62,
  AO: 21,
  Emissive: 23,
} as const;
type ViewName = keyof typeof VIEWS | 'Siatka';

export interface ViewerState {
  who: CharacterId | 'all';
  withPix: boolean;
  /** Pix chodzi wokół, a postać za nim patrzy. */
  isPixWalking: boolean;
  clip: string;
  isPaused: boolean;
  speed: number;
  emotion: Emotion | '';
  light: 'studio' | 'pora dnia';
  hour: number;
  /** −1 to automatyczny wybór. */
  lod: number;
  hasSkeleton: boolean;
  view: ViewName;
  camera: 'gra' | 'orbita';
  /** Wysokość kadru w metrach. */
  zoom: number;
  /** Kąty kamery orbitalnej w stopniach i wysokość punktu, na który patrzy. */
  yaw: number;
  tilt: number;
  aim: number;
  /** Obrót postaci w stopniach. */
  turn: number;
  gaze: boolean;
}

export interface ViewerFacts {
  fps: number;
  'czas klatki (ms)': number;
  'czas GPU (ms)': number;
  trójkąty: number;
  'polecenia rysowania': number;
  kości: number;
  materiały: number;
  lod: string;
  'wysokość na ekranie (px)': number;
  klip: string;
  mina: string;
}

/**
 * Podgląd postaci fabularnych, tylko w trybie deweloperskim: `npm run dev`, a potem adres
 * /KERNEL/?postacie. Używa tych samych materiałów, świateł, obróbki obrazu i kamery co wieś.
 */
export async function openCharacterViewer(canvas: HTMLCanvasElement): Promise<void> {
  const search = new URLSearchParams(window.location.search);
  const name = (search.get('grafika') ?? 'high') as QualityName;
  const quality = QUALITY[name];
  const running = startEngine(canvas, quality.pixelRatio, (error) => {
    console.error(error);
  });
  const { engine } = running;
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;

  const state: ViewerState = {
    who: (search.get('postacie') ?? '') as CharacterId,
    withPix: true,
    isPixWalking: false,
    clip: 'Idle',
    isPaused: false,
    speed: 1,
    emotion: '',
    light: 'studio',
    hour: 12,
    lod: -1,
    hasSkeleton: false,
    view: 'Obraz gry',
    camera: 'orbita',
    zoom: 4,
    yaw: 25,
    tilt: 8,
    aim: 1.2,
    turn: 0,
    gaze: true,
  };
  if (!ALL.includes(state.who as CharacterId)) {
    state.who = 'all';
  }

  const plain = RawTexture.CreateRGBATexture(
    new Uint8Array([0, 0, 0, 255]),
    1,
    1,
    scene,
    false,
    false,
    Constants.TEXTURE_NEAREST_SAMPLINGMODE,
  );
  const atmosphere = new Atmosphere(plain, plain, [plain, plain]);
  atmosphere.rain = 0;
  atmosphere.isDay = true;

  const files = [...new Set(ALL.flatMap((id) => characterFiles(id, name)))];
  const bytesOf = downloadModels(['Pix.glb', BIT_FILE, ...files], () => undefined);
  const started = performance.now();
  const [pixModel, ...assets] = await Promise.all([
    bytesOf('Pix.glb').then((bytes) => parsePix(bytes, scene)),
    ...ALL.map((id) => loadCharacter(id, name, bytesOf, scene)),
  ]);
  const loading = Math.round(performance.now() - started);
  const pix = new Character('Pix', pixModel, scene, () => atmosphere, GAME_SCALE.pix);
  const actors = new Map(
    assets.map((asset) => [
      asset.member.id,
      new StoryCharacter(asset, scene, () => atmosphere, GAME_SCALE.characters),
    ]),
  );

  actors
    .get('merchant')
    ?.carry(await createBit(await bytesOf(BIT_FILE), scene, () => atmosphere));

  const floor = CreateGround('podłoga', { width: 160, height: 160 }, scene);
  const stone = new PBRMaterial('podłoga', scene);
  stone.albedoColor = new Color3(0.2, 0.2, 0.2);
  stone.metallic = 0;
  stone.roughness = 0.85;
  stone.backFaceCulling = false;
  prepareMaterial(stone, () => atmosphere);
  // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  floor.material = stone;
  floor.receiveShadows = true;
  const counter = CreateBox('lada', { width: 2.4, height: 0.94, depth: 0.7 }, scene);
  // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  counter.material = stone;
  counter.receiveShadows = true;

  const sky = computeSky(12, createSky());
  const light = await DayLight.create(scene, quality, VILLAGE_QUALITY[name], sky);
  const casters: AbstractMesh[] = [];
  light.casters.push(() => casters);
  const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
  const rig = new CameraRig(scene, new Vector3(0, 1, 0), aspect());
  const look = lookOf(sky, { ...DAY_LOOK, bloom: { ...DAY_LOOK.bloom } });
  if (search.get('barwy') === 'zatwierdzone') {
    look.tones = APPROVED_TONES;
  }
  const processing = createPostProcessing(scene, rig.camera, quality, rig.view, look);

  const counts = new SceneInstrumentation(scene);
  counts.captureFrameTime = true;
  const card = new EngineInstrumentation(engine);
  card.captureGPUFrameTime = true;
  const skeletons = new Map<CharacterId, SkeletonViewer>();
  let time = 0;
  let pixels = 0;
  const gazeAt = new Vector3();

  const isShown = (id: CharacterId): boolean => state.who === 'all' || state.who === id;
  const clipOf = (actor: StoryCharacter): string => {
    const full = `${actor.member.model}_${state.clip}`;
    return full in actor.clips ? full : `${actor.member.model}_Idle`;
  };
  /** Ustawienie w rzędzie: Pix z prawej strony postaci, a przy wspólnym zdjęciu po kolei. */
  const place = (): void => {
    const row = state.who === 'all' ? ALL : [state.who];
    const step = 2.05;
    const width = (row.length - 1 + (state.withPix ? 1 : 0)) * step;
    // Kamera gry patrzy po przekątnej, więc rząd i postacie obracają się w jej stronę.
    const side = state.camera === 'gra' ? Math.PI / 4 : 0;
    const angle = (state.turn * Math.PI) / 180 + side;
    const [cos, sin] = [Math.cos(side), Math.sin(side)];
    if (!state.isPixWalking) {
      pix.node.position.set((-width / 2) * cos, 0, (width / 2) * sin);
      pix.node.rotation.y = angle;
    }
    row.forEach((id, index) => {
      const node = actors.get(id)?.node;
      const along = -width / 2 + (index + (state.withPix ? 1 : 0)) * step;
      node?.position.set(along * cos, 0, -along * sin);
      node?.rotation.set(0, angle, 0);
    });
    pix.node.setEnabled(state.withPix);
  };

  const applyView = (): void => {
    for (const material of scene.materials) {
      if (material instanceof PBRMaterial) {
        material.debugMode = state.view === 'Siatka' ? 0 : VIEWS[state.view];
        material.debugLimit = -1;
        material.wireframe = state.view === 'Siatka' && material !== stone;
      }
    }
  };
  const startClip = (): void => {
    for (const actor of actors.values()) {
      actor.play(clipOf(actor));
      actor.blinking.isOn = !actor.current.endsWith('_Blink');
    }
  };

  const aimCamera = (): void => {
    const focus = new Vector3(0, state.aim, 0);
    rig.frame({ center: focus.add(new Vector3(0, state.zoom * 0.17, 0)), size: state.zoom });
    // Kadr od razu dochodzi do celu, bo ustawienia podglądu zmieniają się skokowo.
    for (let i = 0; i < 3; i++) {
      rig.update(focus, 5, aspect());
    }
    if (state.camera === 'gra') {
      // Kamera gry nie zmienia kąta sama, a orbita mogła go przestawić.
      rig.camera.setTarget(rig.focus);
      processing.setDetail('full');
      return;
    }
    // Okluzja otoczenia liczy głębię wzdłuż kamery gry, więc w orbicie jest wyłączona.
    processing.setDetail('clean');
    const [yaw, tilt] = [(state.yaw * Math.PI) / 180, (state.tilt * Math.PI) / 180];
    const { camera } = rig;
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    camera.position.set(
      focus.x + Math.sin(yaw) * Math.cos(tilt) * 60,
      focus.y + Math.sin(tilt) * 60,
      focus.z + Math.cos(yaw) * Math.cos(tilt) * 60,
    );
    camera.setTarget(focus);
  };

  const frame = (elapsed: number): void => {
    const dt = state.isPaused ? 0 : elapsed * state.speed;
    time += dt;
    place();
    if (state.light === 'studio') {
      studio(sky);
    } else {
      computeSky(state.hour, sky);
    }
    aimCamera();
    if (state.isPixWalking) {
      const angle = time * 0.42;
      const radius = 2.6;
      const before = pix.node.position.clone();
      pix.node.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
      pix.node.rotation.y = angle + Math.PI / 2;
      pix.animate(before.subtract(pix.node.position).length() / Math.max(dt, 0.001), dt);
    } else {
      pix.animate(0, dt);
    }
    gazeAt.copyFrom(pix.node.position).addInPlaceFromFloats(0, 1.35, 0);
    pixels = engine.getRenderHeight() / (rig.view.halfHeight * 2);
    casters.length = 0;
    if (state.withPix) {
      casters.push(...pix.meshes);
    }
    let needsCounter = false;
    for (const [id, actor] of actors) {
      const shown = isShown(id);
      actor.emotion = state.emotion === '' ? undefined : state.emotion;
      actor.gaze.isOn = state.gaze && state.withPix;
      actor.forcedLevel = state.lod < 0 ? undefined : state.lod;
      actor.update(
        dt,
        shown ? pixels * actor.member.height * GAME_SCALE.characters : undefined,
        gazeAt,
      );
      casters.push(...actor.casters);
      if (actor.isFinished && !state.isPaused) {
        // Pojedynczy ruch powtarza się po krótkiej przerwie w spoczynku.
        actor.play(clipOf(actor));
      }
      const info = actor.clips[actor.current];
      if (shown && info?.counter === true) {
        needsCounter = true;
        counter.position.copyFrom(actor.node.position);
        counter.rotation.y = actor.node.rotation.y;
        const angle = actor.node.rotation.y;
        const ahead = 0.69 + 0.35;
        counter.position.addInPlaceFromFloats(
          Math.sin(angle) * ahead,
          0.47,
          Math.cos(angle) * ahead,
        );
      }
    }
    counter.setEnabled(needsCounter);
    if (needsCounter) {
      casters.push(counter);
    }
    atmosphere.time = time;
    atmosphere.focus.copyFrom(rig.focus);
    atmosphere.hero.copyFrom(rig.focus);
    atmosphere.viewWidth = rig.view.halfWidth * 2;
    atmosphere.homeLights.fill(0);
    const echo = actors.get('echo');
    if (echo !== undefined && isShown('echo')) {
      shineLantern(echo, [atmosphere], state.light === 'studio' ? 0 : sky.nightFactor, time);
    }
    processing.setLook(state.light === 'studio' ? STUDIO_LOOK : lookOf(sky, look));
    light.update(rig.view, sky);
    showSkeletons();
    scene.render();
  };
  scene.onAfterAnimationsObservable.add(() => {
    pix.placeFeet(0, 0, () => 0);
  });

  const showSkeletons = (): void => {
    for (const [id, actor] of actors) {
      const isWanted = state.hasSkeleton && isShown(id);
      const viewer = skeletons.get(id);
      const mesh = actor.meshes[0];
      if (isWanted && viewer === undefined && mesh?.skeleton) {
        const made = new SkeletonViewer(mesh.skeleton, mesh, scene, true, 3, {
          displayMode: SkeletonViewer.DISPLAY_SPHERE_AND_SPURS,
        });
        made.isEnabled = true;
        skeletons.set(id, made);
      } else if (!isWanted && viewer !== undefined) {
        viewer.dispose();
        skeletons.delete(id);
      }
    }
  };

  const facts = (): ViewerFacts => {
    const shown = [...actors.values()].filter(({ member }) => isShown(member.id));
    const [first] = shown;
    const drawn = shown.flatMap((actor) =>
      actor.meshes.filter((mesh) => mesh.isEnabled() && mesh.isVisible),
    );
    return {
      fps: Math.round(engine.getFps()),
      'czas klatki (ms)': round(counts.frameTimeCounter.lastSecAverage),
      'czas GPU (ms)': round(card.gpuFrameTimeCounter.lastSecAverage * 1e-6),
      trójkąty: drawn.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0),
      'polecenia rysowania': drawn.length,
      kości: shown.reduce(
        (sum, actor) => sum + (actor.meshes[0]?.skeleton?.bones.length ?? 0),
        0,
      ),
      materiały: new Set(drawn.map(({ material }) => material)).size,
      lod: shown.map(({ level }) => level).join(', '),
      'wysokość na ekranie (px)': Math.round(
        pixels * (first?.member.height ?? 0) * GAME_SCALE.characters,
      ),
      klip: `${first?.current ?? ''} ${(first?.time ?? 0).toFixed(2)} s`,
      mina: first?.look ?? '',
    };
  };

  const set = (change: Partial<ViewerState>): void => {
    const before = { ...state };
    Object.assign(state, change);
    if (state.clip !== before.clip || state.who !== before.who) {
      startClip();
    }
    if (state.view !== before.view) {
      applyView();
    }
    panel.show();
  };
  const panel = createPanel(state, set, facts, () => {
    const names = [...actors.values()]
      .filter(({ member }) => isShown(member.id))
      .flatMap((actor) =>
        Object.entries(actor.clips)
          .filter(([, { layer }]) => layer === undefined)
          .map(([clip]) => clip.slice(actor.member.model.length + 1)),
      );
    return [...new Set(names)].sort();
  });
  addMouse(canvas, state, set);
  place();
  startClip();
  await scene.whenReadyAsync();
  running.run(frame);

  /** Zdjęcie o podanej wielkości, zawsze z tej samej chwili ruchu. */
  const photo = async (
    width: number,
    height: number,
    change: Partial<ViewerState> = {},
    seconds = 0.6,
  ): Promise<Blob> => {
    set(change);
    engine.stopRenderLoop();
    engine.setHardwareScalingLevel(1);
    engine.setSize(width, height);
    const isPaused = state.isPaused;
    state.isPaused = false;
    for (let left = seconds; left > 0; left -= 1 / 30) {
      frame(1 / 30);
    }
    state.isPaused = isPaused;
    // Materiały po zmianie ustawień kompilują się w tle.
    for (let i = Object.keys(change).length > 0 ? 6 : 0; i > 0; i--) {
      await scene.whenReadyAsync();
      await new Promise((resolve) => setTimeout(resolve, 30));
      frame(0);
    }
    frame(0);
    const text = canvas.toDataURL('image/png');
    running.run(frame);
    return (await fetch(text)).blob();
  };
  /** Kilka zdjęć na jednej planszy, każde z podpisem. */
  const sheet = async (
    columns: number,
    width: number,
    height: number,
    shots: readonly (readonly [string, Partial<ViewerState>, number?])[],
  ): Promise<Blob> => {
    const board = document.createElement('canvas');
    board.width = columns * width;
    board.height = Math.ceil(shots.length / columns) * height;
    const context = board.getContext('2d');
    for (const [index, [label, change, seconds]] of shots.entries()) {
      const image = await createImageBitmap(await photo(width, height, change, seconds));
      const [x, y] = [(index % columns) * width, Math.floor(index / columns) * height];
      context?.drawImage(image, x, y);
      if (context !== null && label !== '') {
        context.font = `${String(Math.round(height / 26))}px Segoe UI`;
        context.fillStyle = '#fff';
        context.shadowColor = '#000';
        context.shadowBlur = 6;
        context.fillText(label, x + height / 40, y + height / 20);
        context.shadowBlur = 0;
      }
    }
    return new Promise((resolve, reject) => {
      board.toBlob((blob) => {
        if (blob === null) {
          reject(new Error('Plansza nie powstała.'));
        } else {
          resolve(blob);
        }
      });
    });
  };
  Object.assign(window, {
    kernelViewer: { sheet, state, set, facts, photo, actors, pix, scene, rig, engine, loading },
  });
}

/** Bezbarwne oświetlenie: główne światło z lewej, jasne niebo i zero korekcji kolorów. */
function studio(sky: SkyState): void {
  computeSky(12, sky);
  sky.lightDirection = [0.42, 0.72, 0.55];
  sky.sunColor = [1, 1, 1];
  sky.sunIntensity = 0.72;
  sky.ambientColor = [0.9, 0.93, 1];
  sky.ambientIntensity = 0.55;
}

/**
 * Mapowanie tonów, w którym zatwierdzono Echo, Szóstkę i Hosta. Wieś ma dziś neutralne, więc bez
 * tego parametru barwy w podglądzie są takie jak w grze, a nie jak na zdjęciach wzorcowych.
 */
const APPROVED_TONES = 'aces';

const STUDIO_LOOK = {
  clearColor: new Color4(0.16, 0.18, 0.22, 1),
  exposure: 1.05,
  contrast: 1.05,
  saturation: 0,
  vignette: 0,
  bloom: { threshold: 1.05, weight: 0.1 },
  shadows: { hue: 215, density: 0 },
  highlights: { hue: 42, density: 0 },
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Przeciąganie obraca kamerę, kółko zmienia kadr. */
function addMouse(
  canvas: HTMLCanvasElement,
  state: ViewerState,
  set: (change: Partial<ViewerState>) => void,
): void {
  canvas.addEventListener('pointermove', ({ buttons, movementX, movementY }) => {
    if (buttons === 1) {
      set({
        camera: 'orbita',
        yaw: (state.yaw - movementX * 0.4 + 360) % 360,
        tilt: Math.max(-5, Math.min(89, state.tilt + movementY * 0.3)),
      });
    } else if (buttons === 2) {
      set({ aim: Math.max(0, state.aim + movementY * 0.004 * state.zoom) });
    }
  });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const least = state.camera === 'gra' ? ZOOM.closest : 0.4;
      const zoom = state.zoom * Math.exp(event.deltaY * 0.001);
      set({ zoom: Math.max(least, Math.min(ZOOM.farthest, zoom)) });
    },
    { passive: false },
  );
}

type Field = HTMLInputElement | HTMLSelectElement;

function createPanel(
  state: ViewerState,
  set: (change: Partial<ViewerState>) => void,
  facts: () => ViewerFacts,
  clips: () => string[],
): { show: () => void } {
  const root = document.createElement('div');
  root.style.cssText =
    'position:fixed;left:8px;top:8px;z-index:99;width:290px;max-height:96vh;overflow:auto;' +
    'padding:8px 10px;font:12px/1.5 Consolas,monospace;color:#dfe9f5;background:#0b1220e6;' +
    'border:1px solid #35507a;border-radius:6px';
  const numbers = document.createElement('pre');
  numbers.style.margin = '6px 0 0';
  const updates: (() => void)[] = [];
  const row = (label: string, field: Field): void => {
    const line = document.createElement('label');
    line.style.cssText = 'display:grid;grid-template-columns:112px 1fr;margin:2px 0';
    field.style.cssText = 'font:inherit;min-width:0;justify-self:stretch';
    line.append(label, field);
    root.append(line);
  };
  const choice = (
    label: string,
    key: keyof ViewerState,
    options: () => (readonly [string, string])[],
    parse: (value: string) => unknown = (value) => value,
  ): void => {
    const field = document.createElement('select');
    let shown = '';
    updates.push(() => {
      const list = options();
      const text = list.join('|');
      if (text !== shown) {
        shown = text;
        field.replaceChildren(...list.map(([value, name]) => new Option(name, value)));
      }
      field.value = String(state[key]);
    });
    field.addEventListener('change', () => {
      set({ [key]: parse(field.value) });
    });
    row(label, field);
  };
  const range = (
    label: string,
    key: keyof ViewerState,
    [min, max, step]: readonly [number, number, number],
  ): void => {
    const field = document.createElement('input');
    field.type = 'range';
    Object.assign(field, { min, max, step });
    updates.push(() => {
      field.value = String(state[key]);
    });
    field.addEventListener('input', () => {
      set({ [key]: Number(field.value) });
    });
    row(label, field);
  };
  const flag = (label: string, key: keyof ViewerState): void => {
    const field = document.createElement('input');
    field.type = 'checkbox';
    updates.push(() => {
      field.checked = state[key] === true;
    });
    field.addEventListener('change', () => {
      set({ [key]: field.checked });
    });
    row(label, field);
  };
  const same = (list: readonly string[]): (readonly [string, string])[] =>
    list.map((value) => [value, value]);

  choice('Postać', 'who', () => [
    ['all', 'Wszystkie'],
    ...ALL.map((id) => [id, NAMES[id]] as const),
  ]);
  flag('Pix obok', 'withPix');
  flag('Pix chodzi', 'isPixWalking');
  flag('Patrzy na Pixa', 'gaze');
  choice('Animacja', 'clip', () => same(clips()));
  flag('Pauza', 'isPaused');
  range('Tempo', 'speed', [0, 2, 0.05]);
  choice('Emocja', 'emotion', () => [
    ['', 'z animacji'],
    ...EMOTIONS.map((emotion) => [emotion, emotion] as const),
  ]);
  choice('Światło', 'light', () => same(['studio', 'pora dnia']));
  range('Godzina', 'hour', [0, 23.99, 0.05]);
  choice('LOD', 'lod', () => [['-1', 'automatyczny'], ...same(['0', '1', '2'])], Number);
  flag('Szkielet', 'hasSkeleton');
  choice('Materiał', 'view', () => same([...Object.keys(VIEWS), 'Siatka']));
  choice('Kamera', 'camera', () => same(['gra', 'orbita']));
  range('Kadr (m)', 'zoom', [0.4, ZOOM.farthest, 0.1]);
  range('Obrót kamery', 'yaw', [0, 360, 1]);
  range('Pochylenie', 'tilt', [-5, 89, 1]);
  range('Wysokość celu', 'aim', [0, 3, 0.02]);
  range('Obrót postaci', 'turn', [-180, 180, 1]);
  root.append(numbers);
  document.body.append(root);

  const show = (): void => {
    for (const update of updates) {
      update();
    }
  };
  show();
  window.setInterval(() => {
    numbers.textContent = Object.entries(facts())
      .map(([name, value]) => `${name.padEnd(26)}${String(value)}`)
      .join('\n');
  }, 250);
  window.addEventListener('keydown', ({ key }) => {
    if (key.toLowerCase() === 'h') {
      root.hidden = !root.hidden;
    }
  });
  return { show };
}
