import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Camera } from '@babylonjs/core/Cameras/camera.js';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { BodyPose } from '../game/animation/bodyPose.js';
import { Character, strideRate } from '../game/character.js';
import { createEnvironment } from '../game/environment.js';
import { downloadEarly, parseModel } from '../game/files.js';
import { RUN_SPEED, WALK_SPEED } from '../game/movement.js';
import { AVATAR_CLIPS, AVATAR_FRAME, type AvatarClip } from '../ui/avatarClips.js';

/**
 * Narzędzie deweloperskie: zapisuje klatki hologramu Pixa do public/assets/ui/avatar
 * z prawdziwego modelu. Po zmianie Pix.glb albo póz poniżej uruchom `npm run dev`, wczytaj grę
 * w Chrome, wpisz w konsoli `await kernelBakeAvatar()` i przenieś pobrane pliki. Gra dla graczy
 * nie zawiera tego kodu, a gotowe klatki nie obciążają karty graficznej.
 */
interface Actor {
  pose: BodyPose;
  /** Punkt podany względem stóp Pixa: w lewo, w górę i do przodu. */
  at: (left: number, up: number, front: number) => Vector3;
  direction: (left: number, up: number, front: number) => Vector3;
  /** Dodatkowy obrót całego ciała i stopień otwarcia oczu. */
  turn: number;
  eyes: number;
  /** Faza klipu Walk od 0 do 1. */
  phase: number;
}

type Act = (actor: Actor, share: number) => void;

const SUPERSAMPLING = 3;
/** Wysokość kadru w metrach modelu i jego środek. */
const VIEW = { height: 1.05, middle: 0.505, side: -0.11, elevation: 0.13 } as const;
/** Pix stoi lekko bokiem, zwrócony do środka ekranu. */
const TURN = 0.45;
const STEP = 1 / 60;

const wavePart = (share: number): number =>
  Math.min(1, Math.min(share, 1 - share) / 0.2) ** 2 *
  (3 - 2 * Math.min(1, Math.min(share, 1 - share) / 0.2));
const ease = (share: number): number => share * share * (3 - 2 * share);
const cycle = (share: number, times = 1): number => Math.sin(share * times * 2 * Math.PI);

const ACTS: Readonly<Record<AvatarClip, Act>> = {
  idle: () => undefined,
  walk: () => undefined,
  run: (actor) => {
    const { pose, at, direction, phase } = actor;
    actor.turn = 0.3;
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      // Ręka wychodzi do przodu razem z przeciwną nogą.
      const swing = -sign * Math.cos(phase * 2 * Math.PI);
      const hand = pose[side];
      hand.weight = 0.9;
      hand.point.copyFrom(at(sign * 0.17, 0.42 + 0.07 * swing, 0.1 + 0.17 * swing));
      hand.fingers.copyFrom(direction(-0.2 * sign, 0.45 * swing, 1));
      hand.thumb.copyFrom(direction(0, 1, -0.45 * swing));
      hand.curl = 1.1;
    }
  },
  wave: ({ pose, at, direction }, share) => {
    const weight = wavePart(share);
    const swing = cycle(share, 4) * 0.42;
    pose.left.weight = weight;
    pose.left.point.copyFrom(at(0.33 + swing * 0.13, 0.62, 0.1));
    pose.left.fingers.copyFrom(direction(0.28 + swing, 1, 0.05));
    pose.left.thumb.copyFrom(direction(-1, 0.28 + swing, 0));
    pose.left.curl = 0.05;
    pose.headYaw = 0.08 * weight;
    pose.twist = 0.06 * weight;
  },
  interact: ({ pose, at, direction }, share) => {
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      const beat = cycle(share + (sign > 0 ? 0 : 0.25), 2);
      const hand = pose[side];
      hand.weight = 1;
      hand.point.copyFrom(at(sign * (0.1 + 0.02 * beat), 0.39 + 0.028 * beat, 0.31));
      hand.fingers.copyFrom(direction(-0.15 * sign, 0.1, 1));
      hand.thumb.copyFrom(direction(-sign, 0.35, 0));
      hand.curl = 0.35;
      hand.taps = [0.35 * beat, -0.3 * beat, 0.25 * beat];
    }
    pose.lean = 0.1;
    pose.headPitch = 0.24 + 0.03 * cycle(share);
    pose.headYaw = 0.08 * cycle(share);
  },
  sad: (actor, share) => {
    const { pose } = actor;
    const breath = cycle(share);
    pose.lean = 0.24 + 0.015 * breath;
    pose.crouch = 0.014 + 0.003 * breath;
    pose.headPitch = 0.5 + 0.025 * breath;
    pose.headYaw = 0.13 * cycle(share);
    actor.eyes = 0.5;
  },
  rain: (actor, share) => {
    const { pose } = actor;
    pose.lean = 0.17 + 0.008 * cycle(share);
    pose.crouch = 0.016 + 0.002 * cycle(share, 2);
    pose.headPitch = 0.2 + 0.02 * cycle(share);
    pose.twist = 0.012 * cycle(share, 4);
    actor.eyes = 0.82;
  },
  menu: (actor, share) => {
    const part = ease(share);
    actor.turn = 0.3 * part;
    actor.pose.twist = 0.2 * part;
    actor.pose.headYaw = 0.28 * part;
    actor.pose.headPitch = -0.1 * part;
  },
  moves: (actor, share) => {
    const part = ease(share);
    actor.turn = -0.35 * part;
    actor.pose.lean = 0.16 * part;
    actor.pose.headYaw = -0.2 * part;
    actor.pose.headPitch = 0.55 * part;
  },
};

export async function bakeAvatar(engine: AbstractEngine): Promise<Record<string, Blob>> {
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0, 0, 0, 0);
  const width = AVATAR_FRAME.width * SUPERSAMPLING;
  const height = AVATAR_FRAME.height * SUPERSAMPLING;
  const camera = new FreeCamera('avatar', Vector3.Zero(), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 0.1;
  camera.maxZ = 20;
  camera.orthoTop = VIEW.height / 2;
  camera.orthoBottom = -VIEW.height / 2;
  camera.orthoRight = (VIEW.height / 2) * (width / height);
  camera.orthoLeft = -camera.orthoRight;

  new HemisphericLight('sky', new Vector3(0, 1, 0.3), scene).intensity = 0.5;
  const key = new DirectionalLight('key', new Vector3(-0.45, -0.7, -0.75), scene);
  key.intensity = 1.55;
  scene.environmentTexture = await createEnvironment(scene, ({ y, z }) => {
    const light = 0.35 + 0.5 * Math.max(0, y) + 0.35 * Math.max(0, z);
    return [light * 0.8, light * 0.95, light * 1.1, 1];
  });

  const bytes = await downloadEarly('Pix.glb');
  const container = await parseModel(new Uint8Array(bytes), scene);
  // Materiały gry dopisują mgłę i głębię, dlatego zdjęcia robią się na zwykłych kopiach.
  const plain = new Map(container.materials.map((from) => [from, from.clone(`${from.name} plain`)]));
  const pix = new Character('Avatar', container, scene, () => undefined);
  pix.hasSilhouette = false;
  for (const mesh of pix.meshes) {
    mesh.material = (mesh.material === null ? null : plain.get(mesh.material)) ?? null;
  }
  const idle = container.animationGroups.find(({ name }) => name === 'Idle');
  /** Babylon liczy klatki klipów z pliku glTF w tempie 60 na sekundę. */
  const idleTime = idle === undefined ? 3 : (idle.to - idle.from) / 60;
  const walk = container.animationGroups.find(({ name }) => name === 'Walk');
  const eyes = ['Eye_L', 'Eye_R'].map((name) => pix.find(name));

  const target = new RenderTargetTexture('avatar', { width, height }, scene);
  target.clearColor = new Color4(0, 0, 0, 0);
  target.renderList = pix.meshes;
  target.activeCamera = camera;
  scene.customRenderTargets.push(target);
  scene.activeCamera = camera;

  const actor: Actor = {
    pose: pix.pose,
    at: (left, up, front) =>
      pix.node.position.add(pix.node.getDirection(new Vector3(left, up, front))),
    direction: (left, up, front) => pix.node.getDirection(new Vector3(left, up, front)).normalize(),
    turn: 0,
    eyes: 1,
    phase: 0,
  };
  let speed = 0;
  let act: Act = ACTS.idle;
  let share = 0;
  scene.onAfterAnimationsObservable.add(() => {
    const { x, z } = velocity();
    const frame = walk?.animatables[0]?.masterFrame;
    if (walk !== undefined && frame !== undefined) {
      actor.phase = (frame - walk.from) / (walk.to - walk.from);
    }
    act(actor, share);
    pix.node.rotation.y = TURN + actor.turn;
    pix.placeFeet(x, z, () => 0);
    for (const eye of eyes) {
      if (eye !== undefined) {
        eye.scaling.y *= actor.eyes;
      }
    }
  });
  const velocity = (): { x: number; z: number } => ({
    x: Math.sin(TURN + actor.turn) * speed,
    z: Math.cos(TURN + actor.turn) * speed,
  });
  /** Jeden krok w czasie. Zegar strony jest podmieniony, więc klatki są zawsze takie same. */
  const advance = (dt: number): void => {
    const { x, z } = velocity();
    pix.node.position.addInPlaceFromFloats(x * dt, 0, z * dt);
    pix.animate(speed, dt);
    const { position } = pix.node;
    camera.position.set(
      position.x + VIEW.side,
      VIEW.middle + 8 * Math.sin(VIEW.elevation),
      position.z + 8 * Math.cos(VIEW.elevation),
    );
    camera.setTarget(new Vector3(position.x + VIEW.side, VIEW.middle, position.z));
    clock += dt * 1000;
    scene.render();
  };
  let clock = performance.now();
  const realNow = performance.now.bind(performance);
  performance.now = () => clock;

  const files: Record<string, Blob> = {};
  try {
    await scene.whenReadyAsync();
    for (const [name, clip] of Object.entries(AVATAR_CLIPS) as [AvatarClip, (typeof AVATAR_CLIPS)[AvatarClip]][]) {
      speed = name === 'run' ? RUN_SPEED : name === 'walk' ? WALK_SPEED * 0.62 : 0;
      act = ACTS[name];
      share = 0;
      Object.assign(actor, { turn: 0, eyes: 1 });
      reset(pix.pose);
      for (let i = 0; i < 90; i++) {
        advance(STEP);
      }
      const seconds =
        speed > 0 ? 1 / strideRate(speed, 1) : name === 'idle' ? idleTime : clip.frames / clip.fps;
      const sheet = document.createElement('canvas');
      sheet.width = AVATAR_FRAME.width * clip.frames;
      sheet.height = AVATAR_FRAME.height;
      const picture = sheet.getContext('2d');
      const parts = Math.max(1, Math.round(seconds / clip.frames / STEP));
      for (let frame = 0; frame < clip.frames; frame++) {
        share = clip.loops ? frame / clip.frames : frame / (clip.frames - 1);
        reset(pix.pose);
        // Pozy bez marszu zatrzymują klip Idle, żeby pętla nie miała szwu.
        const dt = speed > 0 || name === 'idle' ? seconds / clip.frames / parts : 1e-6;
        for (let part = 0; part < parts; part++) {
          reset(pix.pose);
          advance(dt);
        }
        const pixels = await target.readPixels();
        if (pixels === null || picture === null) {
          throw new Error('Nie udało się odczytać obrazu.');
        }
        const shot = hologram(new Uint8Array(pixels.buffer), width, height);
        picture.filter = 'drop-shadow(0 0 1.5px rgb(69 224 255 / 85%)) drop-shadow(0 0 6px rgb(69 224 255 / 50%))';
        picture.drawImage(
          shot,
          frame * AVATAR_FRAME.width,
          0,
          AVATAR_FRAME.width,
          AVATAR_FRAME.height,
        );
      }
      files[`${name}.webp`] = await new Promise<Blob>((resolve, reject) => {
        sheet.toBlob(
          (blob) => {
            if (blob === null) {
              reject(new Error('Nie udało się zapisać klatek.'));
            } else {
              resolve(blob);
            }
          },
          'image/webp',
          0.8,
        );
      });
    }
  } finally {
    performance.now = realNow;
    scene.dispose();
  }
  return files;
}

function reset(pose: BodyPose): void {
  for (const key of ['crouch', 'lean', 'headYaw', 'headPitch', 'twist'] as const) {
    pose[key] = 0;
  }
  pose.left.weight = 0;
  pose.right.weight = 0;
}

/** Barwi zdjęcie światłem projektora i dodaje poziome linie. Stopy bledną przy soczewce. */
function hologram(pixels: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(width, height);
  const { data } = image;
  const tint = 0.42;
  const line = 2 * SUPERSAMPLING;
  for (let y = 0; y < height; y++) {
    // Karta graficzna oddaje wiersze od dołu.
    const row = (height - 1 - y) * width;
    const stripe = y % line < line / 3 ? 0.82 : 1;
    const fade = 1 - Math.max(0, y / height - 0.86) * 2.4;
    for (let x = 0; x < width; x++) {
      const from = (row + x) * 4;
      const to = (y * width + x) * 4;
      const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray(from, from + 4);
      const light = Math.max(r, g, b) / 255;
      data[to] = r * (1 - tint) * 1.12 + (80 + 110 * light) * light * tint * 1.15 + 14;
      data[to + 1] = g * (1 - tint) * 1.12 + (195 + 50 * light) * light * tint * 1.15 + 34;
      data[to + 2] = b * (1 - tint) * 1.12 + 255 * light * tint * 1.15 + 52;
      data[to + 3] = a * (0.66 + 0.34 * light) * stripe * fade;
    }
  }
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
}
