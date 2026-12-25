import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import { CHARACTER_GROUP, type Character } from './character.js';
import { SurfacePlugin } from './surfaceMaterial.js';
import { newBody, PAINTS, variantOf, type BodySlot, type BodyState } from './village/life/bodyState.js';
import { parseModel, type ModelPart, type VillageModel } from './village/modelFile.js';
import { fetchVillage, unpack } from './village/worldFile.js';

/** Kości, których blacha znika po wymianie części. Dłonie, stopy, twarz i wtyczka zostają zawsze. */
const BONES: Readonly<Record<BodySlot, readonly string[]>> = {
  head: ['Head', 'Antenna'],
  torso: ['Torso'],
  arms: ['UpperArm_L', 'UpperArm_R', 'Elbow_L', 'Elbow_R', 'Forearm_L', 'Forearm_R'],
  legs: ['Thigh_L', 'Thigh_R', 'Knee_L', 'Knee_R', 'LowerLeg_L', 'LowerLeg_R'],
};
/** Wizjer i oczy to twarz Pixa. Nowa głowa ma na nie otwór. */
const FACE = ['Visor', 'Eyes'];
/** Która część modelu wisi na której kości. */
const HANGS: Readonly<Record<string, string>> = {
  cialo_glowa: 'Head', cialo_tulow: 'Torso',
  cialo_ramie_L: 'UpperArm_L', cialo_ramie_R: 'UpperArm_R', cialo_przedramie_L: 'Elbow_L', cialo_przedramie_R: 'Elbow_R',
  cialo_udo_L: 'Thigh_L', cialo_udo_R: 'Thigh_R', cialo_lydka_L: 'Knee_L', cialo_lydka_R: 'Knee_R',
};
const PARTS: Readonly<Partial<Record<string, readonly string[]>>> = {
  headScout: ['cialo_glowa'], torsoCargo: ['cialo_tulow'],
  armsGrip: ['cialo_ramie_L', 'cialo_ramie_R', 'cialo_przedramie_L', 'cialo_przedramie_R'],
  legsTrail: ['cialo_udo_L', 'cialo_udo_R', 'cialo_lydka_L', 'cialo_lydka_R'],
};
/** Średnie barwy warstw z tools/village/icons.py. Metal ma warstwy 7 i 21, a światło 16. */
const LAYER: Readonly<Record<number, readonly [number, number, number]>> = { 7: [0.62, 0.6, 0.58], 21: [0.9, 0.9, 0.9] };
type Look = 'shell' | 'metal' | 'glow';
const lookOf = (layer: number): Look => (layer === 16 ? 'glow' : layer === 7 || layer === 21 ? 'metal' : 'shell');

/** Długości nóg w jednostkach pliku: od biodra do kostki. */
const LEG = 0.262;

let file: Promise<VillageModel> | undefined;
const loadParts = (): Promise<VillageModel> => (file ??= fetchVillage('modele/cialo_LOD0.glb.gz').then(unpack).then(parseModel));

/**
 * Ciało Pixa złożone z wymiennych części. Zatwierdzony model zostaje w pamięci bez zmian: znikają
 * tylko trójkąty zdjętej części, a nowa wisi na tej samej kości, więc klipy i chwyty działają dalej.
 */
export class PixBody {
  readonly #pix: Character;
  readonly #scene: Scene;
  readonly #materials: Readonly<Record<Look, PBRMaterial>>;
  readonly #indices = new Map<Mesh, { all: number[]; bone: Uint8Array }>();
  readonly #names: readonly string[];
  readonly #rest = new Map<string, number>();
  readonly #paint = new Map<PBRMaterial, Color3>();
  #hung: Mesh[] = [];
  #shown: BodyState = newBody();
  #turn = 0;

  constructor(pix: Character, scene: Scene, atmosphere: () => Atmosphere | undefined) {
    this.#pix = pix;
    this.#scene = scene;
    const make = (look: Look): PBRMaterial => {
      const material = new PBRMaterial(`Pix ${look}`, scene);
      material.metallic = look === 'metal' ? 0.9 : 0;
      material.roughness = look === 'metal' ? 0.32 : 0.34;
      if (look === 'glow') {
        material.emissiveColor = new Color3(0.05, 0.75, 0.85);
        material.emissiveIntensity = 1.6;
      }
      new SurfacePlugin(material, 'character', atmosphere);
      material.stencil.enabled = true;
      const [first] = pix.meshes;
      if (first?.material !== null && first?.material !== undefined) {
        const { func, funcRef, opStencilDepthPass } = first.material.stencil;
        Object.assign(material.stencil, { func, funcRef, opStencilDepthPass });
      }
      return material;
    };
    this.#materials = { shell: make('shell'), metal: make('metal'), glow: make('glow') };
    const skeleton = pix.meshes.find((mesh) => mesh.skeleton !== null)?.skeleton;
    this.#names = skeleton?.bones.map(({ name }) => name) ?? [];
    for (const mesh of pix.meshes) {
      const { material } = mesh;
      if (material instanceof PBRMaterial && ['Ivory', 'Violet'].includes(material.name)) {
        this.#paint.set(material, material.albedoColor.clone());
      }
    }
    for (const bone of ['Knee_L', 'Knee_R', 'Ankle_L', 'Ankle_R', 'Elbow_L', 'Elbow_R', 'Wrist_L', 'Wrist_R']) {
      this.#rest.set(bone, pix.find(bone)?.position.y ?? 0);
    }
  }

  get state(): BodyState {
    return { ...this.#shown };
  }

  /** O ile metrów Pix jest wyższy od fabrycznego. */
  get rise(): number {
    return this.#pix.rise * 2;
  }

  /** Zakłada części i lakier. Podgląd i zatwierdzony stan używają tej samej drogi. */
  async apply(body: BodyState): Promise<void> {
    const turn = ++this.#turn;
    const wanted = (['head', 'torso', 'arms', 'legs'] as const).flatMap((slot) => PARTS[variantOf(body, slot).id] ?? []);
    const model = wanted.length > 0 ? await loadParts() : undefined;
    // Szybkie przełączanie podglądu: liczy się tylko ostatni wybór.
    if (turn !== this.#turn || this.#scene.isDisposed) {
      return;
    }
    // Stare części znikają w tej samej klatce, w której pojawiają się nowe.
    for (const mesh of this.#hung) {
      mesh.dispose();
      const index = this.#pix.meshes.indexOf(mesh);
      if (index >= 0) {
        this.#pix.meshes.splice(index, 1);
      }
    }
    this.#hung = wanted.flatMap((name) => {
      const part = model?.parts.find((other) => other.name === name);
      return part === undefined ? [] : this.#hang(name, part);
    });
    this.#pix.meshes.push(...this.#hung);
    this.#shown = { ...body };
    this.#hide(body);
    this.#stretch(body);
    this.#colour(body);
  }

  #hang(name: string, part: ModelPart): Mesh[] {
    const bone = this.#pix.find(HANGS[name] ?? '');
    const codes = part.codes ?? new Uint16Array(0);
    const meshes: Mesh[] = [];
    for (const look of ['shell', 'metal', 'glow'] as const) {
      const indices: number[] = [];
      for (let i = 0; i < part.indices.length; i += 3) {
        const a = part.indices[i] ?? 0;
        if (lookOf((codes[a * 2] ?? 0) & 31) === look) {
          indices.push(a, part.indices[i + 1] ?? 0, part.indices[i + 2] ?? 0);
        }
      }
      if (indices.length === 0 || bone === undefined) {
        continue;
      }
      const count = part.positions.length / 3;
      const colors = new Float32Array(count * 4);
      const normals = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const base = LAYER[(codes[i * 2] ?? 0) & 31] ?? [1, 1, 1];
        for (let k = 0; k < 3; k++) {
          const tint = (part.tints[i * 4 + k] ?? 0) / 127.5;
          colors[i * 4 + k] = look === 'glow' ? 1 : tint * tint * (base[k] ?? 1);
          normals[i * 3 + k] = (part.normals[i * 4 + k] ?? 0) / 127;
        }
        colors[i * 4 + 3] = 1;
      }
      const data = new VertexData();
      data.positions = part.positions;
      data.normals = normals;
      data.colors = colors;
      data.indices = indices;
      const mesh = new Mesh(`Pix ${name} ${look}`, this.#scene);
      data.applyToMesh(mesh);
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      mesh.material = this.#materials[look];
      mesh.parent = bone;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.renderingGroupId = CHARACTER_GROUP;
      mesh.alwaysSelectAsActiveMesh = true;
      meshes.push(mesh);
    }
    return meshes;
  }

  /** Wycina trójkąty zdjętych części z siatek ze szkieletem. */
  #hide(body: BodyState): void {
    const hidden = new Set((['head', 'torso', 'arms', 'legs'] as const).filter((slot) => PARTS[variantOf(body, slot).id] !== undefined).flatMap((slot) => BONES[slot]));
    for (const mesh of this.#pix.meshes) {
      if (!(mesh instanceof Mesh) || this.#hung.includes(mesh)) {
        continue;
      }
      const known = this.#indices.get(mesh) ?? this.#read(mesh);
      if (known === undefined) {
        continue;
      }
      this.#indices.set(mesh, known);
      const keepsFace = FACE.includes(mesh.material?.name ?? '');
      const kept: number[] = [];
      for (let i = 0; i < known.all.length; i += 3) {
        const a = known.all[i] ?? 0;
        const bone = this.#names[known.bone[a] ?? 0] ?? '';
        if (keepsFace || !hidden.has(bone)) {
          kept.push(a, known.all[i + 1] ?? 0, known.all[i + 2] ?? 0);
        }
      }
      mesh.isVisible = kept.length > 0;
      if (kept.length > 0) {
        mesh.setIndices(kept);
      }
    }
  }

  #read(mesh: Mesh): { all: number[]; bone: Uint8Array } | undefined {
    const all = mesh.getIndices();
    const joints = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
    const weights = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
    if (all === null || joints === null || weights === null) {
      return undefined;
    }
    const bone = new Uint8Array(joints.length / 4);
    for (let i = 0; i < bone.length; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) {
        if ((weights[i * 4 + k] ?? 0) > (weights[i * 4 + best] ?? 0)) {
          best = k;
        }
      }
      bone[i] = joints[i * 4 + best] ?? 0;
    }
    return { all: Array.from(all), bone };
  }

  /** Dłuższe kończyny: rosną odległości między stawami, a same blachy się nie rozciągają. */
  #stretch(body: BodyState): void {
    const legs = variantOf(body, 'legs').length;
    const arms = variantOf(body, 'arms').length;
    const joints = [...this.#rest].flatMap(([bone, rest]) => {
      const node = this.#pix.find(bone);
      return node === undefined ? [] : [{ node, y: rest * (bone.startsWith('Knee') || bone.startsWith('Ankle') ? legs : arms) }];
    });
    for (const { node, y } of joints) {
      node.position.y = y;
    }
    this.#pix.joints = legs === 1 && arms === 1 ? [] : joints;
    this.#pix.refit((legs - 1) * LEG, legs);
  }

  #colour(body: BodyState): void {
    const paint = PAINTS.find(({ id }) => id === body.paint) ?? PAINTS[0];
    for (const [material, base] of this.#paint) {
      const [r, g, b] = material.name === 'Ivory' ? paint.shell : paint.accent;
      material.albedoColor.set(base.r * r, base.g * g, base.b * b);
    }
    const [r, g, b] = paint.shell;
    this.#materials.shell.albedoColor.set(r, g, b);
  }
}
