import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import { Legs, updateMatrices, type FloorHeight } from './legs.js';
import { SurfacePlugin } from './surfaceMaterial.js';

const BLEND_RATE = 11;
/** Postacie rysują się po mapie, dzięki czemu widać ich zarys za zwałami. */
export const CHARACTER_GROUP = 1;

/** Tempo klipu Walk (powtórzenia na sekundę) przy danej prędkości w m/s. */
function strideRate(speed: number): number {
  return 1.1 + 0.75 * speed;
}

/** Model postaci na własnym węźle: przód +Z, początek między stopami. */
export class Character {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly #body: TransformNode;
  readonly #idle: AnimationGroup | undefined;
  readonly #walk: AnimationGroup | undefined;
  readonly #legs: Legs | undefined;
  #walkWeight = 0;
  #rate = 1;

  constructor(
    name: string,
    container: AssetContainer,
    scene: Scene,
    atmosphere: () => Atmosphere | undefined,
  ) {
    this.node = new TransformNode(name, scene);
    this.#body = new TransformNode(`${name} body`, scene);
    this.#body.parent = this.node;
    for (const material of container.materials) {
      if (material instanceof PBRMaterial) {
        // Wtyczka rejestruje się w materiale sama.
        new SurfacePlugin(material, 'character', atmosphere);
      }
    }
    container.addAllToScene();
    for (const root of container.rootNodes) {
      root.parent = this.#body;
    }
    this.meshes = container.meshes.filter((mesh) => mesh.getTotalVertices() > 0);
    for (const mesh of this.meshes) {
      mesh.isPickable = false;
      // Zakres siatki ze szkieletem nie uwzględnia ruchu, a postaci na scenie jest mało.
      mesh.alwaysSelectAsActiveMesh = true;
    }
    addSilhouette(this.meshes, scene);
    for (const group of container.animationGroups) {
      group.stop();
    }
    this.#idle = container.animationGroups.find((group) => group.name === 'Idle');
    this.#walk = container.animationGroups.find((group) => group.name === 'Walk');
    this.#idle?.start(true);
    this.#walk?.start(true);
    this.#idle?.setWeightForAllAnimatables(1);
    this.#walk?.setWeightForAllAnimatables(0);
    if (this.#walk !== undefined) {
      const nodes = new Map(container.transformNodes.map((node) => [node.name, node]));
      this.#legs = new Legs((bone) => {
        const node = nodes.get(bone);
        if (node === undefined) {
          throw new Error(`Model ${name} nie ma kości ${bone}.`);
        }
        return node;
      });
    }
  }

  /** Miesza Idle i Walk zależnie od faktycznej prędkości. Wywoływać przed animacją sceny. */
  animate(speed: number, dt: number): void {
    if (this.#idle === undefined || this.#walk === undefined) {
      return;
    }
    const wanted = Math.min(1, speed / 0.45);
    this.#walkWeight += (wanted - this.#walkWeight) * (1 - Math.exp(-BLEND_RATE * dt));
    this.#walk.setWeightForAllAnimatables(this.#walkWeight);
    this.#idle.setWeightForAllAnimatables(1 - this.#walkWeight);
    this.#rate = strideRate(speed);
    this.#walk.speedRatio = this.#rate;
    this.#body.position.y = -(this.#legs?.crouch(this.#walkWeight) ?? 0);
  }

  /** Stawia stopy na podłodze. Wywoływać po animacji sceny, a przed rysowaniem. */
  placeFeet(velocityX: number, velocityZ: number, floorHeight: FloorHeight): void {
    const walk = this.#walk;
    const frame = walk?.animatables[0]?.masterFrame;
    if (walk === undefined || frame === undefined) {
      return;
    }
    updateMatrices(this.node);
    this.#legs?.solve(
      {
        phase: (frame - walk.from) / (walk.to - walk.from),
        rate: this.#rate,
        weight: this.#walkWeight,
        velocityX,
        velocityZ,
      },
      floorHeight,
    );
  }
}

/**
 * Pokazuje zarys postaci schowanej za nasypem. Kopia siatek rysuje się tylko tam, gdzie coś ją
 * zasłania (odwrócony test głębi), a szablon pomija piksele widocznej postaci.
 */
function addSilhouette(meshes: readonly AbstractMesh[], scene: Scene): void {
  const material = new PBRMaterial('silhouette', scene);
  material.unlit = true;
  material.albedoColor = new Color3(0.01, 0.16, 0.24);
  material.alpha = 0.6;
  // Dodawanie zostawia w kanale alfa głębię mapy potrzebną do okluzji otoczenia.
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.depthFunction = Constants.GREATER;
  // Każdy piksel zarysu rysuje się raz, bo po narysowaniu dostaje wartość 1.
  material.stencil.enabled = true;
  material.stencil.func = Constants.NOTEQUAL;
  material.stencil.funcRef = 1;
  material.stencil.opStencilDepthPass = Constants.REPLACE;

  // Druga grupa rysuje się po całej mapie i korzysta z jej głębi.
  scene.setRenderingAutoClearDepthStencil(CHARACTER_GROUP, false);
  for (const mesh of meshes) {
    mesh.renderingGroupId = CHARACTER_GROUP;
    if (mesh.material !== null) {
      mesh.material.stencil.enabled = true;
      mesh.material.stencil.func = Constants.ALWAYS;
      mesh.material.stencil.funcRef = 1;
      mesh.material.stencil.opStencilDepthPass = Constants.REPLACE;
    }
    const copy = mesh.clone(`${mesh.name}_silhouette`, mesh.parent);
    if (copy instanceof Mesh) {
      copy.skeleton = mesh.skeleton;
      // Babylon składa klasy materiałów z mixinów, więc reguła nie rozpoznaje dziedziczenia.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      copy.material = material;
      copy.isPickable = false;
      copy.alwaysSelectAsActiveMesh = true;
    }
  }
}
