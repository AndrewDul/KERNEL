import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ArmSwing } from './animation/armSwing.js';
import { BodyPoser, createBodyPose, isNeutral } from './animation/bodyPose.js';
import { PixParts } from './animation/pixParts.js';
import { canReach } from './animation/tail.js';
import type { Atmosphere } from './atmosphere.js';
import { DEPTH_RANGE } from './cameraRig.js';
import { Legs, PIX_RUN_STEP, PIX_STEP, updateMatrices, type FloorHeight } from './legs.js';
import { WALK_SPEED } from './movement.js';
import { SurfacePlugin } from './surfaceMaterial.js';

const BLEND_RATE = 11;
const SILHOUETTE = [0.01, 0.16, 0.24] as const;
/** Najmniejsze kroki 24-bitowej głębi na metr przy zakresie kamery z cameraRig.ts. */
const DEPTH_UNITS = 2 ** 24 / DEPTH_RANGE;
/** Postacie rysują się po mapie, dzięki czemu widać ich zarys za zwałami. */
export const CHARACTER_GROUP = 1;

/**
 * Tempo klipu Walk (powtórzenia na sekundę) przy danej prędkości w m/s. Większa postać
 * stawia dłuższe kroki, więc przy tej samej prędkości przebiera nogami wolniej.
 */
export function strideRate(speed: number, size: number): number {
  return Math.min(FASTEST_STRIDE, 1.1 + (0.75 * speed) / size);
}

const FASTEST_STRIDE = 2.9;
/** Pochylenie tułowia w pełnym biegu w radianach i podskok ciała w metrach. */
const RUN_LEAN = 0.2;
const RUN_BOUNCE = 0.022;

/** Model postaci na własnym węźle: przód +Z, początek między stopami, skala `size`. */
export class Character {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly #body: TransformNode;
  readonly #idle: AnimationGroup | undefined;
  readonly #walk: AnimationGroup | undefined;
  readonly #legs: Legs | undefined;
  readonly #poser: BodyPoser | undefined;
  /** Głowa, ręce i nogi, które można odłączyć od ciała. */
  readonly parts: PixParts | undefined;
  readonly #arms: ArmSwing | undefined;
  readonly #silhouette: readonly Mesh[];
  readonly #silhouettePaint: PBRMaterial;
  readonly #size: number;
  /** Ułożenie nakładane na klipy podczas interakcji, na przykład przy biurku. */
  readonly pose = createBodyPose();
  #isPosed = false;
  /** Podniesienie bioder przy dłuższych nogach, w jednostkach modelu, i mnożnik kroku. */
  rise = 0;
  #step = 1;
  /** Odległości stawów po wymianie kończyn. Klipy co klatkę wpisują fabryczne, więc wracają po nich. */
  joints: readonly { node: TransformNode; y: number }[] = [];
  #runWeight = 0;
  #walkWeight = 0;
  #rate = 1;

  constructor(
    name: string,
    container: AssetContainer,
    scene: Scene,
    atmosphere: () => Atmosphere | undefined,
    size = 1,
  ) {
    this.#size = size;
    this.node = new TransformNode(name, scene);
    this.node.scaling.setAll(size);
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
    const { copies, material } = addSilhouette(this.meshes, scene);
    this.#silhouette = copies;
    this.#silhouettePaint = material;
    for (const group of container.animationGroups) {
      group.stop();
    }
    this.#idle = container.animationGroups.find((group) => group.name === 'Idle');
    this.#walk = container.animationGroups.find((group) => group.name === 'Walk');
    const nodes = new Map(container.transformNodes.map((node) => [node.name, node]));
    // Ręce zapamiętują spoczynkową pozę, zanim ruszą klipy.
    this.#arms = this.#walk === undefined ? undefined : new ArmSwing(nodes);
    this.#idle?.start(true);
    this.#walk?.start(true);
    this.#idle?.setWeightForAllAnimatables(1);
    this.#walk?.setWeightForAllAnimatables(0);
    if (this.#walk !== undefined) {
      this.#legs = new Legs(
        (bone) => {
          const node = nodes.get(bone);
          if (node === undefined) {
            throw new Error(`Model ${name} nie ma kości ${bone}.`);
          }
          return node;
        },
        PIX_STEP,
        size,
      );
      this.#poser = new BodyPoser(this.node, nodes);
      this.parts = new PixParts(nodes, this.meshes);
    }
  }

  /** Nowe nogi: inna wysokość bioder i dłuższy krok. */
  refit(rise: number, step: number): void {
    this.rise = rise;
    this.#step = step;
    this.#body.position.y = rise;
    updateMatrices(this.node);
    this.#poser?.measure();
  }

  /** Czy przewód sięga z obecnej postawy do podanego miejsca wtyczki. */
  canPlugReach(point: Vector3): boolean {
    const tail = this.#poser?.tail;
    return tail !== undefined && canReach(tail.base, point, tail.lengths);
  }

  /** Zarys za zasłoną. Przy meblach zbędny, bo prześwitywałby przez krzesło i blat. */
  set hasSilhouette(isShown: boolean) {
    for (const mesh of this.#silhouette) {
      mesh.isVisible = isShown;
    }
  }

  /**
   * Jasność zarysu względem kosza. W letnim słońcu ciemnoniebieski zarys ginie na dachu, więc
   * wieś go wzmacnia. `clearance` to metry, o które zasłona musi być bliżej kamery: źdźbła
   * i pobliskie gałązki nie rysują wtedy zarysu na nogach.
   */
  setSilhouette(glow: number, clearance = 0): void {
    const [r, g, b] = SILHOUETTE;
    this.#silhouettePaint.albedoColor.set(r * glow, g * glow, b * glow);
    this.#silhouettePaint.zOffsetUnits = -clearance * DEPTH_UNITS;
  }

  /** Węzeł szkieletu, na przykład wtyczka na końcu przewodu. */
  find(name: string): TransformNode | undefined {
    return this.#body.getDescendants(false).find((node) => node.name === name) as
      TransformNode | undefined;
  }

  /** Miesza Idle i Walk zależnie od faktycznej prędkości. Wywoływać przed animacją sceny. */
  animate(speed: number, dt: number): void {
    if (this.#idle === undefined || this.#walk === undefined) {
      return;
    }
    const wanted = Math.min(1, speed / (0.45 * this.#size));
    this.#walkWeight += (wanted - this.#walkWeight) * (1 - Math.exp(-BLEND_RATE * dt));
    this.#walk.setWeightForAllAnimatables(this.#walkWeight);
    this.#idle.setWeightForAllAnimatables(1 - this.#walkWeight);
    this.#rate = strideRate(speed, this.#size);
    this.#walk.speedRatio = this.#rate;
    const run = Math.max(0, Math.min(1, (speed - WALK_SPEED - 0.2) / 0.9));
    this.#runWeight += (run - this.#runWeight) * (1 - Math.exp(-BLEND_RATE * dt));
    if (this.#legs !== undefined) {
      const part = (from: number, to: number): number => from + (to - from) * this.#runWeight;
      this.#legs.shape = {
        longestStance: part(PIX_STEP.longestStance, PIX_RUN_STEP.longestStance) * this.#step,
        lift: part(PIX_STEP.lift, PIX_RUN_STEP.lift),
        crouch: part(PIX_STEP.crouch, PIX_RUN_STEP.crouch),
      };
    }
    this.#body.position.y = this.rise - (this.#legs?.crouch(this.#walkWeight) ?? 0) + this.#bounce();
    this.#body.rotation.x = RUN_LEAN * this.#runWeight;
    this.parts?.restore();
    if (this.#isPosed) {
      this.#poser?.restore();
      this.#isPosed = false;
    }
  }

  /** W biegu ciało unosi się między krokami, dwa razy na cykl. */
  #bounce(): number {
    return RUN_BOUNCE * this.#runWeight * (1 - Math.cos(this.#phase * 4 * Math.PI));
  }

  get #phase(): number {
    const walk = this.#walk;
    const frame = walk?.animatables[0]?.masterFrame;
    return walk === undefined || frame === undefined
      ? 0
      : (frame - walk.from) / (walk.to - walk.from);
  }

  /** Stawia stopy na podłodze i nakłada pozę. Wywoływać po animacji sceny, a przed rysowaniem. */
  placeFeet(velocityX: number, velocityZ: number, floorHeight: FloorHeight): void {
    if (this.#legs === undefined) {
      return;
    }
    for (const { node, y } of this.joints) {
      node.position.y = y;
    }
    updateMatrices(this.node);
    this.#legs.solve(
      {
        phase: this.#phase,
        rate: this.#rate,
        weight: this.#walkWeight,
        velocityX,
        velocityZ,
      },
      floorHeight,
    );
    this.#arms?.apply(
      this.#phase,
      this.#walkWeight,
      this.#runWeight,
      this.node.getDirection(Vector3.Right()).normalize(),
    );
    if (!isNeutral(this.pose)) {
      this.#poser?.apply(this.pose);
      this.#isPosed = true;
    }
    this.parts?.apply();
  }
}

/**
 * Pokazuje zarys postaci schowanej za nasypem. Kopia siatek rysuje się tylko tam, gdzie coś ją
 * zasłania (odwrócony test głębi), a szablon pomija piksele widocznej postaci.
 */
function addSilhouette(
  meshes: readonly AbstractMesh[],
  scene: Scene,
): { copies: Mesh[]; material: PBRMaterial } {
  const copies: Mesh[] = [];
  const material = new PBRMaterial('silhouette', scene);
  material.unlit = true;
  material.albedoColor = new Color3(...SILHOUETTE);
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
      copies.push(copy);
    }
  }
  return { copies, material };
}
