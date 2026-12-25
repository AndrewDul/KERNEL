import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { isNearFrame, type ViewArea } from '../view.js';
import type { Climate } from './climate.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import { sagging, Strand } from './strand.js';
import { buildPart, loadModel } from './villageGlb.js';
import type { BoatPlan, Spot } from './world.js';

const FAR_ZOOM = 26;
const ROPE = { layer: 'rope', tint: [1, 0.86, 0.66] as Spot, radius: 0.028 } as const;
const ROPE_SEGMENTS = 14;
/** Kąt, o jaki wiosła w modelu są złożone wzdłuż burt. */
const OAR_STOWED = (76 * Math.PI) / 180;
/** O tyle radianów środek ruchu rękojeści leży przed dulkami. */
const OAR_AHEAD = 0.14;

/** Łódka Patcha przy pomoście. Kołysze się na falach, a cumy poruszają się razem z nią. */
export class Boat {
  readonly plan: BoatPlan;
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #firstLod: number;
  #node: TransformNode | undefined;
  #levels: Mesh[][] = [];
  #ropes: { strand: Strand; hook: Vector3; post: Spot }[] = [];
  #shown: Mesh[] = [];
  /** Bieżące miejsce kadłuba. Należy do łódki, a nie do sektora pomostu, więc nie ginie po odpłynięciu. */
  readonly place: { x: number; z: number; yaw: number };
  /** Cumy wiszą tylko przy pomoście. Każdą odwiązuje się osobno. */
  readonly tied: [boolean, boolean] = [true, true];
  /** Przechył od skrętu i przyspieszenia, w radianach. */
  readonly lean = { roll: 0, pitch: 0 };
  /** Praca wioseł od 0, gdy leżą wzdłuż burt, do 1 i faza ruchu. */
  readonly oars = { work: 0, phase: 0 };

  constructor(scene: Scene, plan: BoatPlan, materials: VillageMaterials, firstLod: number) {
    this.#scene = scene;
    this.plan = plan;
    this.place = { x: plan.x, z: plan.z, yaw: (plan.yaw * Math.PI) / 180 };
    this.#materials = materials;
    this.#firstLod = firstLod;
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    // Łódka jest jedna na cały rozdział. Kolejne wczytanie sektora nie tworzy drugiej.
    if (sector !== '2_1' || this.#node !== undefined || this.#isLoading) {
      return undefined;
    }
    this.#isLoading = true;
    const models = await Promise.all(
      [0, 1].map((level) => loadModel(`lodka_LOD${String(Math.max(level, this.#firstLod))}`)),
    );
    const node = new TransformNode(this.plan.id, this.#scene);
    node.rotation.y = (this.plan.yaw * Math.PI) / 180;
    this.#levels = models.map((model) =>
      model.parts.map((part) => {
        const mesh = buildPart(
          `${this.plan.id}/${part.name}`,
          part,
          this.#scene,
          this.#materials.solid,
        );
        mesh.parent = node;
        mesh.position.fromArray(part.pivot);
        return mesh;
      }),
    );
    this.#ropes = this.plan.cumy.map(([hook, post], index) => ({
      hook: Vector3.FromArray(hook),
      post,
      strand: new Strand(
        `${this.plan.id}/cuma ${String(index)}`,
        this.#scene,
        this.#materials.solid,
        ROPE,
        sagging([this.plan.x, 0, this.plan.z], post, 0.2, ROPE_SEGMENTS),
        true,
      ),
    }));
    this.#node = node;
    return { dispose: () => undefined };
  };

  #isLoading = false;

  /** Wczytuje łódkę od razu, gdy zapis zastał ją z dala od pomostu. */
  async summon(): Promise<void> {
    await this.load('2_1');
  }

  get node(): TransformNode | undefined {
    return this.#node;
  }

  /** Punkt wiosła w świecie, w metrach od dulki: ujemnie na rękojeści, dodatnio w stronę pióra. `side` to 1 po lewej burcie (dodatnie x) i −1 po prawej. */
  oar(side: 1 | -1, along: number): Vector3 | undefined {
    const mesh = this.#shown.find(({ name }) => name.endsWith(side > 0 ? 'Boat_RightOar' : 'Boat_LeftOar'));
    if (mesh === undefined) {
      return undefined;
    }
    const local = new Vector3(side * along * Math.cos(OAR_STOWED), 0, along * Math.sin(OAR_STOWED));
    return Vector3.TransformCoordinates(local, mesh.computeWorldMatrix(true));
  }

  readonly casters = (): readonly AbstractMesh[] => this.#shown;

  update(climate: Climate, view: ViewArea): void {
    const { time, boat } = climate;
    const node = this.#node;
    if (node === undefined) {
      return;
    }
    const { y } = this.plan;
    const { x, z, yaw } = this.place;
    const isVisible = isNearFrame(view, { x, y, z }, 5);
    node.setEnabled(isVisible);
    for (const [index, { strand }] of this.#ropes.entries()) {
      strand.mesh.setEnabled(isVisible && this.tied[index] === true);
    }
    const level = view.halfHeight * 2 > FAR_ZOOM ? 1 : 0;
    for (const [index, meshes] of this.#levels.entries()) {
      for (const mesh of meshes) {
        mesh.setEnabled(index === level);
      }
    }
    this.#shown = isVisible ? (this.#levels[level] ?? []) : [];
    // Pasażer i ładunek czytają położenie także poza kadrem.
    // Trzy niezależne rytmy fal, więc ruch się nie powtarza.
    const calm = this.tied[0] || this.tied[1] ? 1 : 0.35;
    const sway = Math.sin(time * 0.53) * 0.09 * calm;
    node.position.set(
      x + Math.sin(time * 0.41 + 1) * 0.07 * calm,
      y + Math.sin(time * 1.07) * 0.028 + Math.sin(time * 1.73 + 2) * 0.014,
      z + sway * 0.8,
    );
    node.rotation.y = yaw + Math.sin(time * 0.37) * 0.018 * calm;
    node.rotation.x = Math.sin(time * 0.93 + 0.6) * 0.014 + this.lean.pitch;
    node.rotation.z = Math.sin(time * 1.21) * 0.03 * calm + this.lean.roll;
    const { work, phase } = this.oars;
    for (const mesh of this.#levels[level] ?? []) {
      const side = mesh.name.endsWith('Boat_LeftOar') ? 1 : mesh.name.endsWith('Boat_RightOar') ? -1 : 0;
      if (side !== 0) {
        // Pióro zanurza się na czas pociągnięcia i wraca nad wodą. Rękojeść zostaje przed wioślarzem.
        const swing = -side * work * (OAR_STOWED + OAR_AHEAD + 0.32 * Math.sin(phase));
        const dip = side * work * (0.27 + 0.17 * Math.cos(phase));
        mesh.rotationQuaternion = Quaternion.RotationAxis(Vector3.Backward(), -dip).multiply(Quaternion.RotationAxis(Vector3.Up(), swing));
      }
    }
    boat[0] = node.position.x;
    boat[1] = node.position.z;
    boat[2] = Math.cos(node.rotation.y);
    boat[3] = Math.sin(node.rotation.y);
    const matrix = node.computeWorldMatrix(true);
    if (!isVisible) {
      return;
    }
    for (const { strand, hook, post } of this.#ropes) {
      const at = Vector3.TransformCoordinates(hook, matrix);
      const slack = 0.24 - sway * 0.8 + Math.sin(time * 0.9) * 0.02;
      strand.move(sagging([at.x, at.y, at.z], post, slack, ROPE_SEGMENTS));
    }
  }
}
