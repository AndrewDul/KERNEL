import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { BodyPoser, createBodyPose, isNeutral } from '../animation/bodyPose.js';
import { Legs, updateMatrices, type FloorHeight } from '../legs.js';
import { requireNode } from '../models.js';
import { SHORT_GAIT, type LegGait } from './molLegs.js';

const BLEND_RATE = 7;

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

interface Joint {
  node: TransformNode;
  rest: Quaternion;
  /** Obrót rodzica w pozie spoczynkowej. Pozwala zadawać ruch w osiach ciała. */
  frame: Quaternion;
  inverse: Quaternion;
}

/**
 * Ruch Patcha. Jego paczka zawiera szkielet, ale nie ma ani jednego klipu, więc chód
 * i odpoczynek powstają tutaj: kołysanie tułowia, wymach ramion, rozglądanie się i kroki
 * postawione na podłodze przez ten sam mechanizm, którego używa Pix.
 */
export class MolGait {
  readonly #root: TransformNode;
  readonly #cog: TransformNode;
  readonly #cogRest: Vector3;
  /** Pion w układzie kości, na której wiszą biodra. */
  readonly #up: Vector3;
  readonly #torso: Joint;
  readonly #neck: Joint;
  readonly #head: Joint;
  readonly #arms: readonly [Joint, Joint];
  readonly #elbows: readonly [Joint, Joint];
  readonly #legJoints: Joint[];
  readonly #legs: Legs;
  readonly #poser: BodyPoser;
  /** Ułożenie nakładane na chód i odpoczynek podczas pracy przy biurku. */
  readonly pose = createBodyPose();
  #isPosed = false;
  #phase = 0;
  #weight = 0;
  #rate = 1;
  #time = 0;
  #look = 0;
  #turn = 0;
  readonly #size: number;
  #shape: LegGait = SHORT_GAIT;

  /** `size` to skala modelu ustawiona na `root`. */
  constructor(root: TransformNode, nodes: ReadonlyMap<string, TransformNode>, size = 1) {
    this.#root = root;
    this.#size = size;
    updateMatrices(root);
    const facing = Quaternion.Inverse(root.absoluteRotationQuaternion);
    const joint = (name: string): Joint => {
      const node = requireNode(nodes, name);
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      const parent = node.parent as TransformNode;
      const frame = facing.multiply(parent.absoluteRotationQuaternion).normalize();
      return {
        node,
        rest: node.rotationQuaternion.clone(),
        frame,
        inverse: Quaternion.Inverse(frame),
      };
    };
    this.#cog = requireNode(nodes, 'COG');
    this.#cogRest = this.#cog.position.clone();
    // W pliku pionem kości nad biodrami jest oś Z, a nie Y.
    const above = this.#cog.parent as TransformNode;
    this.#up = Vector3.Up().applyRotationQuaternion(
      Quaternion.Inverse(above.absoluteRotationQuaternion).multiply(root.absoluteRotationQuaternion),
    );
    this.#torso = joint('Torso');
    this.#neck = joint('Neck');
    this.#head = joint('Head');
    this.#arms = [joint('UpperArm_L'), joint('UpperArm_R')];
    this.#elbows = [joint('Elbow_L'), joint('Elbow_R')];
    this.#legJoints = ['Thigh', 'Knee', 'Ankle'].flatMap((name) => [
      joint(`${name}_L`),
      joint(`${name}_R`),
    ]);
    const soles = new Map<string, TransformNode>();
    for (const side of ['L', 'R']) {
      // Model nie ma punktu podeszwy, więc powstaje na podłodze dokładnie pod kostką.
      const ankle = requireNode(nodes, `Ankle_${side}`);
      const sole = new TransformNode(`Sole_${side}`, root.getScene());
      sole.parent = ankle;
      const under = ankle.getAbsolutePosition().clone();
      under.y = root.getAbsolutePosition().y;
      sole.setAbsolutePosition(under);
      soles.set(`Socket_Foot_${side}`, sole);
    }
    this.#legs = new Legs((name) => soles.get(name) ?? requireNode(nodes, name), this.#shape.step, size);
    this.#poser = new BodyPoser(root, nodes);
  }

  /** `turning` to prędkość obrotu w rad/s. Przy obrocie w miejscu Patch też przestępuje. */
  advance(dt: number, speed: number, turning: number): void {
    this.#time += dt;
    const size = this.#size;
    const pace = Math.max(speed, Math.min(0.16 * size, Math.abs(turning) * 0.1 * size));
    const wanted = Math.min(1, pace / (0.12 * size));
    this.#weight += (wanted - this.#weight) * (1 - Math.exp(-BLEND_RATE * dt));
    this.#rate = Math.max(0.9, pace / (this.#shape.stride * size));
    this.#phase = (this.#phase + dt * this.#rate) % 1;
    this.#turn += (turning - this.#turn) * (1 - Math.exp(-6 * dt));
    // Rozglądanie: suma dwóch powolnych fal nie powtarza się w zauważalnym rytmie.
    const glance = Math.sin(this.#time * 0.43) + 0.6 * Math.sin(this.#time * 0.97 + 1.3);
    this.#look = glance * 0.32 * (1 - this.#weight) + this.#turn * 0.14;
  }

  /** Wywoływać, gdy Patch wraca do kadru, żeby stopy nie sięgały do dawnego miejsca. */
  reset(): void {
    this.#legs.reset();
  }

  /**
   * Patch dostał nogi innej długości. Kości są już dłuższe, a ciało wyżej, więc trzeba od nowa
   * zmierzyć nogi i zapamiętać wysokość bioder. Tempo kroków wynika z prędkości i długości nóg,
   * więc stopy się nie ślizgają.
   */
  refit(shape: LegGait, rise: number): void {
    if (this.#isPosed) {
      this.#poser.restore();
      this.#isPosed = false;
    }
    this.#shape = shape;
    this.#legs.shape = shape.step;
    this.#cogRest.addInPlace(this.#up.scale(rise));
    this.#cog.position.copyFrom(this.#cogRest);
    for (const { node, rest } of this.#legJoints) {
      node.rotationQuaternion?.copyFrom(rest);
    }
    updateMatrices(this.#root);
    this.#poser.measure();
    this.reset();
  }

  /** Zapisuje pozę. Wywoływać po ustawieniu położenia modelu w tej klatce. */
  apply(velocityX: number, velocityZ: number, floorAt: FloorHeight): void {
    if (this.#isPosed) {
      this.#poser.restore();
      this.#isPosed = false;
    }
    const w = this.#weight;
    const step = this.#phase * 2 * Math.PI;
    const breath = Math.sin(this.#time * 1.7);
    this.#cog.position.copyFrom(this.#cogRest);
    const rise = -this.#legs.crouch(w) + Math.cos(step * 2) * 0.006 * w + breath * 0.0025 * (1 - w);
    this.#cog.position.addInPlace(this.#up.scale(rise));
    for (const { node, rest } of this.#legJoints) {
      node.rotationQuaternion?.copyFrom(rest);
    }
    // Ciężar przechodzi na stopę, która właśnie stoi: lewa w pierwszej połowie cyklu.
    const sway = Math.sin(step);
    pose(this.#torso, [
      [Z, -sway * 0.06 * w],
      [Y, Math.cos(step) * 0.07 * w],
      [X, 0.05 * w + breath * 0.008],
    ]);
    pose(this.#neck, [[Y, this.#look * 0.4]]);
    pose(this.#head, [
      [Y, this.#look * 0.6 - Math.cos(step) * 0.05 * w],
      [Z, sway * 0.04 * w],
      [X, Math.sin(this.#time * 0.61) * 0.05 * (1 - w)],
    ]);
    for (const [index, side] of [1, -1].entries()) {
      const swing = Math.cos(step) * side;
      const arm = this.#arms[index];
      const elbow = this.#elbows[index];
      if (arm !== undefined && elbow !== undefined) {
        // Ręka idzie przeciwnie do nogi po tej samej stronie.
        pose(arm, [[X, swing * 0.34 * w + breath * 0.02]]);
        pose(elbow, [[X, (Math.max(0, -swing) * -0.3 - 0.08) * w]]);
      }
    }
    updateMatrices(this.#root);
    this.#legs.solve(
      {
        phase: this.#phase,
        rate: this.#rate,
        weight: w,
        velocityX,
        velocityZ,
      },
      floorAt,
    );
    if (!isNeutral(this.pose)) {
      this.#poser.apply(this.pose);
      this.#isPosed = true;
    }
  }
}

/** Obraca staw względem pozy spoczynkowej kolejno wokół podanych osi ciała. */
function pose(joint: Joint, turns: readonly (readonly [Vector3, number])[]): void {
  let turn = Quaternion.Identity();
  for (const [axis, angle] of turns) {
    turn = Quaternion.RotationAxis(axis, angle).multiplyInPlace(turn);
  }
  joint.node.rotationQuaternion = joint.inverse
    .multiply(turn)
    .multiplyInPlace(joint.frame)
    .multiplyInPlace(joint.rest);
}
