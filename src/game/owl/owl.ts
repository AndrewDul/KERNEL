import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { nodesByName } from '../models.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { createSharedBody, LodSwitch } from '../sharedBody.js';
import { isInFrame, type ViewArea } from '../view.js';
import { owlTurns, type OwlPose } from './owlPose.js';

/** Wysokość sowy w metrach i najmniejsza wysokość na ekranie dla dokładniejszych wariantów. */
const HEIGHT = 0.76;
const LOD_PIXELS = [230, 70] as const;
const EYES = { calm: 1.5, warn: 3.4 } as const;

/** Żywa sowa: model na szkielecie, oczy i warianty kształtu. O ruchu decyduje `OwlFlight`. */
export class Owl {
  readonly node: TransformNode;
  readonly meshes: readonly AbstractMesh[];
  readonly #bones: ReadonlyMap<string, TransformNode>;
  readonly #lod: LodSwitch;
  readonly #paint: PBRMaterial;
  #glow = 0;
  #time = 0;

  private constructor(node: TransformNode, levels: AbstractMesh[][], paint: PBRMaterial) {
    this.node = node;
    this.meshes = levels.flat();
    this.#bones = nodesByName([node]);
    this.#lod = new LodSwitch(levels, LOD_PIXELS);
    this.#paint = paint;
  }

  static async load(library: SalvageLibrary, scene: Scene, isSmall: boolean): Promise<Owl> {
    const [look, ...files] = await Promise.all([
      library.look('owl'),
      ...(isSmall ? ([1, 2] as const) : ([0, 1, 2] as const)).map((level) => library.load('owlRig', level)),
    ]);
    const node = new TransformNode('owl', scene);
    const levels = createSharedBody(files, node);
    const paint = look.createMaterial('owl awake', 0);
    for (const mesh of levels.flat()) {
      // Babylon składa klasy materiałów z mixinów, więc reguła nie rozpoznaje dziedziczenia.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      mesh.material = paint;
    }
    return new Owl(node, levels, paint);
  }

  /** Jasność oczu od 0 (śpi) do 1. Podczas ostrzeżenia pulsują mocniej. */
  light(level: number, isWarning: boolean, dt: number): void {
    this.#time += dt;
    const pulse = isWarning ? 0.5 + 0.5 * Math.sin(this.#time * 9) : 0;
    const wanted = level * (EYES.calm + (EYES.warn - EYES.calm) * pulse);
    this.#glow += (wanted - this.#glow) * (1 - Math.exp(-14 * dt));
    const { emissiveColor } = this.#paint;
    // W ostrzeżeniu barwa przechodzi w głęboki pomarańcz.
    emissiveColor.copyFrom(isWarning ? WARN : CALM).scaleInPlace(this.#glow);
  }

  show(place: { x: number; y: number; z: number; yaw: number }, pose: OwlPose, view: ViewArea, pixelsHigh: number): void {
    const { node } = this;
    node.position.set(place.x, place.y, place.z);
    node.rotation.y = place.yaw;
    const isSeen = isInFrame(view, place, 1.6);
    this.#lod.update(isSeen ? (HEIGHT * pixelsHigh) / (view.halfHeight * 2) : undefined);
    if (!isSeen) {
      return;
    }
    for (const { bone, turn } of owlTurns(pose)) {
      const target = this.#bones.get(bone);
      if (target !== undefined) {
        (target.rotationQuaternion ??= turn.clone()).copyFrom(turn);
      }
    }
  }

  hide(): void {
    this.#lod.update(undefined);
  }
}

const CALM = new Color3(1, 1, 1);
const WARN = new Color3(1, 0.42, 0.2);
