import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ClipMixer, type PlayOptions } from '../../animation/clipMixer.js';
import { takeClips, type ClipLibrary } from '../../animation/clips.js';
import { shapeOnly } from '../../glb.js';
import { loadCharacterClips, parseModel, type ModelFile } from '../../files.js';
import {
  nodesByName,
  prepareMaterials,
  requireNode,
  type AtmosphereSource,
} from '../../models.js';
import type { Quality } from '../../quality.js';
import { createSharedBody, LodSwitch } from '../../sharedBody.js';
import { Blinking } from './blinking.js';
import {
  CAST,
  clipFile,
  LOD_PIXELS,
  modelFiles,
  type CastMember,
  type CharacterId,
} from './cast.js';
import {
  approach,
  FACE_KEYS,
  faceOf,
  FACES,
  LENS_KEYS,
  lensOf,
  type Emotion,
  type FaceShape,
  type LensShape,
  type Look,
} from './expressions.js';
import { FacePlugin } from './faceMaterial.js';
import { Gaze } from './gaze.js';

/** Opis klipu z pliku JSON, który powstaje razem z modelem. */
export interface ClipInfo {
  loop: boolean;
  duration: number;
  emotion?: Emotion;
  /** Prędkość marszu w jednostkach pliku na sekundę, przy której stopy się nie ślizgają. */
  speed?: number;
  /** Obrót postaci w stopniach, który gra wykonuje podczas klipu. */
  turn?: number;
  /** Rekwizyty widoczne w tym klipie. */
  shows?: string[];
  /** Dłoń, w której klip trzyma towar. */
  hand?: 'L' | 'R';
  /** Towar jest między kciukiem a palcem wskazującym, a nie na dłoni. */
  pinch?: boolean;
  /** Klip wymaga lady przed postacią. */
  counter?: boolean;
  /** Stan ścierki na początku i na końcu. */
  start?: string;
  end?: string;
  layer?: string;
  markers?: [number, string][];
  face?: [number, Look][];
}

export interface CharacterAssets {
  member: CastMember;
  levels: AssetContainer[];
  clips: ClipLibrary;
  info: Readonly<Record<string, ClipInfo>>;
}

const DEGREES = Math.PI / 180;
/** Część skrętu głowy, którą bierze szyja. */
const NECK_SHARE = 0.38;
/** Rekwizyty, które widać tylko w wybranych klipach. */
const PROPS = ['Mug', 'Stream', 'Drop'] as const;

/** Pliki potrzebne postaci na danym poziomie grafiki. */
export function characterFiles(id: CharacterId, quality: Quality['name']): ModelFile[] {
  const { model } = CAST[id];
  return [...modelFiles(model, quality), clipFile(model)];
}

/** Przygotowuje postać z pobranych plików. Każdą można wczytać osobno. */
export async function loadCharacter(
  id: CharacterId,
  quality: Quality['name'],
  bytesOf: (file: ModelFile) => Promise<ArrayBuffer>,
  scene: Scene,
): Promise<CharacterAssets> {
  const member = CAST[id];
  const files = modelFiles(member.model, quality);
  const [levels, clips, info] = await Promise.all([
    Promise.all(
      files.map(async (file, index) => {
        const bytes = await bytesOf(file);
        // Atlas jest wspólny, więc tekstury wczytuje tylko pierwszy wariant.
        return parseModel(index === 0 ? new Uint8Array(bytes) : shapeOnly(bytes), scene);
      }),
    ),
    bytesOf(clipFile(member.model))
      .then((bytes) => parseModel(new Uint8Array(bytes), scene))
      .then(takeClips),
    loadCharacterClips(member.model),
  ]);
  return { member, levels, clips, info };
}

/** Postać fabularna: ruchy, mimika, wzrok, rekwizyty i warianty szczegółowości. */
export class StoryCharacter {
  readonly member: CastMember;
  readonly node: TransformNode;
  readonly gaze: Gaze;
  readonly blinking: Blinking;
  /** Siatki aktualnego wariantu, które rzucają cień. */
  readonly casters: AbstractMesh[] = [];
  readonly nodes: ReadonlyMap<string, TransformNode>;
  readonly #levels: AbstractMesh[][];
  readonly #lod: LodSwitch;
  readonly #mixer: ClipMixer;
  readonly #info: Readonly<Record<string, ClipInfo>>;
  readonly #size: number;
  readonly #face: { plugin: FacePlugin; shape: FaceShape } | undefined;
  readonly #lens: { shape: LensShape; iris: PBRMaterial; power: number } | undefined;
  readonly #lights: { material: PBRMaterial; base: Color3 }[];
  readonly #turn = new Quaternion();
  readonly #point = new Vector3();
  /** Mina ustawiona przez grę. Bez niej postać bierze emocję z klipu. */
  emotion: Emotion | undefined;
  /** Wywoływane po ułożeniu klipu, wzroku i miny, zanim obraz się narysuje. Tu wchodzi poza rąk. */
  onPosed: (() => void) | undefined;
  /** Wywoływane, gdy klip mija znacznik, na przykład `tap_open` albo `serve`. */
  onMarker: ((marker: string, clip: string) => void) | undefined;
  #marked = -1;
  #item: TransformNode | undefined;
  #forced: number | undefined;
  #glow = 1;
  #age = 0;

  constructor(
    { member, levels, clips, info }: CharacterAssets,
    scene: Scene,
    atmosphere: AtmosphereSource,
    size: number,
  ) {
    this.member = member;
    this.#info = info;
    this.#size = size;
    this.node = new TransformNode(member.model, scene);
    this.node.scaling.setAll(size);
    const [base, ...rest] = levels;
    if (base === undefined) {
      throw new Error(`Postać ${member.model} nie ma plików.`);
    }
    // Wspólny atlas: dalsze warianty używają materiałów pierwszego.
    for (const { meshes } of rest) {
      for (const mesh of meshes) {
        const own = base.materials.find(({ name }) => name === mesh.material?.name);
        if (own !== undefined) {
          mesh.material = own;
        }
      }
    }
    this.#face = this.#createFace(base);
    prepareMaterials(base, atmosphere);
    this.#prepareGlass(base);
    this.#levels = createSharedBody(levels, this.node);
    this.nodes = nodesByName([this.node]);
    this.#lod = new LodSwitch(this.#levels, LOD_PIXELS);
    this.#mixer = new ClipMixer(clips, this.nodes);
    this.gaze = new Gaze(member.gaze);
    this.blinking = new Blinking(member.blink);
    this.#lights = this.#findLights(base);
    const iris = base.materials.find(({ name }) => name.endsWith('_Iris'));
    this.#lens =
      iris instanceof PBRMaterial
        ? { shape: lensOf('Neutral'), iris, power: iris.emissiveIntensity }
        : undefined;
    this.play(`${member.model}_Idle`, { fade: 0 });
  }

  /** Nazwy wszystkich ruchów razem z opisem. */
  get clips(): Readonly<Record<string, ClipInfo>> {
    return this.#info;
  }

  get current(): string {
    return this.#mixer.current ?? '';
  }

  get time(): number {
    return this.#mixer.time;
  }

  get isFinished(): boolean {
    return this.#mixer.isFinished;
  }

  /** Numer rysowanego wariantu; −1 poza kadrem. */
  get level(): number {
    return this.#lod.level;
  }

  /** Rysuje stale jeden wariant. Potrzebne w podglądzie postaci. */
  set forcedLevel(level: number | undefined) {
    this.#forced = level;
  }

  get meshes(): readonly AbstractMesh[] {
    return this.#levels.flat();
  }

  /** Rozpoczyna ruch. Pętle i rekwizyty wynikają z opisu klipu. */
  play(name: string, options: PlayOptions = {}): void {
    const info = this.#info[name];
    if (info === undefined) {
      throw new Error(`Postać ${this.member.model} nie ma ruchu ${name}.`);
    }
    if (info.layer !== undefined) {
      this.#mixer.overlay(name);
      return;
    }
    const isSame = this.#mixer.current === name && info.loop;
    this.#mixer.play(name, { loop: info.loop, fade: this.member.fade, ...options });
    if (!isSame) {
      this.#marked = this.#mixer.time - 1e-6;
      this.#showProps(info.shows ?? []);
    }
  }

  /** Gniazdo do przyczepienia przedmiotu: dłoń, latarnia, wylewka albo ucho kufla. */
  socket(name: string): TransformNode {
    return requireNode(this.nodes, `Socket_${name}`);
  }

  /** Przyczepia przedmiot do dłoni w klipach, które coś w niej trzymają. */
  carry(item: TransformNode): void {
    this.#item = item;
    this.#showItem();
  }

  /** Przedmiot widać od znacznika `…_show` albo `…_take` do `…_hide` albo `…_give`. */
  #showItem(): void {
    const item = this.#item;
    if (item === undefined) {
      return;
    }
    const info = this.#info[this.current];
    const hand = info?.hand;
    const last = info?.markers?.findIndex(([at]) => at > this.#mixer.time) ?? -1;
    const passed = last < 0 ? info?.markers : info?.markers?.slice(0, last);
    const isHeld = holds(passed?.map(([, marker]) => marker) ?? []);
    item.setEnabled(hand !== undefined && isHeld);
    if (hand === undefined) {
      return;
    }
    const socket = this.socket(`Hand_${hand}`);
    item.parent = socket;
    // Wierzch przedmiotu patrzy w tę samą stronę co wnętrze dłoni.
    item.rotation.set(0, 0, hand === 'L' ? Math.PI / 2 : -Math.PI / 2);
    if (info?.pinch !== true) {
      item.position.setAll(0);
      return;
    }
    // Środek chipa jest tuż nad miejscem, w którym schodzą się palce.
    const thumb = this.#inside(socket, `Thumb_2_${hand}`, PINCH_FROM);
    const index = this.#inside(socket, `Index_3_${hand}`, PINCH_TO);
    Vector3.LerpToRef(thumb, index, 0.5, item.position);
    item.position.y -= PINCH_REACH;
  }

  /** Położenie kości w układzie dłoni. */
  #inside(socket: TransformNode, name: string, out: Vector3): Vector3 {
    this.positionOf(name, out);
    socket.computeWorldMatrix(true);
    return Vector3.TransformCoordinatesToRef(
      out,
      socket.getWorldMatrix().clone().invert(),
      out,
    );
  }

  /** Położenie środka latarni, kranu i innych punktów w świecie. */
  positionOf(name: string, out: Vector3): Vector3 {
    const node = requireNode(this.nodes, name);
    node.computeWorldMatrix(true);
    return out.copyFrom(node.getAbsolutePosition());
  }

  /**
   * `pixels` to wysokość postaci na ekranie (undefined, gdy jest poza kadrem), a `target` punkt,
   * na który ma patrzeć.
   */
  update(dt: number, pixels: number | undefined, target?: Vector3): void {
    this.#age += dt;
    const from = this.#turned;
    this.#mixer.advance(dt);
    this.node.rotation.y += this.#turned - from;
    this.#runMarkers();
    this.gaze.update(dt, target === undefined ? undefined : this.#directionTo(target));
    const open = this.blinking.update(dt);
    if (pixels !== undefined && this.#forced !== undefined) {
      this.#lod.update([1e6, 200, 1][this.#forced]);
    } else {
      this.#lod.update(pixels);
    }
    this.casters.length = 0;
    this.#moveFace(dt, open);
    if (pixels === undefined) {
      this.#item?.setEnabled(false);
      return;
    }
    for (const mesh of this.#levels[this.#lod.level] ?? []) {
      if (mesh.isVisible && !isGlass(mesh)) {
        this.casters.push(mesh);
      }
    }
    this.#mixer.apply();
    this.#showItem();
    this.#turnHead();
    this.#moveLenses(open);
    this.onPosed?.();
  }

  /**
   * Obrót wykonany do tej chwili przez klip obrotu, w radianach. Ma ten sam przebieg co stopy
   * w tools/characters/motion.py (turn_feet), dzięki czemu nie ślizgają się po ziemi.
   */
  get #turned(): number {
    const info = this.#info[this.current];
    if (info?.turn === undefined) {
      return 0;
    }
    const t = (this.#mixer.time / info.duration - 0.08) / 0.8;
    const share = Math.max(0, Math.min(1, t));
    return info.turn * DEGREES * share * share * (3 - 2 * share);
  }

  #runMarkers(): void {
    const name = this.current;
    const info = this.#info[name];
    const time = this.#mixer.time;
    if (info?.markers !== undefined && this.onMarker !== undefined) {
      const isWrapped = time < this.#marked;
      for (const [at, marker] of info.markers) {
        const isPassed = isWrapped
          ? at > this.#marked || at <= time
          : at > this.#marked && at <= time;
        if (isPassed) {
          this.onMarker(marker, name);
        }
      }
    }
    this.#marked = time;
  }

  /** Mina z klipu, chyba że gra wybrała emocję. */
  get look(): Look {
    if (this.emotion !== undefined) {
      return this.emotion;
    }
    const info = this.#info[this.current];
    const time = this.#mixer.time;
    let look: Look = info?.emotion ?? 'Neutral';
    for (const [at, next] of info?.face ?? []) {
      if (at <= time) {
        look = next;
      }
    }
    return look;
  }

  #moveFace(dt: number, open: number): void {
    const { look } = this;
    const { mood } = this.member;
    if (this.#lens !== undefined) {
      // Klip z własną emocją ma już ustawione powieki, więc drugi raz się ich nie domyka.
      const isInClip = this.#info[this.current]?.emotion === look;
      const goal = lensOf(isInClip ? 'Neutral' : look);
      goal.glow = lensOf(look).glow;
      approach(this.#lens.shape, goal, LENS_KEYS, mood, dt);
      this.#lens.iris.emissiveIntensity = this.#lens.power * this.#lens.shape.glow;
      this.#glow = this.#lens.shape.glow;
    }
    const face = this.#face;
    if (face !== undefined && this.member.face !== undefined) {
      const goal = faceOf(this.member.face.kind, look);
      goal.gazeX -= this.gaze.eyeYaw * 0.32;
      goal.gazeY -= this.gaze.eyePitch * 0.32;
      if (look === 'Talking') {
        // Sylaby o różnej długości zamiast równego kłapania.
        const beat = Math.sin(this.#age * 13) * 0.5 + Math.sin(this.#age * 21.7 + 1) * 0.5;
        const voice = Math.max(0, beat) * (0.55 + 0.45 * Math.sin(this.#age * 2.3));
        if (this.member.face.kind === 'merchant') {
          goal.mouthOpen = 0.085 * voice;
          goal.smile = 0.5 - 0.25 * voice;
        } else {
          goal.eyeHeight *= 1 + 0.09 * voice;
        }
      }
      approach(face.shape, goal, FACE_KEYS, look === 'Talking' ? 18 : mood, dt);
      face.plugin.blink = open;
      this.#glow = face.shape.glow;
    }
    for (const { material, base } of this.#lights) {
      // Lampki oddychają prawie niezauważalnie i słabną razem z nastrojem.
      const level = (0.6 + 0.4 * this.#glow) * (1 + 0.04 * Math.sin(this.#age * 1.7));
      base.scaleToRef(level, material.emissiveColor);
    }
  }

  #turnHead(): void {
    const { yaw, pitch } = this.gaze;
    if (Math.abs(yaw) < 1e-4 && Math.abs(pitch) < 1e-4) {
      return;
    }
    for (const [name, share] of [
      ['Neck', NECK_SHARE],
      ['Head', 1 - NECK_SHARE],
    ] as const) {
      const bone = requireNode(this.nodes, name);
      Quaternion.RotationYawPitchRollToRef(yaw * share, pitch * share, 0, this.#turn);
      bone.rotationQuaternion ??= new Quaternion();
      this.#turn.multiplyToRef(bone.rotationQuaternion, bone.rotationQuaternion);
    }
  }

  /** Obiektywy Echo: powieki, przesłona i pierścień ostrości pokazują to, co inni pokazują miną. */
  #moveLenses(open: number): void {
    if (this.#lens === undefined) {
      return;
    }
    const { upper, lower, slant, iris, focus, gazeX, gazeY } = this.#lens.shape;
    const { eyeYaw, eyePitch } = this.gaze;
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      this.#rotate(`Eye_${side}`, eyePitch - gazeY * DEGREES, eyeYaw + gazeX * DEGREES, 0);
      const top = requireNode(this.nodes, `Lid_Upper_${side}`);
      const bottom = requireNode(this.nodes, `Lid_Lower_${side}`);
      // Domknięcie liczy się od bieżącego ułożenia, więc mrugnięcie zawsze dochodzi do końca.
      const topNow = angleX(top) + upper * DEGREES;
      const bottomNow = angleX(bottom) - lower * DEGREES;
      const shut = 1 - open;
      setAngle(top, topNow + (LID_SHUT - topNow) * shut, slant * sign * DEGREES);
      setAngle(bottom, bottomNow + (-LID_SHUT - bottomNow) * shut, 0);
      requireNode(this.nodes, `Iris_${side}`).scaling.scaleInPlace(iris);
      this.#rotate(`Focus_${side}`, 0, 0, focus * sign * DEGREES);
    }
  }

  #rotate(name: string, x: number, y: number, z: number): void {
    const bone = requireNode(this.nodes, name);
    Quaternion.RotationYawPitchRollToRef(y, x, z, this.#turn);
    bone.rotationQuaternion ??= new Quaternion();
    this.#turn.multiplyToRef(bone.rotationQuaternion, bone.rotationQuaternion);
  }

  #directionTo(target: Vector3): { yaw: number; pitch: number; distance: number } {
    const at = this.#point.copyFrom(this.node.position);
    const eyes = at.y + this.member.height * 0.85 * this.#size;
    const [dx, dy, dz] = [target.x - at.x, target.y - eyes, target.z - at.z];
    const distance = Math.hypot(dx, dz);
    return {
      yaw: Math.atan2(dx, dz) - this.node.rotation.y,
      pitch: -Math.atan2(dy, Math.max(distance, 0.4)),
      distance,
    };
  }

  #showProps(shown: readonly string[]): void {
    for (const mesh of this.#levels.flat()) {
      const prop = PROPS.find((name) => mesh.name.includes(`_${name}`));
      if (prop !== undefined) {
        mesh.isVisible = shown.includes(prop);
      }
    }
  }

  #createFace(base: AssetContainer): { plugin: FacePlugin; shape: FaceShape } | undefined {
    const { face } = this.member;
    const display = base.materials.find(({ name }) => name.endsWith('_Display'));
    if (face === undefined || !(display instanceof PBRMaterial)) {
      return undefined;
    }
    const shape = faceOf(face.kind, 'Neutral');
    const plugin = new FacePlugin(display, shape, face.colour, FACES[face.kind].hasLashes);
    return { plugin, shape };
  }

  /** Szkło dodaje samo odbicie, więc w kanale alfa zostaje głębia potrzebna do okluzji. */
  #prepareGlass({ materials }: AssetContainer): void {
    for (const material of materials) {
      if (material instanceof PBRMaterial && material.name.endsWith('_Glass')) {
        material.alphaMode = Constants.ALPHA_ADD;
        // Bez własnej barwy i z przygaszonym niebem, bo inaczej soczewka bieleje jak mleko.
        material.albedoColor = Color3.Black();
        material.environmentIntensity = 0.22;
        material.useRadianceOverAlpha = false;
        material.alpha = 0.5;
        material.disableDepthWrite = true;
      }
    }
  }

  #findLights({ materials }: AssetContainer): { material: PBRMaterial; base: Color3 }[] {
    const names = ['_Cyan', '_Mint', '_Amber'];
    return materials
      .filter((material) => material instanceof PBRMaterial)
      .filter(({ name }) => names.some((end) => name.endsWith(end)))
      .map((material) => ({ material, base: material.emissiveColor.clone() }));
  }
}

/** Kąt pełnego domknięcia powieki. */
const LID_SHUT = 93 * DEGREES;

const PINCH_FROM = new Vector3();
const PINCH_TO = new Vector3();
/** Odległość od stawów palców do środka trzymanego chipa, w jednostkach pliku. */
const PINCH_REACH = 0.045;

/** Czy po minięciu znaczników przedmiot jest w dłoni. */
export function holds(markers: readonly string[]): boolean {
  let isHeld = false;
  for (const marker of markers) {
    if (/_(show|take)$/.test(marker)) {
      isHeld = true;
    } else if (/_(hide|give)$/.test(marker)) {
      isHeld = false;
    }
  }
  return isHeld;
}

function isGlass({ material }: AbstractMesh): boolean {
  return material?.name.endsWith('_Glass') === true;
}

function angleX({ rotationQuaternion }: TransformNode): number {
  return rotationQuaternion === null
    ? 0
    : 2 * Math.atan2(rotationQuaternion.x, rotationQuaternion.w);
}

function setAngle(node: TransformNode, x: number, z: number): void {
  const limited = Math.max(-LID_SHUT, Math.min(LID_SHUT, x));
  node.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationYawPitchRollToRef(0, limited, z, node.rotationQuaternion);
}
