import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import '@babylonjs/core/Rendering/outlineRenderer.js';
import { during, ease, type Script } from '../animation/script.js';
import type { Side } from '../animation/bodyPose.js';
import { cue, type SoundCue } from '../audioEvents.js';
import { toolGrip, toolPose, type BenchSet } from '../home/benchScripts.js';
import {
  before,
  facing,
  fitHands,
  blendStance,
  lookAt,
  orient,
  reach,
  readStance,
  release,
  type Actor,
  type Grip,
  type ItemPose,
  type Stance,
} from '../home/gestures.js';
import type { ItemId } from '../items/defs.js';
import type { ItemStore } from '../items/store.js';
import type { StepKind, Tool } from './graphs.js';
import { isFitted, type LooseItem, type SalvageLibrary } from './library.js';
import type { ModelNode, SalvageModel } from './salvageModel.js';
import { movedTool, placeAt, PropTool, toPlace, type HandTool, type StageTools, type WorkPlace } from './workPlace.js';
import { workSteps, type WorkStep } from './work.js';

/** Szersze części Pix trzyma obiema dłońmi. */
const TWO_HANDS = 0.17;
const SCREW_LIFT = 0.03;
/** Szersza połowa części nie mieści się na tacce. */
const PILE_WIDTH = 0.27;
/** Miejsca na zdjęte śruby w przegródkach tacki. */
const SCREW_PITCH = 0.02;
/** Otwierany wierzch małego urządzenia podnosi się na tę wysokość nad blat, żeby dłoń dosięgła. */
const RAISED_TOP = 0.24;
/** Wysokości obrotowej podstawki: niska pod duży sprzęt i wysoka pod mały. */
const STANDS = { turntable: 0.03, turntableTall: 0.15 } as const;
/** Tak daleko w bok od osi ciała sięga dłoń, zanim Pix się przesunie: na zewnątrz i do środka. */
const SIDEWAYS = { out: 0.36, in: -0.16 } as const;
/** Prędkość przesuwania się w bok w m/s. */
const SLIDE_SPEED = 1.3;
/** Najwygodniejsze miejsce pracy prawej dłoni, które kamera widzi obok głowy Pixa. */
const WORK_SPOT = { x: 0.1, z: 0.52 } as const;
/** Największy bok urządzenia, które mieści się przed Pixem także po obrocie o ćwierć. */
const QUARTER_TURN = 0.38;

const CUES: Readonly<Record<StepKind, SoundCue>> = {
  screw: 'step.screw',
  bolt: 'step.bolt',
  plug: 'step.plug',
  latch: 'step.latch',
  solder: 'step.solder',
  cover: 'step.cover',
  part: 'step.part',
};

export interface StageOptions {
  actor: Actor;
  place: WorkPlace;
  /** Narzędzia Patcha ze stołu. Poza domem Pix ma własny przenośny zestaw. */
  set?: BenchSet;
  library: SalvageLibrary;
  store: ItemStore;
  uid: string;
  register: (meshes: readonly AbstractMesh[]) => void;
  smoke: (from: Vector3 | undefined) => void;
}

/** Urządzenie w miejscu pracy razem z tacką, narzędziami i ruchami dłoni przy każdej części. */
export class WorkStage {
  readonly model: SalvageModel;
  readonly uid: string;
  readonly def: ItemId;
  readonly #options: StageOptions;
  readonly #place: WorkPlace;
  readonly #props: readonly LooseItem[];
  readonly #tools: StageTools;
  /** Części na tacce: ścieżka kroku i numer miejsca. */
  readonly #slots = new Map<string, number>();
  /** Osłony i szerokie części leżą na stosie za tacką, bo na niej by się nie zmieściły. */
  readonly #pile: string[] = [];
  readonly #half: Vector3;
  /** Wysokość spodu urządzenia nad blatem. */
  readonly #rise: number;
  /** Elementy, które leżą poza urządzeniem i nie obracają się razem z nim. */
  readonly #isAway = new Set<string>();
  readonly #tray: { x: number; z: number };
  /** Ćwierćobroty urządzenia na podstawce. */
  #quarter = 0;
  #held: HandTool | undefined;
  /** Dokąd przesuwa się ciało w bok. */
  #bodyGoal: number;
  readonly #bodyHome: number;

  private constructor(options: StageOptions, model: SalvageModel, props: Record<'tray' | 'wrench' | 'driver' | 'stand', LooseItem | undefined>, crates: readonly LooseItem[]) {
    const { place, set, uid, store } = options;
    this.#options = options;
    this.#place = place;
    this.model = model;
    this.uid = uid;
    const def = store.all[uid]?.def;
    if (def === undefined) {
      throw new Error('W miejscu pracy nie ma urządzenia.');
    }
    this.def = def;
    this.#bodyHome = place.body.x;
    this.#bodyGoal = place.body.x;
    this.#half = sizeOf(model);
    this.#rise = place.fixed !== undefined ? 0 : riseFor(this.#half);
    model.root.rotationQuaternion = Quaternion.Identity();
    this.#setTurn(0);
    // Narzędzia po prawej, tacka po lewej. Oba odsuwają się przed szerokim sprzętem.
    const side = this.#canQuarter ? Math.max(this.#half.x, this.#half.z) : this.#half.x;
    const middle = this.#centerX;
    const first = place.toolsAt ?? { x: middle + Math.max(0.27, side + 0.07), z: 0.46 };
    const toolAt = (index: number) => (): ItemPose => ({
      position: this.#at(first.x + index * 0.075, place.top, first.z),
      rotation: Quaternion.RotationAxis(Vector3.Up(), place.yaw + Math.PI),
    });
    this.#tray = place.tray ?? { x: middle - Math.max(0.27, side + 0.04) - 0.23, z: 0.45 };
    this.#props = [...Object.values(props).filter((item) => item !== undefined), ...crates];
    for (const [index, crate] of crates.entries()) {
      const { x = 0, z = 0, yaw = 0 } = place.tables?.[index] ?? {};
      this.#lay(crate, this.#at(x, 0, z));
      crate.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), place.yaw + yaw);
    }
    if (props.tray !== undefined) {
      this.#lay(props.tray, this.#at(this.#tray.x, place.top, this.#tray.z));
    }
    if (props.stand !== undefined) {
      this.#lay(props.stand, this.#at(middle, place.top, this.#centerZ(0)));
    }
    this.#stand = props.stand;
    this.#tools = {
      ...(set === undefined
        ? props.driver === undefined
          ? {}
          : { screwdriver: new PropTool(props.driver, toolAt(0)) }
        : { screwdriver: movedTool(set.screwdriver, toolAt(0)), iron: movedTool(set.iron, toolAt(1)) }),
      ...(props.wrench === undefined ? {} : { wrench: new PropTool(props.wrench, toolAt(set === undefined ? 1 : 2)) }),
    };
    for (const { piece } of Object.values(this.#tools)) {
      piece.putBack();
    }
    this.apply();
  }

  readonly #stand: LooseItem | undefined;

  static async create(options: StageOptions): Promise<WorkStage> {
    const { library, store, uid, register, place, set } = options;
    const def = store.all[uid]?.def;
    if (def === undefined) {
      throw new Error('W miejscu pracy nie ma urządzenia.');
    }
    const model = await library.work(def);
    const rise = riseFor(sizeOf(model));
    const crates = Promise.all((place.tables ?? []).map(() => library.prop('crate')));
    const [tray, wrench, driver, stand] = await Promise.all([
      library.prop('tray'),
      library.prop('wrench'),
      set === undefined ? library.prop('driver') : undefined,
      place.fixed === undefined ? library.prop(rise > STANDS.turntable ? 'turntableTall' : 'turntable') : undefined,
    ]);
    const stage = new WorkStage(options, model, { tray, wrench, driver, stand }, await crates);
    register([...model.meshes, ...stage.#props.map(({ mesh }) => mesh)]);
    return stage;
  }

  /** Połowy wymiarów urządzenia. */
  get half(): Vector3 {
    return this.#half;
  }

  get place(): WorkPlace {
    return this.#place;
  }

  /** Wysokość otwieranego wierzchu urządzenia nad blatem. */
  get workHeight(): number {
    return this.#rise + 2 * this.#half.y;
  }

  /** Tu odpoczywają dłonie: na przednim brzegu szerokiego sprzętu albo na podstawce małego. */
  get restHeight(): number {
    return (this.#half.x > 0.24 ? this.workHeight : this.#rise) + 0.012;
  }

  get center(): Vector3 {
    return this.model.root.position.add(new Vector3(0, this.#half.y, 0));
  }

  /** Punkty, które kadr musi pokazać: narożniki urządzenia i brzeg blatu z dłońmi. */
  get corners(): Vector3[] {
    const { x, y, z } = this.#half;
    const world = this.model.root.computeWorldMatrix(true);
    return [-x, x].flatMap((dx) =>
      [-z, z].flatMap((dz) => [0, 2 * y].map((dy) => Vector3.TransformCoordinates(new Vector3(dx, dy, dz), world))),
    );
  }

  dispose(): void {
    const { library, set, place } = this.#options;
    this.model.dispose();
    for (const item of this.#props) {
      library.discard(item);
    }
    set?.screwdriver.putBack();
    set?.iron.putBack();
    place.body.slide(this.#bodyHome, 1);
  }

  #at(x: number, y: number, z: number): Vector3 {
    return placeAt(this.#place, x, y, z);
  }

  #lay({ node }: LooseItem, position: Vector3): void {
    node.position.copyFrom(position);
    node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), this.#place.yaw);
  }

  // Położenie urządzenia

  get #canQuarter(): boolean {
    return Math.max(this.#half.x, this.#half.z) <= QUARTER_TURN;
  }

  get #centerX(): number {
    return Math.min(0, 0.44 - this.#half.x);
  }

  /** Środek urządzenia: przednia krawędź przy brzegu blatu, ale małe rzeczy nie leżą na samym brzegu. */
  #centerZ(turn: number): number {
    const { x, z } = this.#half;
    const depth = Math.abs(Math.cos(turn)) * z + Math.abs(Math.sin(turn)) * x;
    return Math.min(this.#place.edge - 0.015 - depth, 0.45);
  }

  /** Ustawia urządzenie na podstawce obrócone o `turn` radianów. */
  #setTurn(turn: number): void {
    const { root } = this.model;
    const { fixed, yaw, top } = this.#place;
    if (fixed === undefined) {
      root.position.copyFrom(this.#at(this.#centerX, top + this.#rise, this.#centerZ(turn)));
      root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw + turn);
      if (this.#stand !== undefined) {
        this.#stand.node.position.copyFrom(this.#at(this.#centerX, top, this.#centerZ(turn)));
        this.#stand.node.rotationQuaternion = root.rotationQuaternion.clone();
      }
    } else {
      root.position.copyFrom(fixed.position);
      root.rotationQuaternion = fixed.rotation.clone();
    }
    root.computeWorldMatrix(true);
  }

  /** Ustawia elementy zgodnie ze stanem rzeczy: po wczytaniu, przerwaniu i na początku pracy. */
  apply(): void {
    const { store, uid } = this.#options;
    const steps = new Map(workSteps(store, uid).map((step) => [step.path, step]));
    for (const entry of this.model.nodes.values()) {
      const { node, rest, step, info } = entry;
      node.position.copyFrom(rest.position);
      node.rotationQuaternion?.copyFrom(rest.rotation);
      node.scaling.setAll(1);
      const work = steps.get(step);
      const isOwnerGone = info.of !== undefined && steps.get(info.of)?.isOff !== false;
      const isOther = !isFitted(store, work, info.fits);
      node.setEnabled(work !== undefined && !isOwnerGone && (work.isOff || !isOther));
      if (work === undefined || isOwnerGone || !work.isOff) {
        continue;
      }
      switch (work.step.kind) {
        case 'latch':
          this.#turnLatch(entry, 1);
          break;
        case 'plug':
          node.position.copyFrom(this.#parked(entry));
          break;
        case 'cover':
          if (info.hinge !== undefined) {
            swingHinge(entry, info.hinge, 1);
          } else if (work.step.item === undefined) {
            const { position, rotation } = this.#pilePlace(step, entry);
            this.#setWorld(node, position, rotation);
            this.#isAway.add(step);
          } else {
            node.setEnabled(false);
          }
          break;
        default:
          // Śruby leżą w tacce, a wyjęte części gracz ma już w plecaku.
          node.setEnabled(false);
      }
    }
    this.model.updateWires();
  }

  /** Rzecz, którą Pix właśnie zakłada. */
  #incoming: ItemId | undefined;

  /**
   * Elementy jednego kroku. Gdy w miejsce pasują różne rzeczy, zostaje ta, która w nim siedzi albo
   * którą Pix zakłada, na przykład nowa noga Patcha zamiast starej.
   */
  #nodesOf(path: string): ModelNode[] {
    const { store, uid } = this.#options;
    const nodes = this.model.nodesOf(path);
    if (nodes.every(({ info }) => info.fits === undefined)) {
      return nodes;
    }
    const step = workSteps(store, uid).find((other) => other.path === path);
    const isOff = step?.isOff === true;
    const chosen = nodes.filter(({ info }) => (isOff ? info.fits === this.#incoming : isFitted(store, step, info.fits)));
    return chosen.length > 0 ? chosen : nodes.slice(-1);
  }

  /** Punkt elementu w świecie, do zaznaczania i podpisów. */
  anchor(path: string): Vector3 | undefined {
    const nodes = this.#nodesOf(path).filter(({ node }) => node.isEnabled());
    if (nodes.length === 0) {
      return undefined;
    }
    const sum = nodes.reduce((total, entry) => total.addInPlace(middleOf(entry)), new Vector3());
    return sum.scaleInPlace(1 / nodes.length);
  }

  /** Miejsce pustego gniazda, w które wejdzie brakująca część. */
  socket(path: string): Vector3 {
    const [first] = this.#nodesOf(path);
    const parent = first?.node.parent as TransformNode | undefined;
    return first === undefined || parent === undefined
      ? this.center
      : Vector3.TransformCoordinates(first.rest.position, parent.computeWorldMatrix(true));
  }

  /** Podświetla elementy. Pusta lista gasi wszystko. */
  highlight(paths: ReadonlyMap<string, 'ready' | 'chosen' | 'blocked'>, pulse: number): void {
    for (const { step, node } of this.model.nodes.values()) {
      const tone = paths.get(step);
      for (const mesh of node.getChildMeshes(true)) {
        const isOn = tone !== undefined;
        if (mesh.renderOverlay !== isOn) {
          mesh.renderOverlay = isOn;
        }
        if (tone !== undefined) {
          mesh.overlayColor.copyFrom(TONES[tone]);
          mesh.overlayAlpha = tone === 'ready' ? 0.1 + 0.08 * pulse : 0.3 + 0.2 * pulse;
        }
      }
    }
  }

  /**
   * Cała czynność dłoni przy jednym elemencie. `commit` wykonuje się w chwili odłączenia albo
   * osadzenia, więc obraz i zapis zmieniają się razem.
   */
  perform(work: WorkStep, isRemoving: boolean, commit: () => void, ride: () => void, part?: ItemId): Script {
    this.#incoming = part;
    return this.#sliding(this.#perform(work, isRemoving, commit), ride);
  }

  /** Prowadzi ciało za dłońmi: taboret podjeżdża, a stojący Pix robi krok w bok. */
  *#sliding(inner: Script, ride: () => void): Script {
    const { body } = this.#place;
    let next = inner.next(0);
    while (next.done !== true) {
      const dt = yield;
      next = inner.next(dt);
      const goal = Math.max(body.low, Math.min(body.high, this.#bodyGoal));
      const way = goal - body.x;
      const step = Math.min(Math.abs(way), SLIDE_SPEED * dt, Math.abs(way) * (1 - Math.exp(-13 * dt)) + 0.0005);
      body.slide(body.x + Math.sign(way) * step, dt);
      body.raise?.(this.workHeight, dt);
      ride();
    }
  }

  *#perform(work: WorkStep, isRemoving: boolean, commit: () => void): Script {
    const [first] = this.#nodesOf(work.path);
    if (first !== undefined && work.step.kind !== 'cover') {
      yield* this.#turnTowards(first);
    }
    const nodes = this.#nodesOf(work.path);
    const { kind } = work.step;
    let isDone = false;
    const settle = (): void => {
      if (!isDone) {
        isDone = true;
        commit();
        if (isRemoving && ['screw', 'bolt', 'part', 'cover'].includes(kind)) {
          this.#isAway.add(work.path);
        } else {
          this.#isAway.delete(work.path);
        }
        cue(CUES[kind], this.anchor(work.path));
      }
    };
    switch (kind) {
      case 'screw':
        yield* this.#fasten(nodes, isRemoving, settle);
        break;
      case 'bolt':
        yield* this.#bolt(nodes, isRemoving, settle);
        break;
      case 'solder':
        yield* this.#solder(nodes, isRemoving, settle);
        break;
      case 'plug':
        yield* this.#pull(nodes, isRemoving, settle);
        break;
      case 'latch':
        yield* this.#flick(nodes, isRemoving, settle);
        break;
      default:
        yield* this.#move(work, nodes, isRemoving, settle);
    }
    settle();
  }

  /** Odkłada narzędzie, które zostało w dłoni, i wraca na środek stołu. */
  finish(ride: () => void): Script {
    return this.#sliding(this.#finish(), ride);
  }

  *#finish(): Script {
    yield* this.#swapTool(undefined);
    yield* this.#rest();
  }

  /** Naprawia element w miejscu `at`: narzędzia pracują po kolei nad tym samym punktem. */
  repair(tools: readonly Exclude<Tool, 'hand'>[], at: () => Vector3, ride: () => void): Script {
    return this.#sliding(this.#repair(tools, at), ride);
  }

  *#repair(tools: readonly Exclude<Tool, 'hand'>[], at: () => Vector3): Script {
    for (const name of tools) {
      const tool = yield* this.#swapTool(name);
      if (tool === undefined) {
        continue;
      }
      const { piece, side } = tool;
      const grip = toolGrip(this.#actor, side);
      for (let i = 0; i < 2; i++) {
        const spot = at().add(new Vector3(0.03 - 0.06 * i, 0.01, 0.01 * i));
        const along = facing(this.#actor.puppet, -0.15, -0.9, 0.35);
        const pose = (spin: number, lift = 0): ItemPose =>
          toolPose(this.#actor, spot.add(new Vector3(0, lift, 0)), along, spin);
        yield* this.#carryTool(piece, side, 0.4, () => pose(0, 0.02), 0.05);
        if (name === 'iron') {
          this.#options.smoke(spot);
        }
        yield* during(0.8, (share) => {
          const { position, rotation } = pose(name === 'iron' ? 0 : 3 * ease(share));
          piece.hold(position, rotation);
          this.#guide(side, grip({ position, rotation }), this.#steady(spot));
        });
        this.#options.smoke(undefined);
      }
    }
    yield* this.#finish();
  }

  /**
   * Składa prostą konstrukcję: dłonie znoszą kolejne części na podstawkę, narzędzia je łączą, a na
   * końcu w ich miejscu leży gotowa rzecz. `onDone` wykonuje się w chwili, gdy praca jest skończona.
   */
  compose(
    parts: readonly LooseItem[],
    result: LooseItem,
    tools: readonly Exclude<Tool, 'hand'>[],
    onDone: () => void,
    ride: () => void,
  ): Script {
    return this.#sliding(this.#compose(parts, result, tools, onDone), ride);
  }

  /** Rozkłada części w półkolu po lewej, a gotową rzecz chowa do końca pracy. */
  spread(parts: readonly LooseItem[], result: LooseItem): void {
    result.node.setEnabled(false);
    for (const [index, part] of parts.entries()) {
      this.#lay(part, this.#at(-0.36 - Math.floor(index / 2) * 0.24, this.#place.top + 0.012, 0.52 - (index % 2) * 0.2));
    }
  }

  *#compose(parts: readonly LooseItem[], result: LooseItem, tools: readonly Exclude<Tool, 'hand'>[], onDone: () => void): Script {
    const floor = this.#place.top + this.#rise;
    let height = floor;
    for (const [index, { node, half }] of parts.entries()) {
      const from = node.position.clone();
      const goal = this.#at(this.#centerX + (index % 2 === 0 ? -0.045 : 0.045), height, this.#centerZ(0) + (index % 3) * 0.03 - 0.03);
      height += half.y * 0.7;
      const grip = (): Grip => ({
        point: node.position.add(new Vector3(0, half.y * 1.6, 0)),
        fingers: facing(this.#actor.puppet, 0.2, -0.7, 0.6),
        thumb: facing(this.#actor.puppet, -0.8, 0.3, 0),
        curl: 0.55,
      });
      yield* this.#reach('left', 0.32, grip);
      yield* during(0.55, (share) => {
        const part = ease(share);
        Vector3.LerpToRef(from, goal, part, node.position);
        node.position.y += 0.12 * Math.sin(Math.PI * part);
        this.#guide('left', grip());
      });
    }
    const top = this.#at(this.#centerX, height, this.#centerZ(0));
    yield* this.#repair(tools, () => top);
    for (const { node } of parts) {
      node.setEnabled(false);
    }
    this.#lay(result, this.#at(this.#centerX, floor, this.#centerZ(0)));
    result.node.setEnabled(true);
    onDone();
    yield* during(0.9);
  }

  /** Mierzy kolejne ogniwa: dwa końce sondy miernika dotykają styków, a wynik zapisuje `onRead`. */
  measure(paths: readonly string[], meter: LooseItem, onRead: (path: string) => void, ride: () => void): Script {
    return this.#sliding(this.#measure(paths, meter, onRead), ride);
  }

  *#measure(paths: readonly string[], meter: LooseItem, onRead: (path: string) => void): Script {
    yield* this.#swapTool(undefined);
    // Miernik stoi obok podstawki, przodem do Pixa.
    this.#lay(meter, this.#at(this.#centerX + Math.max(0.24, this.#half.x + 0.12), this.#place.top, this.#centerZ(0) - 0.02));
    for (const path of paths) {
      const [entry] = this.#nodesOf(path);
      if (entry === undefined) {
        continue;
      }
      const { half } = localBounds(entry.node);
      const along = Vector3.TransformNormal(
        new Vector3(half.x > half.z ? half.x : 0, 0, half.x > half.z ? 0 : half.z),
        entry.node.computeWorldMatrix(true),
      );
      const touch = (side: Side): Grip => {
        const sign = side === 'left' ? 1 : -1;
        const middle = middleOf(entry);
        // Każda dłoń bierze bliższy sobie koniec ogniwa.
        const end = [1, -1]
          .map((way) => middle.add(along.scale(way * 0.95)))
          .reduce((a, b) => {
            const [ax, bx] = [toPlace(this.#place, a).x, toPlace(this.#place, b).x];
            return side === 'left' === ax <= bx ? a : b;
          });
        return {
          point: end.addInPlaceFromFloats(0, half.y * 0.8, 0),
          fingers: facing(this.#actor.puppet, -sign * 0.45, -0.75, 0.45),
          thumb: facing(this.#actor.puppet, -sign * 0.8, 0.4, 0),
          curl: 0.5,
        };
      };
      yield* this.#reach('left', 0.24, () => touch('left'));
      yield* this.#reach('right', 0.24, () => touch('right'));
      yield* during(0.4, () => {
        this.#guide('right', touch('right'), touch('left'));
      });
      onRead(path);
      cue('step.latch', this.anchor(path));
      yield* during(0.18);
    }
    yield* this.#rest();
  }

  // Wspólne ruchy

  /** Pochylenie, przy którym głowa Pixa nie wchodzi nad pracę. Przy podłodze Pix cały czas kuca. */
  #calm(stance: Stance): Stance {
    return { ...calm(stance), crouch: Math.max(this.#place.squat ?? 0, stance.crouch) };
  }

  get #actor(): Actor {
    return this.#options.actor;
  }

  /** Sięga do chwytu z ograniczonym pochyleniem, żeby głowa nie zasłoniła pracy. */
  *#reach(side: Side, seconds: number, grip: () => Grip): Script {
    const actor = this.#actor;
    const start = grip();
    this.#follow({ [side]: start.point });
    const stance = this.#calm(fitHands(actor, { [side]: start }));
    yield* reach(actor, side, seconds, grip, { stance });
  }

  /** Dobiera miejsce ciała, z którego obie dłonie sięgają do swoich punktów. */
  #follow(points: Partial<Record<Side, Vector3>>): void {
    let low = -Infinity;
    let high = Infinity;
    for (const side of ['left', 'right'] as const) {
      const point = points[side];
      if (point === undefined) {
        continue;
      }
      const { x } = toPlace(this.#place, point);
      // Prawa dłoń jest po stronie +X miejsca pracy.
      const [inner, outer] = side === 'right' ? [-SIDEWAYS.in, SIDEWAYS.out] : [-SIDEWAYS.out, SIDEWAYS.in];
      low = Math.max(low, x - outer);
      high = Math.min(high, x - inner);
    }
    this.#bodyGoal = low > high ? (low + high) / 2 : Math.max(low, Math.min(high, this.#bodyGoal));
  }

  /** Prowadzi narzędzie do nowego położenia. Dłoń trzyma je przez cały czas. */
  *#carryTool(piece: HandTool['piece'], side: Side, seconds: number, to: () => ItemPose, arch = 0.05): Script {
    const grip = toolGrip(this.#actor, side);
    const from: ItemPose = {
      position: piece.node.getAbsolutePosition().clone(),
      rotation: piece.node.absoluteRotationQuaternion.clone(),
    };
    yield* during(seconds, (share) => {
      const part = ease(share);
      const goal = to();
      const position = Vector3.Lerp(from.position, goal.position, part);
      position.y += Math.sin(Math.PI * part) * arch;
      const rotation = Quaternion.Slerp(from.rotation, goal.rotation, part);
      piece.hold(position, rotation);
      this.#guide(side, grip({ position, rotation }));
    });
  }

  /**
   * Daleki punkt Pix obraca do siebie razem z podstawką, zamiast kłaść się na stole. Zdjęte osłony,
   * śruby i części z tacki zostają na swoich miejscach. Narzędzie może zostać w prawej dłoni.
   */
  *#turnTowards(entry: ModelNode): Script {
    const { edge } = this.#place;
    const steps = this.#bestTurn(entry);
    if (steps === 0) {
      return;
    }
    const away = [...this.model.nodes.values()]
      .filter(({ node, step }) => node.isEnabled() && this.#isAway.has(step))
      .map((other) => ({ entry: other, pose: this.#worldOf(other) }));
    const sign = Math.sign(steps);
    const height = this.#place.top + this.#rise + Math.min(0.08, this.#half.y);
    /** Lewa dłoń prowadzi przedni brzeg po łuku i wraca po następny. */
    const grip = (share: number): Grip => {
      const angle = sign * (share - 0.5) * 1.3;
      const middle = this.#centerZ((this.#quarter * Math.PI) / 2);
      const radius = Math.min(0.3, edge - middle);
      return {
        point: this.#at(this.#centerX - 0.06 + Math.sin(angle) * radius, height, middle + Math.cos(angle) * radius),
        fingers: facing(this.#actor.puppet, -0.35 * sign, -0.3, 0.8),
        thumb: facing(this.#actor.puppet, -0.4, 0.9, 0.1),
        curl: 0.45,
      };
    };
    for (let i = 0; i < Math.abs(steps); i++) {
      yield* this.#reach('left', 0.24, () => grip(0));
      const start = (this.#quarter * Math.PI) / 2;
      yield* during(0.5, (share) => {
        this.#setTurn(start + (sign * Math.PI * ease(share)) / 2);
        for (const { entry: other, pose } of away) {
          this.#setWorld(other.node, pose.position, pose.rotation);
        }
        this.#guide('left', grip(ease(share)));
      });
      this.#quarter += sign;
    }
    this.model.updateWires();
  }

  /** Prowadzi dłoń za przedmiotem i dopasowuje do niej tułów, wzrok i miejsce ciała. */
  #guide(side: Side, grip: Grip, other?: Grip): void {
    const actor = this.#actor;
    const { pose } = actor.puppet;
    const write = (at: Side, { point, fingers, thumb, curl }: Grip): void => {
      const hand = pose[at];
      hand.point.copyFrom(point);
      hand.fingers.copyFrom(fingers);
      hand.thumb.copyFrom(thumb);
      hand.curl = curl;
      hand.weight = Math.min(1, hand.weight + 0.2);
    };
    write(side, grip);
    const opposite: Side = side === 'left' ? 'right' : 'left';
    if (other !== undefined) {
      write(opposite, other);
    }
    const grips = { [side]: grip, ...(other === undefined ? {} : { [opposite]: other }) };
    this.#follow(Object.fromEntries(Object.entries(grips).map(([key, { point }]) => [key, point])));
    blendStance(pose, readStance(pose), this.#calm(fitHands(actor, grips)), 0.12);
    const look = lookAt(actor, grip.point);
    pose.headPitch += (look.pitch * 0.5 - pose.headPitch) * 0.12;
    pose.headYaw += (look.yaw - pose.headYaw) * 0.12;
  }

  /** Lewa dłoń przytrzymuje przedni brzeg urządzenia obok miejsca pracy, żeby się nie obracało. */
  #steady(work: Vector3): Grip {
    const { puppet } = this.#actor;
    const { fixed, top } = this.#place;
    const at = toPlace(this.#place, work);
    const turn = (this.#quarter * Math.PI) / 2;
    const { x: hx, z: hz } = this.#half;
    const wide = Math.abs(Math.cos(turn)) * hx + Math.abs(Math.sin(turn)) * hz;
    const deep = Math.abs(Math.cos(turn)) * hz + Math.abs(Math.sin(turn)) * hx;
    const center = toPlace(this.#place, this.model.root.position);
    const x = Math.max(center.x - wide, Math.min(center.x + wide - 0.05, at.x - 0.27));
    const point =
      fixed === undefined
        ? this.#at(x, top + this.#rise + Math.min(0.15, this.#half.y * 1.4), center.z + deep * (x <= center.x - wide + 0.01 ? 0.6 : 0.97))
        : this.#at(at.x - 0.24, at.y - 0.06, at.z + 0.02);
    return {
      point,
      fingers: facing(puppet, -0.45, -0.3, 0.8),
      thumb: facing(puppet, -0.3, 0.9, 0.1),
      curl: 0.45,
    };
  }

  /** Dłonie wracają na brzeg blatu przed urządzeniem, a ciało na środek. */
  *#rest(): Script {
    const { puppet, body } = this.#actor;
    const { edge, top } = this.#place;
    this.#bodyGoal = this.#bodyHome;
    const grip = (side: Side) => (): Grip => {
      const sign = side === 'left' ? 1 : -1;
      const x = -sign * body.shoulderX * 1.35 * body.size;
      return {
        point: this.#at(this.#place.body.x + x, top + this.restHeight, edge - 0.02),
        fingers: facing(puppet, -sign * 0.3, -0.05, 1),
        thumb: facing(puppet, -sign, 0.1, 0.2),
        curl: 0.3,
      };
    };
    const actor = this.#actor;
    const stance = this.#calm(fitHands(actor, { left: grip('left')(), right: grip('right')() }));
    yield* reach(actor, 'left', 0.3, grip('left'), { stance });
    yield* reach(actor, 'right', 0.25, grip('right'), { stance });
    yield* during(0.3, () => {
      for (const side of ['left', 'right'] as const) {
        puppet.pose[side].point.copyFrom(grip(side)().point);
      }
    });
  }

  *#swapTool(name: Exclude<Tool, 'hand'> | undefined): Generator<undefined, HandTool | undefined, number> {
    const wanted = name === undefined ? undefined : this.#tools[name];
    if (this.#held === wanted) {
      return wanted;
    }
    const actor = this.#actor;
    if (this.#held !== undefined) {
      const { piece, side } = this.#held;
      yield* this.#carryTool(piece, side, 0.55, () => piece.homePose());
      piece.putBack();
      this.#held = undefined;
      cue('tool.putBack');
      // Palce otwierają się nad odłożonym narzędziem, a ono już się nie rusza.
      const { pose } = actor.puppet;
      const curl = pose[side].curl;
      yield* during(0.12, (share) => {
        pose[side].curl = curl * (1 - 0.7 * share);
        pose[side].point.y += 0.004 * share;
      });
    }
    if (wanted !== undefined) {
      const { piece, side } = wanted;
      const grip = toolGrip(actor, side);
      const closed = (): Grip => grip(piece.homePose());
      yield* this.#reach(side, 0.4, () => ({ ...closed(), curl: 0.3 }));
      yield* during(0.12, (share) => {
        this.#guide(side, { ...closed(), curl: 0.3 + 0.5 * share });
      });
      this.#held = wanted;
      cue('tool.take');
    }
    return wanted;
  }

  /** Kierunek w świecie, w którym część wychodzi z urządzenia. */
  #outOf({ info }: ModelNode): Vector3 {
    const [x, y, z] = info.out ?? [0, 1, 0];
    return Vector3.TransformNormal(new Vector3(x, y, z), this.model.root.getWorldMatrix()).normalize();
  }

  #setWorld(node: TransformNode, position: Vector3, rotation: Quaternion): void {
    const parent = node.parent as TransformNode;
    const inverse = parent.computeWorldMatrix(true).clone().invert();
    node.position.copyFrom(Vector3.TransformCoordinates(position, inverse));
    const turn = Quaternion.Inverse(parent.absoluteRotationQuaternion).multiply(rotation);
    (node.rotationQuaternion ??= new Quaternion()).copyFrom(turn.normalize());
    node.computeWorldMatrix(true);
  }

  #worldOf({ node }: ModelNode): ItemPose {
    node.computeWorldMatrix(true);
    return {
      position: node.getAbsolutePosition().clone(),
      rotation: node.absoluteRotationQuaternion.clone(),
    };
  }

  #homeOf({ node, rest }: ModelNode): ItemPose {
    const parent = node.parent as TransformNode;
    return {
      position: Vector3.TransformCoordinates(rest.position, parent.computeWorldMatrix(true)),
      rotation: parent.absoluteRotationQuaternion.multiply(rest.rotation).normalize(),
    };
  }

  // Śruby i sworznie

  /**
   * Śrubokręt ma magnetyczną końcówkę, więc śruba jedzie na niej między otworem a tacką. Sworzeń
   * luzuje klucz, a odnosi go lewa dłoń. W żadnej chwili nic nie wisi w powietrzu.
   */
  *#fasten(nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    const actor = this.#actor;
    const tool = yield* this.#swapTool('screwdriver');
    if (tool === undefined) {
      return;
    }
    const { piece, side } = tool;
    const grip = toolGrip(actor, side);
    for (const [index, entry] of nodes.entries()) {
      const { node } = entry;
      if (index > 0 && this.#bestTurn(entry) !== 0) {
        yield* this.#carryTool(piece, side, 0.25, () => this.#hover());
        yield* this.#turnTowards(entry);
      }
      const home = this.#homeOf(entry);
      node.setEnabled(true);
      const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(home.rotation);
      const steady = (): Grip => this.#steady(home.position);
      const pose = (depth: number, spin: number, gap = 0): ItemPose =>
        toolPose(actor, home.position.add(out.scale(depth + 0.006 + gap)), out.scale(-1), spin);
      const slot = this.#screwPlace(index);
      const dish = (height: number): ItemPose =>
        toolPose(actor, slot.position.add(new Vector3(0, 0.006 + height, 0)), new Vector3(0, -1, 0));
      if (!isRemoving) {
        this.#setWorld(node, slot.position, slot.rotation);
        yield* this.#carryTool(piece, side, 0.42, () => dish(0));
        yield* this.#carryWith(tool, entry, 0.5, () => pose(SCREW_LIFT, 0));
      } else {
        yield* this.#carryTool(piece, side, 0.42, () => pose(0, 0, 0.004));
      }
      yield* this.#reach('left', 0.18, steady);
      let turned = 0;
      for (let stroke = 0; stroke < 3; stroke++) {
        const from = turned;
        yield* during(0.22, (share) => {
          turned = from + 1.9 * ease(share);
          const part = turned / 5.7;
          const depth = isRemoving ? SCREW_LIFT * part : SCREW_LIFT * (1 - part);
          // Śruba obraca się razem z końcówką, wokół własnej osi.
          const spin = Quaternion.RotationAxis(new Vector3(0, 0, 1), isRemoving ? -turned : turned);
          this.#setWorld(node, home.position.add(out.scale(depth)), home.rotation.multiply(spin));
          const item = pose(depth, isRemoving ? turned : -turned);
          piece.hold(item.position, item.rotation);
          this.#guide(side, grip(item), steady());
        });
        if (stroke < 2) {
          // Nadgarstek cofa się, a śruba zostaje w miejscu.
          yield* during(0.12, (share) => {
            const depth = isRemoving ? (SCREW_LIFT * turned) / 5.7 : SCREW_LIFT * (1 - turned / 5.7);
            const item = pose(depth, (isRemoving ? 1 : -1) * (turned - 1.9 * share), 0.003);
            piece.hold(item.position, item.rotation);
            this.#guide(side, grip(item), steady());
          });
        }
      }
      if (index === nodes.length - 1) {
        commit();
      }
      if (isRemoving) {
        yield* (release(actor, 0.12, ['left'], true));
        yield* this.#carryWith(tool, entry, 0.5, () => dish(0.002));
        const last = this.#worldOf(entry);
        yield* during(0.08, (share) => {
          this.#setWorld(node, Vector3.Lerp(last.position, slot.position, share), Quaternion.Slerp(last.rotation, slot.rotation, share));
        });
      } else {
        this.#setWorld(node, home.position, home.rotation);
      }
    }
  }

  /** Klucz leży płasko na sworzniu i pracuje krótkim łukiem, a potem wraca po nowy chwyt. */
  *#bolt(nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    const actor = this.#actor;
    const tool = yield* this.#swapTool('wrench');
    if (tool === undefined) {
      return;
    }
    const { piece, side } = tool;
    const grip = toolGrip(actor, side);
    for (const [index, entry] of nodes.entries()) {
      const { node } = entry;
      if (index > 0 && this.#bestTurn(entry) !== 0) {
        yield* this.#carryTool(piece, side, 0.25, () => this.#hover());
        yield* this.#turnTowards(entry);
      }
      const home = this.#homeOf(entry);
      node.setEnabled(true);
      const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(home.rotation);
      const slot = this.#screwPlace(index);
      const wrench = (depth: number, angle: number, gap = 0): ItemPose =>
        wrenchPose(actor, home.position.add(out.scale(depth + 0.012 + gap)), out, angle);
      const [first, last] = isRemoving ? [-SWING, SWING] : [SWING, -SWING];
      if (!isRemoving) {
        yield* this.#carryTool(piece, side, 0.25, () => this.#hover());
        yield* this.#handScrew(entry, slot, { position: home.position.add(out.scale(SCREW_LIFT)), rotation: home.rotation });
      }
      const begin = isRemoving ? 0 : SCREW_LIFT;
      yield* this.#carryTool(piece, side, 0.45, () => wrench(begin, first, 0.02));
      yield* this.#carryTool(piece, side, 0.12, () => wrench(begin, first), 0);
      yield* this.#reach('left', 0.18, () => this.#steady(home.position));
      for (let stroke = 0; stroke < 3; stroke++) {
        yield* during(0.3, (share) => {
          const part = (stroke + ease(share)) / 3;
          const depth = isRemoving ? SCREW_LIFT * part : SCREW_LIFT * (1 - part);
          const angle = first + (last - first) * ease(share);
          const spin = Quaternion.RotationAxis(new Vector3(0, 0, 1), stroke * (last - first) + angle - first);
          this.#setWorld(node, home.position.add(out.scale(depth)), home.rotation.multiply(spin));
          const item = wrench(depth, angle);
          piece.hold(item.position, item.rotation);
          this.#guide(side, grip(item), this.#steady(home.position));
        });
        if (stroke < 2) {
          const depth = isRemoving ? (SCREW_LIFT * (stroke + 1)) / 3 : SCREW_LIFT * (1 - (stroke + 1) / 3);
          yield* during(0.2, (share) => {
            const item = wrench(depth, last + (first - last) * ease(share), 0.018 * Math.sin(Math.PI * share));
            piece.hold(item.position, item.rotation);
            this.#guide(side, grip(item), this.#steady(home.position));
          });
        }
      }
      if (index === nodes.length - 1) {
        commit();
      }
      yield* this.#carryTool(piece, side, 0.25, () => this.#hover());
      if (isRemoving) {
        yield* this.#handScrew(entry, this.#worldOf(entry), slot);
      } else {
        this.#setWorld(node, home.position, home.rotation);
      }
    }
  }

  /** Lewa dłoń przenosi sworzeń w palcach. */
  *#handScrew(entry: ModelNode, from: ItemPose, to: ItemPose): Script {
    const { node } = entry;
    this.#setWorld(node, from.position, from.rotation);
    const pinch = (): Grip => this.#pinch(node, 'left');
    yield* this.#reach('left', 0.28, pinch);
    yield* during(0.45, (share) => {
      const part = ease(share);
      const at = Vector3.Lerp(from.position, to.position, part);
      at.y += 0.1 * Math.sin(Math.PI * part);
      this.#setWorld(node, at, Quaternion.Slerp(from.rotation, to.rotation, part));
      this.#guide('left', pinch());
    });
    yield* (release(this.#actor, 0.12, ['left'], true));
  }

  /** Narzędzie razem ze śrubą na końcówce. */
  *#carryWith({ piece, side }: HandTool, { node }: ModelNode, seconds: number, to: () => ItemPose): Script {
    node.computeWorldMatrix(true);
    piece.node.computeWorldMatrix(true);
    const back = Quaternion.Inverse(piece.node.absoluteRotationQuaternion);
    const offset = node
      .getAbsolutePosition()
      .subtract(piece.node.getAbsolutePosition())
      .applyRotationQuaternionInPlace(back);
    const turn = back.multiply(node.absoluteRotationQuaternion);
    const inner = this.#carryTool(piece, side, seconds, to, 0.12);
    let next = inner.next(0);
    while (next.done !== true) {
      const dt = yield;
      next = inner.next(dt);
      const rotation = piece.node.absoluteRotationQuaternion;
      this.#setWorld(
        node,
        offset.applyRotationQuaternion(rotation).addInPlace(piece.node.getAbsolutePosition()),
        rotation.multiply(turn),
      );
    }
  }

  /** Miejsce narzędzia w dłoni nad urządzeniem, gdy lewa ręka obraca podstawkę albo coś przenosi. */
  #hover(): ItemPose {
    const { x } = this.#place.body;
    const { top, edge, fixed } = this.#place;
    const height = fixed === undefined ? top + this.#rise + this.#half.y * 2 + 0.16 : top + 0.35;
    return toolPose(this.#actor, this.#at(x + 0.2, height, edge - 0.16), facing(this.#actor.puppet, 0.2, -0.6, 0.6));
  }

  /**
   * O ile ćwierćobrotów obrócić podstawkę, żeby element znalazł się blisko prawej dłoni i po stronie
   * kamery, a nie pod głową Pixa. Zero, gdy obecne ułożenie jest prawie tak samo dobre.
   */
  #bestTurn({ node, rest }: ModelNode): number {
    if (this.#place.fixed !== undefined) {
      return 0;
    }
    const parent = node.parent as TransformNode;
    const here = toPlace(this.#place, Vector3.TransformCoordinates(rest.position, parent.computeWorldMatrix(true)));
    const from = (this.#quarter * Math.PI) / 2;
    const offset = { x: here.x - this.#centerX, z: here.z - this.#centerZ(from) };
    const cost = (option: number): number => {
      const angle = (option * Math.PI) / 2;
      const x = this.#centerX + offset.x * Math.cos(angle) + offset.z * Math.sin(angle);
      const z = this.#centerZ(from + angle) + offset.z * Math.cos(angle) - offset.x * Math.sin(angle);
      return Math.max(0, WORK_SPOT.x - x) + 1.5 * Math.max(0, WORK_SPOT.z - z) + 0.5 * Math.max(0, x - 0.36);
    };
    const options = this.#canQuarter ? [1, -1, 2] : [2];
    const best = options.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    return cost(best) < cost(0) - 0.12 ? best : 0;
  }

  /** Miejsce kolejnej śruby w przegródce tacki, łbem do góry. */
  #screwPlace(index: number): ItemPose {
    const { x, z } = this.#tray;
    return {
      position: this.#at(
        x + 0.17 + (index % 2) * SCREW_PITCH,
        this.#place.top + 0.022,
        z + 0.12 - Math.floor(index / 2) * SCREW_PITCH,
      ),
      rotation: Quaternion.RotationAxis(new Vector3(1, 0, 0), -Math.PI / 2),
    };
  }

  // Luty

  *#solder(nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    const actor = this.#actor;
    const tool = yield* this.#swapTool('iron');
    if (tool === undefined) {
      return;
    }
    const { piece, side } = tool;
    const grip = toolGrip(actor, side);
    for (const entry of nodes) {
      const { node } = entry;
      node.setEnabled(true);
      const { extendSizeWorld: half } = boundsOf(node);
      const spots = [-1, 0.2, 1].map((x) =>
        this.#homeOf(entry).position.add(new Vector3(x * half.x * 0.8, 0.004, x * half.z * 0.5)),
      );
      const along = facing(actor.puppet, 0.15, -0.85, 0.45);
      for (const [index, spot] of spots.entries()) {
        const pose = (lift: number): ItemPose => toolPose(actor, spot.add(new Vector3(0, lift, 0)), along);
        yield* this.#carryTool(piece, side, 0.32, () => pose(0.002));
        this.#options.smoke(spot);
        yield* during(0.45, (share) => {
          const part = (index + share) / spots.length;
          node.scaling.set(1, 1, Math.max(0.02, isRemoving ? 1 - part : part));
          const item = pose(0.002 + 0.001 * Math.sin(share * 40));
          piece.hold(item.position, item.rotation);
          this.#guide(side, grip(item), this.#steady(spot));
        });
        this.#options.smoke(undefined);
      }
      commit();
      node.scaling.setAll(1);
      node.setEnabled(!isRemoving);
    }
  }

  // Wtyczki i zatrzaski

  /** Miejsce odpiętej wtyczki: obok gniazda, w stronę, z której idzie przewód. */
  #parked({ rest, wire, info }: ModelNode): Vector3 {
    const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(rest.rotation);
    const start = wire?.start ?? rest.position;
    const back = start.subtract(rest.position);
    const lift = 0.012 + (info.size?.[2] ?? 0.02) * 0.6;
    return rest.position
      .add(back.scaleInPlace(0.42))
      .addInPlace(out.scale(0.03))
      .addInPlaceFromFloats(0, lift, 0);
  }

  #pinch(node: TransformNode, side: Side): Grip {
    const { puppet } = this.#actor;
    const sign = side === 'left' ? 1 : -1;
    const at = node.getAbsolutePosition();
    const out = Vector3.TransformNormal(new Vector3(0, 0, 1), node.getWorldMatrix()).normalize();
    return {
      point: at.add(out.scale(0.018)),
      fingers: facing(puppet, -sign * 0.2, -0.75, 0.55).subtractInPlace(out.scale(0.4)).normalize(),
      thumb: facing(puppet, -sign * 0.9, 0.2, -0.3),
      curl: 0.62,
    };
  }

  *#pull(nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    yield* this.#swapTool(undefined);
    const actor = this.#actor;
    for (const entry of nodes) {
      const { node, rest } = entry;
      node.setEnabled(true);
      const parked = this.#parked(entry);
      const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(rest.rotation);
      const clear = rest.position.add(out.scale(0.055));
      node.position.copyFrom(isRemoving ? rest.position : parked);
      node.computeWorldMatrix(true);
      const side: Side = this.#sideFor(node.getAbsolutePosition());
      yield* this.#reach(side, 0.4, () => this.#pinch(node, side));
      const follow = (to: Vector3): void => {
        node.position.copyFrom(to);
        node.computeWorldMatrix(true);
        this.model.updateWires(entry);
        this.#guide(side, this.#pinch(node, side), side === 'right' ? this.#steady(node.getAbsolutePosition()) : undefined);
      };
      if (isRemoving) {
        // Wtyczka najpierw stawia opór, a potem nagle puszcza.
        yield* during(0.28, (share) => {
          follow(rest.position.add(out.scale(0.004 * Math.sin(share * 14))));
        });
        commit();
        yield* during(0.16, (share) => {
          follow(Vector3.Lerp(rest.position, clear, ease(share)));
        });
        yield* during(0.35, (share) => {
          follow(Vector3.Lerp(clear, parked, ease(share)));
        });
      } else {
        yield* during(0.4, (share) => {
          follow(Vector3.Lerp(parked, clear, ease(share)));
        });
        yield* during(0.22, (share) => {
          follow(Vector3.Lerp(clear, rest.position, share * share));
        });
        commit();
        yield* during(0.12);
      }
      yield* (release(actor, 0.2, [side], true));
    }
  }

  #turnLatch({ node, rest, info }: ModelNode, share: number): void {
    const angle = (((info.turn ?? -60) * Math.PI) / 180) * share;
    node.rotationQuaternion?.copyFrom(
      rest.rotation.multiply(Quaternion.RotationAxis(new Vector3(1, 0, 0), angle)),
    );
  }

  *#flick(nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    yield* this.#swapTool(undefined);
    const actor = this.#actor;
    for (const [index, entry] of nodes.entries()) {
      const { node } = entry;
      if (index > 0 && this.#bestTurn(entry) !== 0) {
        yield* this.#turnTowards(entry);
      }
      node.computeWorldMatrix(true);
      const side = this.#sideFor(node.getAbsolutePosition());
      const tip = (): Grip => {
        const point = Vector3.TransformCoordinates(new Vector3(0, 0.004, 0.022), node.computeWorldMatrix(true));
        const sign = side === 'left' ? 1 : -1;
        return {
          point,
          fingers: facing(actor.puppet, -sign * 0.15, -0.8, 0.55),
          thumb: facing(actor.puppet, -sign, 0.3, 0),
          curl: 0.3,
        };
      };
      yield* this.#reach(side, 0.32, tip);
      yield* during(0.24, (share) => {
        const part = ease(share);
        this.#turnLatch(entry, isRemoving ? part : 1 - part);
        this.#guide(side, tip());
      });
      if (index === nodes.length - 1) {
        commit();
      }
    }
  }

  // Osłony i podzespoły

  /** Bliższa dłoń. Pix patrzy w stronę −Z miejsca pracy, więc jego lewa strona to −X. */
  #sideFor(point: Vector3): Side {
    return toPlace(this.#place, point).x < this.#place.body.x - 0.1 ? 'left' : 'right';
  }

  /** Zdjęta osłona leży po lewej za tacką, więc widać, że wróci na miejsce. */
  #pilePlace(path: string, entry: ModelNode): ItemPose {
    const { yaw, top, cover } = this.#place;
    if (!this.#pile.includes(path)) {
      this.#pile.push(path);
    }
    const index = this.#pile.indexOf(path);
    const { half, offset } = localBounds(entry.node);
    // Osłona telewizora jest szersza niż wolny blat, więc leży bokiem.
    const isLong = half.x > 0.42;
    const wide = isLong ? half.z : half.x;
    const deep = isLong ? half.x : half.z;
    const rotation = Quaternion.RotationAxis(Vector3.Up(), yaw + (isLong ? Math.PI / 2 : 0));
    const x = cover?.x ?? Math.max(-1.76 + wide, this.#tray.x - 0.26 - wide);
    const z = cover?.z ?? Math.min(0.64 - deep, 0.4);
    const place = this.#at(x - index * 0.03, top + half.y + 0.004 + index * 0.07, z);
    return { position: place.subtract(offset.applyRotationQuaternionInPlace(rotation)), rotation };
  }

  /** Miejsce na tacce. Duże części wystają poza nią, ale nie leżą jedna na drugiej. */
  #trayPlace(path: string, entry: ModelNode): ItemPose {
    const { yaw, top } = this.#place;
    let slot = this.#slots.get(path);
    if (slot === undefined) {
      const used = new Set(this.#slots.values());
      slot = 0;
      while (used.has(slot)) {
        slot++;
      }
      this.#slots.set(path, slot);
    }
    const { half, offset } = localBounds(entry.node);
    const rotation = Quaternion.RotationAxis(Vector3.Up(), yaw);
    const isLarge = Math.max(half.x, half.z) > 0.12;
    const column = isLarge ? 0 : slot % 3;
    const row = isLarge ? 0 : Math.floor(slot / 3) % 3;
    const layer = isLarge ? slot * 0.05 : Math.floor(slot / 9) * 0.05;
    const place = this.#at(
      this.#tray.x + (isLarge ? -0.05 : 0.06 - column * 0.11),
      top + 0.012 + half.y + layer,
      this.#tray.z + (isLarge ? 0 : 0.12 - row * 0.12),
    );
    return { position: place.subtract(offset.applyRotationQuaternionInPlace(rotation)), rotation };
  }

  /** Dłonie na części w położeniu `pose`: jedna na małej, dwie po bokach dużej. */
  #partGrips(pose: ItemPose, { half, offset }: Bounds, isBig: boolean, side: Side): Partial<Record<Side, Grip>> {
    const { puppet } = this.#actor;
    const center = offset.applyRotationQuaternion(pose.rotation).addInPlace(pose.position);
    const right = placeDirection(this.#place, 1, 0);
    const front = placeDirection(this.#place, 0, 1);
    const extent = (axis: Vector3): number =>
      [new Vector3(half.x, 0, 0), new Vector3(0, half.y, 0), new Vector3(0, 0, half.z)].reduce(
        (sum, edge) => sum + Math.abs(Vector3.Dot(edge.applyRotationQuaternionInPlace(pose.rotation), axis)),
        0,
      );
    const [wide, deep, high] = [extent(right), extent(front), extent(Vector3.Up())];
    const hold = (hand: Side): Grip => {
      const sign = hand === 'left' ? 1 : -1;
      const x = isBig ? Math.min(wide, 0.32) : Math.min(wide, 0.06);
      return {
        point: center
          .add(right.scale(-sign * x))
          .addInPlace(front.scale(deep * (isBig ? 0.72 : 0.35)))
          .addInPlaceFromFloats(0, high * 0.3, 0),
        fingers: facing(puppet, -sign * (isBig ? 0.5 : 0.25), -0.45, 0.8),
        thumb: facing(puppet, -sign * 0.5, 0.7, -0.2),
        curl: isBig ? 0.35 : 0.55,
      };
    };
    return isBig ? { right: hold('right'), left: hold('left') } : { [side]: hold(side) };
  }

  *#move(work: WorkStep, nodes: readonly ModelNode[], isRemoving: boolean, commit: () => void): Script {
    yield* this.#swapTool(undefined);
    const [entry] = nodes;
    if (entry === undefined) {
      return;
    }
    if (entry.info.hinge !== undefined) {
      yield* this.#swing(entry, entry.info.hinge, isRemoving, commit);
      return;
    }
    const actor = this.#actor;
    const { node } = entry;
    node.setEnabled(true);
    for (const { info: other, node: plug } of this.model.nodes.values()) {
      if (other.of === work.path) {
        plug.setEnabled(!isRemoving);
      }
    }
    const isLeaning = work.step.kind === 'cover' && work.step.item === undefined;
    const home = this.#homeOf(entry);
    const out = this.#outOf(entry);
    const bounds = localBounds(node);
    const isBig = Math.max(bounds.half.x, bounds.half.z) > TWO_HANDS;
    const isPiled = isLeaning || bounds.half.x > PILE_WIDTH;
    const isOnTray = this.#slots.has(work.path) || this.#pile.includes(work.path);
    const away = isPiled ? this.#pilePlace(work.path, entry) : this.#trayPlace(work.path, entry);
    const side: Side = isBig ? 'right' : this.#sideFor(home.position);
    const other: Side = side === 'left' ? 'right' : 'left';
    const grips = (pose: ItemPose): Partial<Record<Side, Grip>> => this.#partGrips(pose, bounds, isBig, side);
    const place = (pose: ItemPose): void => {
      this.#setWorld(node, pose.position, pose.rotation);
      this.model.updateWires();
      const held = grips(pose);
      const main = held[side];
      if (main !== undefined) {
        this.#guide(side, main, held[other]);
      }
    };
    const travel = function* (from: ItemPose, to: ItemPose, seconds: number, arch: number): Script {
      yield* during(seconds, (share) => {
        const part = ease(share);
        const position = Vector3.Lerp(from.position, to.position, part);
        position.y += arch * Math.sin(Math.PI * part);
        place({ position, rotation: Quaternion.Slerp(from.rotation, to.rotation, part) });
      });
    };
    const clear: ItemPose = {
      position: home.position.add(out.scale(isBig ? 0.16 : 0.12)),
      rotation: home.rotation,
    };
    // Mała część trafia przed oczy Pixa, żeby gracz zobaczył ją z bliska.
    const view = (): ItemPose => ({
      position: before(actor.puppet, side === 'left' ? 0.12 : -0.12, 0, 0.5).addInPlaceFromFloats(
        0,
        home.position.y + 0.17 - before(actor.puppet, 0, 0, 0).y,
        0,
      ),
      rotation: orient(facing(actor.puppet, 0.25, 0.35, -1), facing(actor.puppet, 0, 1, 0.45)),
    });
    const first = isRemoving ? home : isLeaning || isOnTray ? away : this.#fromBag();
    this.#setWorld(node, first.position, first.rotation);
    const gripOf = (hand: Side) => (): Grip => grips(this.#worldOf(entry))[hand] ?? this.#steady(home.position);
    yield* this.#reach(side, 0.42, gripOf(side));
    if (isBig) {
      yield* this.#reach('left', 0.28, gripOf('left'));
    }
    if (isRemoving) {
      // Podzespół drgnie w gnieździe, zanim wyjdzie. Od tej chwili jest już osobną rzeczą.
      yield* during(0.2, (share) => {
        place({
          position: home.position.add(out.scale(0.006 * Math.abs(Math.sin(share * 9)))),
          rotation: home.rotation,
        });
      });
      commit();
      yield* travel(home, clear, isBig ? 0.5 : 0.36, 0);
      if (isBig) {
        yield* travel(clear, away, isPiled ? 1.2 : 0.95, 0.12);
      } else {
        const shown = view();
        yield* travel(clear, shown, 0.38, 0.03);
        yield* during(0.35, () => {
          place(shown);
        });
        yield* travel(shown, away, 0.65, 0.08);
      }
      this.#setWorld(node, away.position, away.rotation);
    } else {
      if (isBig) {
        yield* travel(first, clear, isPiled ? 1.2 : 0.9, 0.12);
      } else {
        const shown = view();
        yield* travel(first, shown, 0.5, 0.06);
        yield* travel(shown, clear, 0.42, 0.04);
      }
      yield* travel(clear, home, 0.35, 0);
      commit();
      this.#slots.delete(work.path);
      if (this.#pile.at(-1) === work.path) {
        this.#pile.pop();
      }
      this.#setWorld(node, home.position, home.rotation);
    }
    yield* (release(actor, 0.22, ['left', 'right'], true));
    this.model.updateWires();
  }

  /** Klapa na zawiasie: dłoń prowadzi jej wolny brzeg po łuku, a klapa zostaje przy obudowie. */
  *#swing(entry: ModelNode, hinge: Hinge, isRemoving: boolean, commit: () => void): Script {
    const { node } = entry;
    node.setEnabled(true);
    swingHinge(entry, hinge, isRemoving ? 0 : 1);
    const { half, offset } = localBounds(node);
    const [px, , pz] = hinge;
    // Wolny brzeg leży po przeciwnej stronie środka niż zawias.
    const free = new Vector3(2 * offset.x - px, offset.y + half.y * 0.5, 2 * offset.z - pz);
    const middle = Vector3.TransformCoordinates(offset, node.computeWorldMatrix(true));
    const side = this.#sideFor(middle);
    const sign = side === 'left' ? 1 : -1;
    const grip = (): Grip => ({
      point: Vector3.TransformCoordinates(free, node.computeWorldMatrix(true)),
      fingers: facing(this.#actor.puppet, -sign * 0.3, -0.5, 0.8),
      thumb: facing(this.#actor.puppet, -sign * 0.8, 0.5, 0),
      curl: 0.4,
    });
    yield* this.#reach(side, 0.4, grip);
    yield* during(0.7, (share) => {
      const part = ease(share);
      swingHinge(entry, hinge, isRemoving ? part : 1 - part);
      this.#guide(side, grip());
    });
    commit();
    yield* (release(this.#actor, 0.2, [side], true));
  }

  /** Część bierze się zza pleców, z plecaka, gdy nie leży już na tacce. */
  #fromBag(): ItemPose {
    const { puppet } = this.#actor;
    return {
      position: before(puppet, -0.3, 0.72, 0.12),
      rotation: Quaternion.RotationAxis(Vector3.Up(), puppet.walker.yaw),
    };
  }

  /** Zabiera z tacki to, co gracz schował do plecaka. */
  clearTray(): void {
    const { store, uid } = this.#options;
    const steps = workSteps(store, uid);
    const covers = new Set(steps.filter(({ step }) => step.item === undefined).map(({ path }) => path));
    for (const path of [...this.#slots.keys(), ...this.#pile.filter((id) => !covers.has(id))]) {
      if (steps.find((step) => step.path === path)?.isOff !== false) {
        for (const { node } of this.#nodesOf(path)) {
          node.setEnabled(false);
        }
      }
    }
    this.#slots.clear();
    this.#pile.splice(0, this.#pile.length, ...this.#pile.filter((id) => covers.has(id)));
  }
}

type Hinge = NonNullable<ModelNode['info']['hinge']>;
type Bounds = ReturnType<typeof localBounds>;

/** Łuk klucza w radianach w każdą stronę. */
const SWING = 0.42;
/** Szczęki klucza w jego układzie. */
const JAW = new Vector3(0, 0.041, 0.182);

function riseFor(half: Vector3): number {
  return half.y * 2 + STANDS.turntable < RAISED_TOP - 0.06 ? STANDS.turntableTall : STANDS.turntable;
}

function placeDirection(place: Pick<WorkPlace, 'position' | 'yaw'>, x: number, z: number): Vector3 {
  return placeAt(place, x, 0, z).subtractInPlace(placeAt(place, 0, 0, 0));
}

/** Klucz leży w płaszczyźnie prostopadłej do sworznia. Rękojeść jest po stronie Pixa. */
function wrenchPose({ puppet }: Actor, bolt: Vector3, out: Vector3, angle: number): ItemPose {
  let along = facing(puppet, 0.35, 0, 1);
  along = along.subtract(out.scale(Vector3.Dot(along, out)));
  if (along.lengthSquared() < 0.1) {
    along = facing(puppet, 0.4, 0.9, 0).subtract(out.scale(Vector3.Dot(facing(puppet, 0.4, 0.9, 0), out)));
  }
  const turned = along.normalize().applyRotationQuaternion(Quaternion.RotationAxis(out, angle));
  const rotation = orient(turned, out);
  return { rotation, position: bolt.subtract(JAW.applyRotationQuaternion(rotation)) };
}

/** Ustawia klapę między zamkniętą (0) a otwartą (1). */
function swingHinge({ node, rest }: ModelNode, [px, py, pz, ax, ay, az, degrees]: Hinge, share: number): void {
  const turn = Quaternion.RotationAxis(new Vector3(ax, ay, az), ((degrees * Math.PI) / 180) * share);
  const pivot = new Vector3(px, py, pz);
  const shift = pivot.subtract(pivot.applyRotationQuaternion(turn)).applyRotationQuaternionInPlace(rest.rotation);
  node.position.copyFrom(rest.position).addInPlace(shift);
  (node.rotationQuaternion ??= new Quaternion()).copyFrom(rest.rotation.multiply(turn));
  node.computeWorldMatrix(true);
}

const TONES = {
  ready: new Color3(0.2, 0.85, 1),
  chosen: new Color3(1, 0.85, 0.35),
  blocked: new Color3(1, 0.35, 0.3),
} as const;

/** Pochylenie, przy którym głowa Pixa nie wchodzi nad miejsce pracy. Resztę drogi robi ramię. */
function calm(stance: Stance): Stance {
  return { ...stance, tilt: Math.min(0.3, stance.tilt), lean: Math.min(0.13, stance.lean) };
}

function boundsOf(node: TransformNode): { center: Vector3; extendSizeWorld: Vector3 } {
  // Tylko własne siatki: wyjęta z płyty pamięć leży na tacce i nie może przesuwać jej środka.
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.negate();
  for (const mesh of node.getChildMeshes(true)) {
    if (!mesh.name.endsWith(' wire')) {
      mesh.computeWorldMatrix(true);
      const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(minimumWorld);
      max.maximizeInPlace(maximumWorld);
    }
  }
  return { center: Vector3.Center(min, max), extendSizeWorld: max.subtract(min).scaleInPlace(0.5) };
}

function middleOf({ node }: ModelNode): Vector3 {
  node.computeWorldMatrix(true);
  return boundsOf(node).center;
}

/** Wymiary i środek elementu w jego własnym układzie, bez obrotu urządzenia. */
function localBounds(node: TransformNode): { half: Vector3; offset: Vector3 } {
  const inverse = node.computeWorldMatrix(true).clone().invert();
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = low.negate();
  for (const mesh of node.getChildMeshes(false)) {
    if ((mesh.parent !== node && !mesh.isEnabled()) || mesh.name.endsWith(' wire')) {
      continue;
    }
    const toLocal = mesh.computeWorldMatrix(true).multiply(inverse);
    for (const corner of mesh.getBoundingInfo().boundingBox.vectors) {
      const point = Vector3.TransformCoordinates(corner, toLocal);
      low.minimizeInPlace(point);
      high.maximizeInPlace(point);
    }
  }
  return { half: high.subtract(low).scaleInPlace(0.5), offset: Vector3.Center(low, high) };
}

function sizeOf(model: SalvageModel): Vector3 {
  const { min, max } = model.root.getHierarchyBoundingVectors(true);
  return max.subtract(min).scaleInPlace(0.5);
}

