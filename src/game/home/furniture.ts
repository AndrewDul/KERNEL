import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { sampleChannel, type Channel, type Clip } from '../animation/clips.js';
import type { BoxFootprint, Structure } from '../structures.js';
import type { HomeModel, Placement } from './homeLayout.js';
import type { Influence } from './roomMesh.js';

/** Bryła kolizji z modelu: węzeł w jej środku i pełne wymiary. */
interface Solid {
  node: TransformNode;
  size: readonly [number, number, number];
  /** Bryła rusza się razem z drzwiami, szufladą albo taboretem. */
  isMoving: boolean;
}

/** Bryły wyżej niż głowa Pixa nikomu nie przeszkadzają. */
const HEAD_ROOM = 1.8;
/** Cieńsze bryły, na przykład zamknięta szuflada w korpusie, nie wystają przed mebel. */
const COLLISION_PREFIX = 'COL_';

/** Trwający ruch części mebla. */
export interface Track {
  readonly clip: Clip;
  time: number;
  speed: number;
  /** Ruch czeka, bo ktoś stoi na drodze drzwi albo szuflady. */
  isBlocked: boolean;
  isDone: boolean;
}

interface Running extends Track {
  slots: readonly Slot[];
  /** Poza z chwili startu i czas łagodnego przejścia z niej do klipu. */
  from: Float32Array[];
  fade: number;
  age: number;
  isReversed: boolean;
  until: () => boolean;
}

interface Slot {
  channel: Channel;
  read: (out: Float32Array) => void;
  write: (values: Float32Array) => void;
}

export interface RunOptions {
  speed?: number;
  /** Czas przejścia z bieżącej pozy w sekundach. */
  fade?: number;
  /** Zaczyna od miejsca klipu najbliższego bieżącej pozie, na przykład od uchylonych drzwi. */
  resume?: boolean;
  /** Odtwarza klip od końca. */
  reverse?: boolean;
  /** Kończy ruch wcześniej, na przykład gdy taboret dojechał do kolan pod blatem. */
  until?: () => boolean;
}

/** Sprawdza, czy ruch części mebla z `before` do `after` wchodzi w stojącą obok postać. */
export type ObstructionTest = (before: BoxFootprint, after: BoxFootprint) => boolean;

/** Jeden mebel albo przedmiot: węzły, ruchome części, punkty kontaktu i bryły kolizji. */
export class Furniture {
  readonly id: string;
  readonly model: HomeModel;
  readonly placement: Placement;
  readonly node: TransformNode;
  readonly nodes: ReadonlyMap<string, TransformNode>;
  readonly structure: Structure;
  /** Węzeł ruszył się w tej klatce, więc trzeba odświeżyć jego kości i kolizje. */
  isDirty = true;
  /** Położeniem steruje scenka, na przykład dłoń, która niesie książkę. */
  isHeld = false;
  /** Część z bryłą kolizji właśnie się zatrzymała, więc trasy trzeba policzyć od nowa. */
  hasSettled = false;
  readonly #clips: ReadonlyMap<string, Clip>;
  readonly #influences: () => ReadonlyMap<string, Influence>;
  readonly #solids: readonly Solid[];
  readonly #running: Running[] = [];
  readonly #sample = new Float32Array(4);
  readonly #home: { parent: TransformNode | null; position: Vector3; rotation: Quaternion };

  constructor(
    placement: Placement,
    source: TransformNode,
    parent: TransformNode | null,
    scene: Scene,
    clips: ReadonlyMap<string, Clip>,
    influences: () => ReadonlyMap<string, Influence>,
  ) {
    this.id = placement.id;
    this.model = placement.model;
    this.placement = placement;
    this.#clips = clips;
    this.#influences = influences;
    const nodes = new Map<string, TransformNode>();
    this.node = copyNodes(source, parent, scene, nodes);
    this.nodes = nodes;
    this.node.name = placement.id;
    const [x, y, z] = placement.position;
    this.node.position.set(x, y, z);
    this.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), placement.yaw ?? 0);
    this.#home = {
      parent,
      position: this.node.position.clone(),
      rotation: this.node.rotationQuaternion.clone(),
    };
    this.refreshMatrices();

    const movable = new Set(
      [...clips.values()].flatMap(({ channels }) =>
        channels
          .filter(({ property }) => property !== 'influence')
          .map(({ node }) => nodes.get(node)),
      ),
    );
    this.#solids = [...nodes.values()].flatMap((node) => {
      const size = readBox(node);
      if (!node.name.startsWith(COLLISION_PREFIX) || size === undefined) {
        return [];
      }
      let isMoving = false;
      for (let up: TransformNode | null = node; up !== null; up = parentOf(up)) {
        isMoving ||= movable.has(up);
      }
      return [{ node, size, isMoving }];
    });
    const { x: centerX, z: centerZ } = this.node.getAbsolutePosition();
    this.structure = {
      x: centerX,
      z: centerZ,
      radius: 0,
      solids: [],
      floorAt: () => undefined,
    };
    this.refreshCollision();
  }

  find(name: string): TransformNode {
    const node = this.nodes.get(name);
    if (node === undefined) {
      throw new Error(`${this.model} nie ma węzła ${name}.`);
    }
    return node;
  }

  /** Bieżące położenie punktu kontaktu w metrach świata. */
  point(name: string): Vector3 {
    return this.find(name).getAbsolutePosition().clone();
  }

  /** Punkt podany w układzie mebla. */
  at(x: number, y: number, z: number): Vector3 {
    return Vector3.TransformCoordinates(new Vector3(x, y, z), this.node.getWorldMatrix());
  }

  /** Kierunek podany w układzie mebla. */
  direction(x: number, y: number, z: number): Vector3 {
    return Vector3.TransformNormal(
      new Vector3(x, y, z),
      this.node.getWorldMatrix(),
    ).normalize();
  }

  get yaw(): number {
    const forward = this.direction(0, 0, 1);
    return Math.atan2(forward.x, forward.z);
  }

  hasClip(name: string): boolean {
    return this.#clips.has(`${this.model}_${name}`);
  }

  /** Uruchamia klip z paczki. Przerywa ruch, który poruszał tymi samymi częściami. */
  run(
    name: string,
    {
      speed = 1,
      fade = 0,
      resume = false,
      reverse = false,
      until = () => false,
    }: RunOptions = {},
  ): Track {
    const clip = this.#clip(name);
    const slots = clip.channels.map((channel) => this.#slot(channel));
    for (let i = this.#running.length - 1; i >= 0; i--) {
      const other = this.#running[i];
      const isShared = other?.clip.channels.some((channel) =>
        clip.channels.some(
          ({ node, property }) => node === channel.node && property === channel.property,
        ),
      );
      if (other !== undefined && isShared === true) {
        other.isDone = true;
        this.#running.splice(i, 1);
      }
    }
    const from = slots.map((slot) => {
      const values = new Float32Array(4);
      slot.read(values);
      return values;
    });
    const track: Running = {
      clip,
      slots,
      from,
      fade,
      age: 0,
      time: resume ? closestTime(clip, from) : 0,
      speed,
      isReversed: reverse,
      until,
      isBlocked: false,
      isDone: false,
    };
    this.#running.push(track);
    return track;
  }

  /** Ustawia części od razu w ostatniej klatce klipu, na przykład po wczytaniu zapisu. */
  skipTo(name: string): void {
    this.run(name);
    const track = this.#running.at(-1);
    if (track !== undefined) {
      track.time = track.clip.duration;
      this.#show(track);
      track.isDone = true;
      this.#running.pop();
    }
    this.#moved();
  }

  /** Przestawia część ręką postaci, na przykład wysokość siedziska, a nie klipem. */
  shift(name: string, axis: 'x' | 'y' | 'z', value: number): void {
    this.find(name).position[axis] = value;
    this.#moved();
  }

  get isRunning(): boolean {
    return this.#running.length > 0;
  }

  update(dt: number, isObstructed: ObstructionTest): void {
    if (this.#running.length === 0) {
      return;
    }
    for (const track of [...this.#running]) {
      const before = { time: track.time, age: track.age };
      const boxes = this.#movingBoxes();
      track.age += dt;
      track.time = Math.min(track.clip.duration, track.time + dt * track.speed);
      this.#show(track);
      this.refreshMatrices();
      const after = this.#movingBoxes();
      track.isBlocked = after.some((box, index) => {
        const old = boxes[index];
        return old !== undefined && hasMoved(old, box) && isObstructed(old, box);
      });
      if (track.isBlocked) {
        // Drzwi zatrzymują się przed postacią i czekają na tej samej klatce, aż odejdzie.
        track.time = before.time;
        track.age = before.age;
        this.#show(track);
        this.refreshMatrices();
      } else if (
        (track.time >= track.clip.duration && track.age >= track.fade) ||
        track.until()
      ) {
        track.isDone = true;
        this.#running.splice(this.#running.indexOf(track), 1);
        this.hasSettled ||= boxes.length > 0;
      }
    }
    this.#moved();
  }

  /** Odkłada przedmiot dokładnie tam, gdzie stał na początku. */
  putBack(): void {
    this.isHeld = false;
    this.node.parent = this.#home.parent;
    this.node.position.copyFrom(this.#home.position);
    this.node.rotationQuaternion = this.#home.rotation.clone();
    this.#moved();
  }

  /** Miejsce i obrót, do których przedmiot wraca, w bieżącym położeniu mebla. */
  homePose(): { position: Vector3; rotation: Quaternion } {
    const { parent, position, rotation } = this.#home;
    if (parent === null) {
      return { position: position.clone(), rotation: rotation.clone() };
    }
    return {
      position: Vector3.TransformCoordinates(position, parent.computeWorldMatrix(true)),
      rotation: parent.absoluteRotationQuaternion.multiply(rotation).normalize(),
    };
  }

  /** Przejmuje przedmiot od mebla. Od tej chwili położenie podaje `hold`. */
  hold(position: Vector3, rotation: Quaternion): void {
    this.isHeld = true;
    this.node.parent = null;
    this.node.position.copyFrom(position);
    this.node.rotationQuaternion ??= new Quaternion();
    this.node.rotationQuaternion.copyFrom(rotation);
    this.#moved();
  }

  refreshMatrices(): void {
    refresh(this.node);
  }

  refreshCollision(): void {
    this.structure.solids = this.#solids.flatMap((solid) => {
      const box = footprint(solid);
      return box === undefined ? [] : [box];
    });
    const { x, z } = this.structure;
    this.structure.radius = Math.max(
      0,
      ...this.structure.solids.map(
        (box) => Math.hypot(box.x - x, box.z - z) + Math.hypot(box.halfX, box.halfZ),
      ),
    );
  }

  #moved(): void {
    this.refreshMatrices();
    this.isDirty = true;
    if (this.#solids.some(({ isMoving }) => isMoving)) {
      this.refreshCollision();
    }
  }

  #movingBoxes(): BoxFootprint[] {
    return this.#solids.flatMap((solid) => {
      const box = solid.isMoving ? footprint(solid) : undefined;
      return box === undefined ? [] : [box];
    });
  }

  #clip(name: string): Clip {
    const clip = this.#clips.get(`${this.model}_${name}`);
    if (clip === undefined) {
      throw new Error(`${this.model} nie ma klipu ${name}.`);
    }
    return clip;
  }

  #show({ clip, slots, time, from, fade, age, isReversed }: Running): void {
    const at = isReversed ? clip.duration - time : time;
    const share = fade <= 0 ? 1 : Math.min(1, age / fade);
    const sample = this.#sample;
    for (const [index, { channel, write }] of slots.entries()) {
      sampleChannel(channel, at, sample);
      const start = from[index];
      if (share < 1 && start !== undefined) {
        const sign = channel.size === 4 && dot(sample, start) < 0 ? -1 : 1;
        for (let i = 0; i < channel.size; i++) {
          sample[i] = (start[i] ?? 0) * (1 - share) * sign + (sample[i] ?? 0) * share;
        }
      }
      write(sample);
    }
  }

  #slot(channel: Channel): Slot {
    const { property } = channel;
    if (property === 'influence') {
      const influence = this.#influences().get(`${this.id} ${channel.node}`);
      if (influence === undefined) {
        throw new Error(`${this.id} nie ma ugięcia ${channel.node}.`);
      }
      return {
        channel,
        read: (out) => {
          out[0] = influence.influence;
        },
        write: (values) => {
          influence.influence = values[0] ?? 0;
        },
      };
    }
    const node = this.find(channel.node);
    if (property === 'rotationQuaternion') {
      const rotation = (node.rotationQuaternion ??= new Quaternion());
      return {
        channel,
        read: (out) => {
          rotation.toArray(out);
        },
        write: (values) => {
          Quaternion.FromArrayToRef(values, 0, rotation);
          rotation.normalize();
        },
      };
    }
    return {
      channel,
      read: (out) => {
        node[property].toArray(out);
      },
      write: (values) => {
        Vector3.FromArrayToRef(values, 0, node[property]);
      },
    };
  }
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum;
}

/** Chwila klipu, w której poza jest najbliższa podanej. */
function closestTime(clip: Clip, pose: readonly Float32Array[]): number {
  const steps = Math.ceil(clip.duration * 60);
  const sample = new Float32Array(4);
  let best = 0;
  let bestError = Infinity;
  for (let step = 0; step <= steps; step++) {
    const time = (step / steps) * clip.duration;
    let error = 0;
    for (const [index, channel] of clip.channels.entries()) {
      sampleChannel(channel, time, sample);
      const wanted = pose[index];
      const sign =
        channel.size === 4 && wanted !== undefined && dot(sample, wanted) < 0 ? -1 : 1;
      for (let i = 0; i < channel.size; i++) {
        error += ((sample[i] ?? 0) * sign - (wanted?.[i] ?? 0)) ** 2;
      }
    }
    // Z dwóch tak samo dobrych chwil lepsza jest późniejsza: pomija bezruch na początku klipu.
    if (error <= bestError + 1e-9) {
      bestError = Math.min(error, bestError);
      best = time;
    }
  }
  return best;
}

function parentOf(node: TransformNode): TransformNode | null {
  return node.parent instanceof TransformNode ? node.parent : null;
}

/** Kopiuje węzły modelu bez siatek. Nazwy powtarzają się między meblami, stąd osobna mapa. */
function copyNodes(
  source: TransformNode,
  parent: TransformNode | null,
  scene: Scene,
  nodes: Map<string, TransformNode>,
): TransformNode {
  const copy = new TransformNode(source.name, scene);
  copy.parent = parent;
  copy.position.copyFrom(source.position);
  copy.scaling.copyFrom(source.scaling);
  copy.rotationQuaternion =
    source.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(source.rotation);
  copy.metadata = source.metadata as unknown;
  nodes.set(source.name, copy);
  for (const child of source.getChildTransformNodes(true)) {
    // Prostsze warianty siatek („nazwa@1”) korzystają z węzła wariantu najdokładniejszego.
    if (!child.name.includes('@')) {
      copyNodes(child, copy, scene, nodes);
    }
  }
  return copy;
}

function readBox(node: TransformNode): Solid['size'] | undefined {
  const { gltf } = (node.metadata ?? {}) as { gltf?: { extras?: { box?: number[] } } };
  const box = gltf?.extras?.box;
  return box === undefined ? undefined : [box[0] ?? 0, box[1] ?? 0, box[2] ?? 0];
}

/** Obrys bryły widzianej z góry. Undefined, gdy bryła wisi nad głową postaci. */
function footprint({ node, size }: Solid): BoxFootprint | undefined {
  const { x, y, z } = node.getAbsolutePosition();
  if (y - size[1] / 2 > HEAD_ROOM) {
    return undefined;
  }
  const forward = Vector3.TransformNormal(new Vector3(0, 0, 1), node.getWorldMatrix());
  return {
    x,
    z,
    yaw: Math.atan2(forward.x, forward.z),
    halfX: size[0] / 2,
    halfZ: size[2] / 2,
  };
}

function hasMoved(a: BoxFootprint, b: BoxFootprint): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.yaw - b.yaw) > 1e-6;
}

function refresh(node: TransformNode): void {
  node.computeWorldMatrix(true);
  for (const child of node.getChildTransformNodes(true)) {
    refresh(child);
  }
}
