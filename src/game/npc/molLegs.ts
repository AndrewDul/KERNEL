import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { downloadEarly, parseModel, type ModelFile } from '../files.js';
import { MOL_BODY, type Body } from '../home/gestures.js';
import { updateMatrices, type StepShape } from '../legs.js';
import { requireNode, type AtmosphereSource, type Model } from '../models.js';
import { HeroLook } from '../salvage/heroMaterial.js';
import { SalvageModel } from '../salvage/salvageModel.js';

/** Nogi z jego modelu, długie z robota transportowego albo żadne, gdy Pix właśnie je wymienia. */
export type LegKind = 'old' | 'none' | 'new';

/** Odcinki nowej nogi w metrach modelu w skali 1, takie same jak w tools/salvage/mol_legs.py. */
const LONG = { thigh: 0.14, shin: 0.14 } as const;
/** O tyle wyżej jest teraz całe ciało, w metrach modelu. Tyle wynosi różnica długości nóg. */
export const LEG_GAIN = 0.138;

export interface LegGait {
  step: StepShape;
  /** Droga na dwa kroki w modelu w skali 1. */
  stride: number;
}

/** Krótkie nogi: droga ciała nad stopą, uniesienie stopy i ugięcie kolan w metrach. */
export const SHORT_GAIT: LegGait = { step: { longestStance: 0.1, lift: 0.03, crouch: 0.026 }, stride: 0.2 };
/** Na długich nogach krok jest prawie dwa razy dłuższy, a kolana pracują wyraźniej. */
export const LONG_GAIT: LegGait = { step: { longestStance: 0.19, lift: 0.055, crouch: 0.036 }, stride: 0.39 };

/** Wymiary Patcha do siadania, sięgania i trzymania po wymianie nóg. */
export const LONG_BODY: Body = {
  ...MOL_BODY,
  shoulderY: MOL_BODY.shoulderY + LEG_GAIN,
  hips: MOL_BODY.hips + LEG_GAIN,
  waist: MOL_BODY.waist + LEG_GAIN,
  seatBase: MOL_BODY.seatBase + LEG_GAIN,
  hopTime: 1,
  walkSpeed: 0.8,
};

const LEG_BONES = ['Thigh', 'Knee', 'LowerLeg', 'Ankle', 'Foot'];
/** Część nowej nogi, jej kość i kość, w której stronę biegnie. */
const PIECES = [
  { part: 'thigh', bone: 'Thigh', to: 'Knee' },
  { part: 'shin', bone: 'Knee', to: 'Ankle' },
  { part: 'foot', bone: 'Ankle', to: undefined },
] as const;

/** Siatka z trójkątami nóg i bez nich. */
interface Cut {
  mesh: Mesh;
  whole: Uint32Array;
  legless: Uint32Array;
}

/** Wczytuje nową nogę i jej materiał. Wieś używa tego samego co Kosz, ale bez katalogu odzysku. */
export async function loadLongLeg(
  scene: Scene,
  atmosphere: AtmosphereSource,
  isSmall: boolean,
): Promise<SalvageModel> {
  const look = new HeroLook(scene, 'molLegs', isSmall, atmosphere);
  const file = `salvage/molLegRig_LOD${isSmall ? '1' : '0'}.glb` as ModelFile;
  const [bytes] = await Promise.all([downloadEarly(file), look.ready]);
  const source = await parseModel(new Uint8Array(bytes), scene);
  const material = look.createMaterial('molLegs on Mol', 0) as unknown as Material;
  return new SalvageModel('molLegRig', source, material, scene);
}

/**
 * Nogi Patcha. Jego model ma jedną siatkę ze szkieletem, więc stare nogi znikają przez pominięcie
 * ich trójkątów, a nowe wiszą na tych samych kościach, które dostają dłuższe odcinki.
 */
export class MolLegs {
  readonly #model: Model;
  readonly #cuts: Cut[];
  readonly #pieces: Mesh[] = [];
  #kind: LegKind = 'old';
  #isLong = false;

  constructor(model: Model) {
    this.#model = model;
    this.#cuts = model.meshes.flatMap((mesh) => {
      const cut = mesh instanceof Mesh ? cutLegs(mesh) : undefined;
      return cut === undefined ? [] : [cut];
    });
  }

  get kind(): LegKind {
    return this.#kind;
  }

  /** Siatki nowych nóg, do cieni i świateł. */
  get meshes(): readonly AbstractMesh[] {
    return this.#pieces;
  }

  get hasLongLegs(): boolean {
    return this.#pieces.length > 0;
  }

  /** Zawiesza nowe nogi na kościach. Na razie są ukryte. */
  attach(source: SalvageModel): void {
    const { node, nodes } = this.#model;
    updateMatrices(node);
    const facing = node.absoluteRotationQuaternion.clone();
    const scale = 1 / node.absoluteScaling.y;
    for (const { part, bone: name, to } of PIECES) {
      const shape = source.nodes.get(part);
      if (shape === undefined) {
        throw new Error(`Nowa noga nie ma części ${part}.`);
      }
      for (const side of ['L', 'R']) {
        const bone = requireNode(nodes, `${name}_${side}`);
        const turn = facing.clone();
        if (to !== undefined) {
          const way = requireNode(nodes, `${to}_${side}`).getAbsolutePosition().subtract(bone.getAbsolutePosition()).normalize();
          const lean = new Quaternion();
          Quaternion.FromUnitVectorsToRef(new Vector3(0, -1, 0), way, lean);
          turn.copyFrom(lean.multiply(facing));
        }
        const rotation = Quaternion.Inverse(bone.absoluteRotationQuaternion).multiply(turn);
        for (const mesh of shape.node.getChildMeshes(true)) {
          if (!(mesh instanceof Mesh)) {
            continue;
          }
          const copy = mesh.clone(`Mol ${part} ${side}`, bone);
          copy.position.setAll(0);
          copy.rotationQuaternion = rotation.clone();
          copy.scaling.setAll(scale);
          copy.isPickable = false;
          copy.receiveShadows = true;
          copy.alwaysSelectAsActiveMesh = true;
          copy.setEnabled(false);
          this.#pieces.push(copy);
        }
      }
    }
    source.root.setEnabled(false);
  }

  /** Zwraca true, gdy zmieniła się długość kości i postać trzeba zmierzyć od nowa. */
  show(kind: LegKind): boolean {
    this.#kind = kind;
    for (const { mesh, whole, legless } of this.#cuts) {
      mesh.setIndices(kind === 'old' ? whole : legless);
    }
    for (const mesh of this.#pieces) {
      mesh.setEnabled(kind === 'new');
    }
    const isLong = kind === 'new';
    if (kind === 'none' || isLong === this.#isLong) {
      return false;
    }
    this.#isLong = isLong;
    this.#stretch(isLong);
    return true;
  }

  /** Wydłuża albo skraca kości. Ciało podnosi potem chód, żeby stopy zostały na podłodze. */
  #stretch(isLong: boolean): void {
    const { nodes } = this.#model;
    for (const side of ['L', 'R']) {
      const [knee, lower, ankle] = ['Knee', 'LowerLeg', 'Ankle'].map((name) => requireNode(nodes, `${name}_${side}`));
      if (knee === undefined || lower === undefined || ankle === undefined) {
        continue;
      }
      if (isLong) {
        this.#short.set(side, { thigh: knee.position.length(), shin: lower.position.length() + ankle.position.length() });
      }
      const short = this.#short.get(side);
      if (short !== undefined) {
        const [thigh, shin] = [LONG.thigh / short.thigh, LONG.shin / short.shin];
        knee.position.scaleInPlace(isLong ? thigh : 1 / thigh);
        lower.position.scaleInPlace(isLong ? shin : 1 / shin);
        ankle.position.scaleInPlace(isLong ? shin : 1 / shin);
      }
    }
  }

  readonly #short = new Map<string, { thigh: number; shin: number }>();
}

/** Dzieli trójkąty siatki na nogi i resztę. Każdy wierzchołek nogi należy do jednej kości. */
function cutLegs(mesh: Mesh): Cut | undefined {
  const { skeleton } = mesh;
  const bones = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
  const indices = mesh.getIndices();
  if (skeleton === null || bones === null || indices === null) {
    return undefined;
  }
  const isLeg = skeleton.bones.map(({ name }) => LEG_BONES.some((leg) => name === `${leg}_L` || name === `${leg}_R`));
  const owned = (vertex: number): boolean => isLeg[bones[vertex * 4] ?? 0] === true;
  const whole = Uint32Array.from(indices);
  const kept: number[] = [];
  for (let i = 0; i < whole.length; i += 3) {
    const [a = 0, b = 0, c = 0] = [whole[i], whole[i + 1], whole[i + 2]];
    if (!(owned(a) && owned(b) && owned(c))) {
      kept.push(a, b, c);
    }
  }
  return kept.length === whole.length ? undefined : { mesh, whole, legless: Uint32Array.from(kept) };
}

/** Węzeł, na którym stoją stopy po wymianie nóg, do testów i kadrów. */
export const footOf = (nodes: ReadonlyMap<string, TransformNode>, side: 'L' | 'R'): Vector3 =>
  requireNode(nodes, `Ankle_${side}`).getAbsolutePosition();
