import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { sampleChannel, takeClips, type Clip } from '../animation/clips.js';
import type { Vec2 } from '../movement.js';
import { atlasOf, visibleMeshes, type Atlas } from '../theBinModels.js';
import { isInFrame, type ViewArea } from '../view.js';
import { mergePieces } from './mergePieces.js';
import type { ScrapModel } from './scrapModels.js';
import { eventAt, sinceEvent, smooth } from './timing.js';

/** Ruchome części i ich klipy: wentylator, palec złomowanego ramienia i luźny klawisz. */
const PARTS = { Rotor: 'FanStall', Finger: 'FingerTwitch', LooseKey: 'KeySink' } as const;
type PartName = keyof typeof PARTS;

/** Z tej odległości palec zauważa Pixa. Kolejny ruch następuje najwcześniej po 45 s. */
const NEAR = 4;
const TWITCH_AGAIN = 45;

export function isMovingPart(mesh: AbstractMesh): boolean {
  // Siatka z kilkoma materiałami ma nazwę części na węźle nadrzędnym.
  return mesh.name in PARTS || (mesh.parent?.name ?? '') in PARTS;
}

/** Obrót wentylatora w stopniach: rusza o 120°, cofa się o 8° i staje do następnego razu. */
export function fanAngle(time: number, phase: number): number {
  const { elapsed, index } = eventAt(time, phase, 18, 36);
  const share = Math.min(1, elapsed / 1.4);
  const turn = 120 * smooth(share / 0.76) - 8 * smooth((share - 0.76) / 0.24);
  return (index % 45) * 112 + turn;
}

interface Copy {
  parent: Matrix;
  center: Vector3;
  phase: number;
  isNear: boolean;
  twitchedAt: number;
}

interface Part {
  name: PartName;
  mesh: Mesh;
  clip: Clip;
  rest: { position: Vector3; rotation: Quaternion };
  copies: Copy[];
  buffer: Float32Array;
}

interface Source {
  model: ScrapModel;
  container: AssetContainer | undefined;
  matrix: Matrix;
  phase: number;
}

/** Drobne ruchome części wszystkich stert. Każdy rodzaj rysuje się jednym poleceniem. */
export class MovingParts {
  readonly meshes: Mesh[];
  readonly #parts: Part[] = [];
  readonly #position = new Vector3();
  readonly #rotation = new Quaternion();
  readonly #matrix = new Matrix();
  readonly #sample = new Float32Array(4);

  constructor(
    sources: readonly Source[],
    shells: Readonly<Record<Atlas, PBRMaterial>>,
    scene: Scene,
  ) {
    const byModel = new Map<ScrapModel, Part | undefined>();
    for (const { model, container, matrix, phase } of sources) {
      if (container === undefined) {
        continue;
      }
      if (!byModel.has(model)) {
        byModel.set(model, createPart(model, container, shells[atlasOf(model)], scene));
      }
      const part = byModel.get(model);
      const node = part && container.meshes.find(({ name }) => name === part.name);
      if (part === undefined || node === undefined) {
        continue;
      }
      const parent = (node.parent?.computeWorldMatrix(true) ?? Matrix.Identity()).multiply(
        matrix,
      );
      part.copies.push({
        parent,
        center: Vector3.TransformCoordinates(part.rest.position, parent),
        phase,
        isNear: false,
        twitchedAt: -Infinity,
      });
    }
    for (const part of byModel.values()) {
      if (part !== undefined) {
        part.buffer = new Float32Array(part.copies.length * 16);
        part.mesh.thinInstanceSetBuffer('matrix', part.buffer, 16, false);
        this.#parts.push(part);
      }
    }
    this.meshes = this.#parts.map(({ mesh }) => mesh);
  }

  update(time: number, view: ViewArea, pix: Vec2): void {
    for (const part of this.#parts) {
      let count = 0;
      for (const copy of part.copies) {
        const isNear = Math.hypot(copy.center.x - pix.x, copy.center.z - pix.z) < NEAR;
        if (isNear && !copy.isNear && time - copy.twitchedAt >= TWITCH_AGAIN) {
          copy.twitchedAt = time;
        }
        copy.isNear = isNear;
        if (isInFrame(view, copy.center, 0.5)) {
          this.#pose(part, copy, time);
          this.#matrix.multiplyToArray(copy.parent, part.buffer, count * 16);
          count++;
        }
      }
      part.mesh.thinInstanceCount = count;
      part.mesh.setEnabled(count > 0);
      if (count > 0) {
        part.mesh.thinInstanceBufferUpdated('matrix');
      }
    }
  }

  /** Ustawia w `#matrix` położenie części względem jej rodzica. */
  #pose({ name, clip, rest }: Part, { phase, twitchedAt }: Copy, time: number): void {
    this.#position.copyFrom(rest.position);
    this.#rotation.copyFrom(rest.rotation);
    if (name === 'Rotor') {
      const angle = (fanAngle(time, phase) * Math.PI) / 180;
      Quaternion.RotationAxisToRef(Vector3.Forward(), angle, this.#rotation);
    } else {
      const since = name === 'Finger' ? time - twitchedAt : sinceEvent(time, phase, 30, 60);
      const at = Math.min(clip.duration, since);
      for (const channel of clip.channels) {
        sampleChannel(channel, at, this.#sample);
        if (channel.property === 'position') {
          this.#position.fromArray(this.#sample);
        } else if (channel.property === 'rotationQuaternion') {
          Quaternion.FromArrayToRef(this.#sample, 0, this.#rotation);
          this.#rotation.normalize();
        }
      }
    }
    Matrix.ComposeToRef(Vector3.OneReadOnly, this.#rotation, this.#position, this.#matrix);
  }
}

function createPart(
  model: ScrapModel,
  container: AssetContainer,
  material: PBRMaterial,
  scene: Scene,
): Part | undefined {
  const mesh = visibleMeshes(container).find(isMovingPart);
  if (mesh === undefined) {
    return undefined;
  }
  const name = mesh.name as PartName;
  const clip = takeClips(container).get(PARTS[name]);
  if (clip === undefined) {
    throw new Error(`Model ${model} nie ma klipu ${PARTS[name]}.`);
  }
  const merged = mergePieces(
    `${model} ${name}`,
    [{ mesh, matrix: Matrix.Identity() }],
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    material,
    scene,
  );
  merged.alwaysSelectAsActiveMesh = true;
  return {
    name,
    mesh: merged,
    clip,
    rest: {
      position: mesh.position.clone(),
      rotation: mesh.rotationQuaternion?.clone() ?? Quaternion.Identity(),
    },
    copies: [],
    buffer: new Float32Array(),
  };
}
