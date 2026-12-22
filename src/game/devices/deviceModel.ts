import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { MorphTarget } from '@babylonjs/core/Morph/morphTarget.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { morphKey, sampleChannel, takeClips, type ClipLibrary } from '../animation/clips.js';
import type { AtmosphereSource } from '../models.js';
import { mergePieces, type Piece } from '../scrap/mergePieces.js';
import { LEVEL_LIMITS } from '../scrap/scrapField.js';
import { LodSwitch } from '../sharedBody.js';
import { SurfacePlugin } from '../surfaceMaterial.js';
import {
  atlasOf,
  createMaterial,
  visibleMeshes,
  type QuestModel,
  type TheBinModels,
} from '../theBinModels.js';
import type { DeviceModel } from './devices.config.js';

/** Oczy znikają, gdy kalkulator myśli, więc są osobnymi częściami także bez klipu. */
const SEPARATE = ['Eye_L', 'Eye_R'];

type BodyModel = DeviceModel | QuestModel | 'Chip';

/** Wczytany raz model i jego klipy. Wszystkie kopie korzystają z tych samych danych. */
export class DeviceSource {
  readonly model: BodyModel;
  readonly levels: readonly AssetContainer[];
  readonly clips: ClipLibrary;

  constructor(model: BodyModel, { shapes }: TheBinModels) {
    const levels = shapes.get(model);
    const [first] = levels ?? [];
    if (levels === undefined || first === undefined) {
      throw new Error(`Brakuje modelu ${model}.`);
    }
    this.model = model;
    this.levels = levels;
    this.clips = takeClips(first);
  }

  /** Punkt oznaczony w pliku, na przykład wylot chipu, w układzie urządzenia. */
  point(name: string): Vector3 {
    const node = this.levels[0]?.transformNodes.find((other) => other.name === name);
    if (node === undefined) {
      throw new Error(`Model ${this.model} nie ma punktu ${name}.`);
    }
    node.computeWorldMatrix(true);
    return node.getAbsolutePosition().clone();
  }
}

/**
 * Jedno urządzenie na mapie. Nieruchome części są sklejone, a ruchome mają własne węzły,
 * więc każda kopia porusza się i świeci niezależnie od pozostałych.
 */
export class DeviceBody {
  readonly node: TransformNode;
  readonly meshes: readonly Mesh[];
  /** Najprostszy wariant. Wystarcza do sprawdzania wysokości pod kursorem i trasą lotu. */
  readonly surfaces: readonly Mesh[];
  readonly #clips: ClipLibrary;
  readonly #parts = new Map<string, TransformNode>();
  readonly #materials = new Map<string, PBRMaterial>();
  readonly #morphs = new Map<string, MorphTarget[]>();
  readonly #lod: LodSwitch;
  readonly #sample = new Float32Array(4);

  constructor(
    name: string,
    { model, levels, clips }: DeviceSource,
    { shells, print }: TheBinModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
  ) {
    this.#clips = clips;
    this.node = new TransformNode(name, scene);
    const shell = shells[atlasOf(model)];
    const moving = new Set(SEPARATE);
    for (const { channels } of clips.values()) {
      for (const { node, property } of channels) {
        if (property !== 'influence') {
          moving.add(node);
        }
      }
    }
    const materialOf = (mesh: AbstractMesh): PBRMaterial => {
      const source = mesh.material;
      if (source === null) {
        throw new Error(`Siatka ${mesh.name} nie ma materiału.`);
      }
      // Obudowy mają materiał wspólny ze stertami. Lampy i ekrany potrzebują własnego.
      if (source.name === 'Shell') {
        return shell;
      }
      let material = this.#materials.get(source.name);
      if (material === undefined) {
        material = createMaterial(`${name} ${source.name}`, source, shell);
        if (source.name === 'Print') {
          material.albedoTexture = print;
        }
        // Wtyczka rejestruje się w materiale sama.
        new SurfacePlugin(material, 'scrap', atmosphere);
        this.#materials.set(source.name, material);
      }
      return material;
    };
    const drawn = levels.map((container) => {
      const groups = new Map<string, { parent: TransformNode; pieces: Piece[] }>();
      const own: Mesh[] = [];
      for (const mesh of visibleMeshes(container)) {
        const owner = findOwner(mesh, moving);
        const parent = owner === undefined ? this.node : this.#copyPart(owner);
        if (mesh instanceof Mesh && mesh.morphTargetManager !== null) {
          own.push(this.#copySoft(mesh, parent, materialOf(mesh)));
          continue;
        }
        const world = mesh.computeWorldMatrix(true);
        const matrix =
          owner === undefined
            ? world.clone()
            : world.multiply(Matrix.Invert(owner.computeWorldMatrix(true)));
        const key = `${owner?.name ?? ''} ${mesh.material?.name ?? ''}`;
        const group = groups.get(key) ?? { parent, pieces: [] };
        group.pieces.push({ mesh, matrix });
        groups.set(key, group);
      }
      for (const [key, { parent, pieces }] of groups) {
        const [first] = pieces;
        if (first !== undefined) {
          // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
          // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
          const merged = mergePieces(`${name} ${key}`, pieces, materialOf(first.mesh), scene);
          merged.parent = parent;
          own.push(merged);
        }
      }
      for (const mesh of own) {
        // O rysowaniu decyduje gra, bo zakres siatki nie uwzględnia ruchu części.
        mesh.alwaysSelectAsActiveMesh = true;
      }
      return own;
    });
    this.meshes = drawn.flat();
    this.surfaces = drawn.at(-1) ?? [];
    this.#lod = new LodSwitch(drawn, LEVEL_LIMITS);
  }

  /** Własny materiał urządzenia, na przykład `Eyes` albo `WeakLamp`. */
  material(name: string): PBRMaterial {
    const material = this.#materials.get(name);
    if (material === undefined) {
      throw new Error(`${this.node.name} nie ma materiału ${name}.`);
    }
    return material;
  }

  /** Jasność świecenia materiału od 0 do 1. */
  light(name: string, level: number): void {
    this.material(name).emissiveColor.set(level, level, level);
  }

  part(name: string): TransformNode {
    const part = this.#parts.get(name);
    if (part === undefined) {
      throw new Error(`${this.node.name} nie ma części ${name}.`);
    }
    return part;
  }

  /** Bez gęstości obrazu urządzenie jest poza kadrem i się nie rysuje. */
  show(pixelsPerMetre: number | undefined): void {
    this.#lod.update(pixelsPerMetre);
  }

  /** Ustawia części w chwili `time` klipu. Czas poza klipem daje jego początek albo koniec. */
  pose(name: string, time: number): void {
    const clip = this.#clips.get(name);
    if (clip === undefined) {
      throw new Error(`${this.node.name} nie ma klipu ${name}.`);
    }
    const at = Math.max(0, Math.min(clip.duration, time));
    const sample = this.#sample;
    for (const channel of clip.channels) {
      sampleChannel(channel, at, sample);
      if (channel.property === 'influence') {
        for (const target of this.#morphs.get(channel.node) ?? []) {
          target.influence = sample[0] ?? 0;
        }
        continue;
      }
      const part = this.part(channel.node);
      if (channel.property === 'rotationQuaternion') {
        const rotation = (part.rotationQuaternion ??= new Quaternion());
        Quaternion.FromArrayToRef(sample, 0, rotation);
        rotation.normalize();
      } else {
        Vector3.FromArrayToRef(sample, 0, part[channel.property]);
      }
    }
  }

  #copyPart(source: TransformNode): TransformNode {
    let part = this.#parts.get(source.name);
    if (part === undefined) {
      part = new TransformNode(source.name, this.node.getScene());
      part.parent = this.node;
      part.position.copyFrom(source.position);
      part.scaling.copyFrom(source.scaling);
      part.rotationQuaternion = source.rotationQuaternion?.clone() ?? Quaternion.Identity();
      this.#parts.set(source.name, part);
    }
    return part;
  }

  /** Papier się ugina, więc nie da się go skleić z resztą. */
  #copySoft(source: Mesh, parent: TransformNode, material: PBRMaterial): Mesh {
    const mesh = source.clone(source.name, parent);
    mesh.position.setAll(0);
    mesh.rotationQuaternion = Quaternion.Identity();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    const manager = mesh.morphTargetManager;
    for (let index = 0; index < (manager?.numTargets ?? 0); index++) {
      const target = manager?.getTarget(index);
      if (target !== undefined) {
        const key = morphKey(source.name, index);
        this.#morphs.set(key, [...(this.#morphs.get(key) ?? []), target]);
      }
    }
    return mesh;
  }
}

function findOwner(mesh: AbstractMesh, names: ReadonlySet<string>): TransformNode | undefined {
  for (let node: Node | null = mesh; node !== null; node = node.parent) {
    if (node instanceof TransformNode && names.has(node.name)) {
      return node;
    }
  }
  return undefined;
}
