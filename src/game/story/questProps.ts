import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { CASE_BITS } from '../bits/bits.js';
import { CHIP_THICKNESS, ChipHeaps, type ChipPose } from '../bits/chipHeap.js';
import { DeviceBody, DeviceSource } from '../devices/deviceModel.js';
import { GAME_SCALE } from '../gameScale.js';
import type { AtmosphereSource } from '../models.js';
import type { NavGrid } from '../navGrid.js';
import type { BoxFootprint } from '../structures.js';
import type { QuestModel, TheBinModels } from '../theBinModels.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { PLACES } from './places.js';
import type { StoryState } from './state.js';

/** Połowy boków walizki. Uchwyt jest niski i Pix może nad nim stać. */
const CASE = { halfX: 0.6, halfZ: 0.4 };
/** Pix staje przed walizką, po stronie gniazda, żeby jej nie zasłaniać. */
const CASE_APPROACH = { side: 0.4, front: 1.28 };
/** Lot zdobyczy do Pixa: czas w sekundach, wysokość łuku i odstęp między rzeczami. */
const FLIGHT = { time: 0.75, arc: 0.7, gap: 0.16, target: 0.5 * GAME_SCALE.pix };
/** Garść ze sterty i trzy stosy w walizce. */
const HANDFUL = 12;
const STACK = { count: 3, gap: 0.15, scale: 0.82 };
/** Tyle metrów wtyczki wchodzi do gniazda i tyle ma ona od środka pendrive'a. */
const PLUG = { depth: 0.045, length: 0.176, height: 0.036 };
const OPEN_TIME = 1.1;

interface Prop {
  body: DeviceBody;
  isShown: boolean;
}

interface Flight {
  node: TransformNode;
  from: Vector3;
  to: () => Vector3;
  wait: number;
  time: number;
  scale: number;
  onEnd: () => void;
}

/** Bryła walizki na podłodze, taka sama w grze i w testach. */
export function caseFootprint(): BoxFootprint {
  return { ...PLACES.suitcase, ...CASE };
}

export function caseApproach(): { x: number; z: number; yaw: number } {
  const { x, z, yaw } = PLACES.suitcase;
  const { side, front } = CASE_APPROACH;
  const spot = {
    x: x + Math.sin(yaw) * front + Math.cos(yaw) * side,
    z: z + Math.cos(yaw) * front - Math.sin(yaw) * side,
  };
  return { ...spot, yaw: Math.atan2(x - spot.x, z - spot.z) };
}

export function addCaseCollision(grid: NavGrid): void {
  const solid = caseFootprint();
  grid.addStructure({
    x: solid.x,
    z: solid.z,
    radius: Math.hypot(solid.halfX, solid.halfZ),
    solids: [solid],
    floorAt: () => undefined,
  });
}

/** Rzeczy z misji drukarki: kartki, pendrive, walizka i to, co Pix z niej wyjmuje. */
export class QuestProps {
  readonly meshes: readonly AbstractMesh[];
  /** Walizka w najprostszym wariancie, potrzebna do klikania. */
  readonly surfaces: readonly AbstractMesh[];
  readonly sheets: readonly TransformNode[];
  readonly #sheets: readonly Prop[];
  readonly #pendrive: Prop;
  readonly #heapCell: Prop;
  readonly #ssd: Prop;
  readonly #caseCell: Prop;
  readonly #case: Prop;
  readonly #chips: ChipHeaps;
  readonly #heapBits: TransformNode;
  readonly #caseBits: TransformNode;
  readonly #port: Vector3;
  #flights: Flight[] = [];
  #time = 0;
  #openTime: number | undefined;

  constructor(
    models: TheBinModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    state: StoryState,
  ) {
    const sources = new Map<QuestModel, DeviceSource>();
    const sourceOf = (model: QuestModel): DeviceSource => {
      const source = sources.get(model) ?? new DeviceSource(model, models);
      sources.set(model, source);
      return source;
    };
    const create = (name: string, model: QuestModel, isShown = false): Prop => ({
      body: new DeviceBody(name, sourceOf(model), models, scene, atmosphere),
      isShown,
    });
    const floor = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;

    this.#sheets = PLACES.sheets.map(({ x, z, yaw }, index) => {
      const sheet = create(
        `Printer sheet ${String(index + 1)}`,
        'Quest_Sheet',
        !state.sheetsTaken.includes(index),
      );
      sheet.body.node.position.set(x, floor(x, z), z);
      sheet.body.node.rotation.y = yaw;
      return sheet;
    });
    this.sheets = this.#sheets.map(({ body }) => body.node);

    const { x, z, yaw } = PLACES.suitcase;
    this.#case = create('Locked suitcase', 'Quest_Case', true);
    const { node } = this.#case.body;
    node.position.set(x, floor(x, z), z);
    node.rotation.y = yaw;
    node.computeWorldMatrix(true);
    const point = (name: string): Vector3 => sourceOf('Quest_Case').point(name);
    this.#port = point('Port');
    this.#ssd = create('SSD', 'Quest_SSD');
    this.#caseCell = create('Suitcase battery', 'Quest_Cell');
    for (const [prop, slot, turn] of [
      [this.#ssd, 'SlotDisk', 0],
      [this.#caseCell, 'SlotCell', Math.PI / 2],
    ] as const) {
      prop.body.node.parent = node;
      prop.body.node.position.copyFrom(point(slot));
      prop.body.node.rotation.y = turn;
    }
    this.#caseCell.body.node.position.y -= 0.075;
    this.#pendrive = create('Pendrive', 'Quest_Pendrive');
    this.#heapCell = create('Heap battery', 'Quest_Cell');

    this.#chips = new ChipHeaps(models, scene, atmosphere);
    this.#chips.glow(0.9);
    const heapBits = this.#chips.create('Heap bits', handful());
    const caseBits = this.#chips.create('Suitcase bits', stacks());
    this.#heapBits = heapBits.node;
    this.#caseBits = caseBits.node;
    this.#caseBits.parent = node;
    this.#caseBits.position.copyFrom(point('SlotBits'));
    this.#caseBits.scaling.setAll(STACK.scale);
    this.#heapBits.setEnabled(false);

    this.#light(state.caseOpen);
    this.#case.body.pose('Open', state.caseOpen ? OPEN_TIME : 0);
    this.#fill(state.caseOpen && !state.caseEmptied);
    this.meshes = [
      ...this.#all.flatMap(({ body }) => body.meshes),
      ...heapBits.meshes,
      ...caseBits.meshes,
    ];
    this.surfaces = this.#case.body.surfaces;
  }

  get #all(): readonly Prop[] {
    return [
      ...this.#sheets,
      this.#pendrive,
      this.#heapCell,
      this.#ssd,
      this.#caseCell,
      this.#case,
    ];
  }

  /** Środek walizki i gniazdo na pendrive w świecie. */
  get casePoint(): Vector3 {
    return this.#case.body.node.position.add(new Vector3(0, 0.25, 0));
  }

  get portPoint(): Vector3 {
    return Vector3.TransformCoordinates(this.#port, this.#case.body.node.getWorldMatrix());
  }

  takeSheet(index: number): void {
    const sheet = this.#sheets[index];
    if (sheet !== undefined) {
      sheet.isShown = false;
    }
  }

  /** Pendrive wchodzi do gniazda walizki albo z niego znika. */
  plug(isIn: boolean): void {
    const { body } = this.#pendrive;
    const outside = this.#port.add(
      new Vector3(0, -PLUG.height, PLUG.length - PLUG.depth),
    );
    body.node.parent = isIn ? this.#case.body.node : null;
    body.node.position.copyFrom(outside);
    body.node.rotation.set(0, Math.PI, 0);
    body.node.scaling.setAll(1);
    this.#pendrive.isShown = isIn;
  }

  /** PIN przyjęty: wyświetlacz zmienia kolor na zielony. */
  accept(): void {
    this.#light(true);
  }

  /** Podnosi wieko. Od tej chwili widać zawartość. */
  openCase(): void {
    this.#openTime = 0;
    this.#fill(true);
  }

  /** Zdobycz ze sterty wylatuje do Pixa. */
  async lootHeap(from: Vector3, to: () => Vector3): Promise<void> {
    this.#pendrive.body.node.parent = null;
    this.#pendrive.isShown = true;
    this.#heapCell.isShown = true;
    this.#heapBits.setEnabled(true);
    await Promise.all([
      this.#fly(this.#heapBits, from, to, 0),
      this.#fly(this.#heapCell.body.node, from, to, 1),
      this.#fly(this.#pendrive.body.node, from, to, 2),
    ]);
    this.#pendrive.isShown = false;
    this.#heapCell.isShown = false;
  }

  async lootCase(to: () => Vector3): Promise<void> {
    const nodes = [this.#caseBits, this.#caseCell.body.node, this.#ssd.body.node];
    await Promise.all(
      nodes.map((node, index) => {
        // Rzecz wychodzi z walizki, więc dalej leci już w układzie świata.
        const from = node.getAbsolutePosition().clone();
        node.setParent(null);
        return this.#fly(node, from, to, index);
      }),
    );
    this.#fill(false);
  }

  update(dt: number, view: ViewArea, pixelsHigh: number): void {
    this.#time += dt;
    if (this.#openTime !== undefined) {
      this.#openTime += dt;
      this.#case.body.pose('Open', this.#openTime);
      if (this.#openTime >= OPEN_TIME) {
        this.#openTime = undefined;
      }
    }
    const pulse = 0.72 + 0.28 * Math.sin(this.#time * 2.4);
    this.#chips.glow(pulse);
    const flights = this.#flights;
    this.#flights = flights.filter((flight) => !advance(flight, dt));
    for (const { body, isShown } of this.#all) {
      const isVisible = isShown && isNearFrame(view, body.node.getAbsolutePosition(), 1);
      body.show(isVisible ? pixelsHigh / (view.halfHeight * 2) : undefined);
    }
  }

  #fill(isFull: boolean): void {
    this.#ssd.isShown = isFull;
    this.#caseCell.isShown = isFull;
    this.#caseBits.setEnabled(isFull);
  }

  /** Kreski i czerwona dioda albo PIN i zielona dioda. Druga para gaśnie do czerni. */
  #light(isOpen: boolean): void {
    for (const [name, isOn] of [
      ['Locked', !isOpen],
      ['Unlocked', isOpen],
    ] as const) {
      const material = this.#case.body.material(name);
      const level = isOn ? 1 : 0;
      material.albedoColor.set(level, level, level);
      material.emissiveColor.set(level, level, level);
    }
  }

  #fly(node: TransformNode, from: Vector3, to: () => Vector3, order: number): Promise<void> {
    return new Promise((resolve) => {
      node.position.copyFrom(from);
      const flight: Flight = {
        node,
        from: from.clone(),
        to,
        wait: order * FLIGHT.gap,
        time: 0,
        scale: node.scaling.x,
        onEnd: () => {
          node.setEnabled(false);
          resolve();
        },
      };
      this.#flights.push(flight);
    });
  }
}

/** Przesuwa lecącą rzecz. Zwraca true, gdy doleciała do Pixa. */
function advance(flight: Flight, dt: number): boolean {
  flight.wait -= dt;
  if (flight.wait > 0) {
    return false;
  }
  flight.time += dt;
  const share = Math.min(1, flight.time / FLIGHT.time);
  const target = flight.to();
  const ease = share * share * (3 - 2 * share);
  Vector3.LerpToRef(flight.from, target, ease, flight.node.position);
  flight.node.position.y += FLIGHT.arc * Math.sin(Math.PI * share);
  flight.node.scaling.setAll(flight.scale * (1 - 0.8 * Math.max(0, share * 2 - 1)));
  if (share < 1) {
    return false;
  }
  flight.onEnd();
  return true;
}

/** Luźna garść chipów, która wypada ze sterty. */
function handful(): ChipPose[] {
  return Array.from({ length: HANDFUL }, (_, index) => {
    const angle = index * 2.4;
    const distance = 0.12 * Math.sqrt(index);
    return {
      position: new Vector3(
        distance * Math.sin(angle),
        0.05 * (index % 4),
        distance * Math.cos(angle),
      ),
      rotation: Quaternion.RotationYawPitchRoll(angle, 0.5 * Math.sin(angle), 0.3),
    };
  });
}

/** Równe stosy w walizce. Jeden chip to jeden bit. */
function stacks(): ChipPose[] {
  return Array.from({ length: CASE_BITS }, (_, index) => {
    const column = index % STACK.count;
    const layer = Math.floor(index / STACK.count);
    return {
      position: new Vector3(
        0,
        (layer + 0.5) * CHIP_THICKNESS,
        ((column - (STACK.count - 1) / 2) * STACK.gap) / STACK.scale,
      ),
      rotation: Quaternion.FromRotationMatrix(Matrix.RotationY(((column + layer) % 4) * (Math.PI / 2))),
    };
  });
}

