import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ease, type Puppet } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import { before, facing } from '../home/gestures.js';
import { itemsIn } from '../items/store.js';
import { shortestAngle } from '../movement.js';
import type { MedusaSwarm } from '../npc/medusaSwarm.js';
import type { MedusaUnit } from '../npc/medusaUnit.js';
import { ScanEffects } from '../npc/scanEffects.js';
import { castToSurface, type SurfaceHeight } from '../npc/scanRay.js';
import { between, type Random } from '../random.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';
import { EMP, empMode, targetProblem, type EmpMode } from './empRules.js';

const CYAN = new Color3(0.12, 0.95, 0.88);
const PALE = new Color3(0.6, 1, 0.96);
/** Model w dłoni jest trochę większy niż na stole, żeby było go widać z kamery gry. */
const SIZE = 1.3;
/** Uchwyt nad spodem modelu i środek przesłony, w metrach pliku. */
const GRIP = new Vector3(0, 0.243, -0.005);
const MUZZLE = new Vector3(0, 0.1, 0.13);
const SPARKS = 7;
const CAPACITY = 320;
const RING_SIDES = 26;

export interface EmpWorld {
  scene: Scene;
  state: StoryState;
  library: SalvageLibrary;
  medusas: MedusaSwarm;
  ui: Pick<StoryUi, 'toast'>;
  puppet: Puppet;
  hand: () => TransformNode | undefined;
  body: TransformNode;
  register: (meshes: readonly AbstractMesh[]) => void;
  surfaceAt: SurfaceHeight;
  random: Random;
  /** Pix właśnie otrząsnął się po porażeniu samego siebie. */
  onRecovered: () => void;
  save: () => void;
}

type Action =
  | { kind: 'pulse'; time: number; center?: Vector3 }
  | { kind: 'beam'; time: number; unit: MedusaUnit; aim: Vector3; isLost: boolean };

/** EMP w dłoni Pixa: impuls we wszystkie strony albo skupiony strumień w jedną Medusę. */
export class EmpTool {
  readonly #world: EmpWorld;
  readonly #effects: ScanEffects;
  #shown: { uid: string; loose: LooseItem; mode: EmpMode } | undefined;
  #isLoading = false;
  #action: Action | undefined;
  #shock = 0;
  #time = 0;
  #isVisible = true;

  constructor(world: EmpWorld) {
    this.#world = world;
    this.#effects = new ScanEffects(world.scene, CAPACITY);
  }

  get #uid(): string | undefined {
    return itemsIn(this.#world.state.bin.store, 'pix').find(([, { def }]) => def === 'emp')?.[0];
  }

  /** Sposób działania EMP w dłoni albo undefined, gdy Pix go nie trzyma. */
  get mode(): EmpMode | undefined {
    const uid = this.#uid;
    const { store, emp } = this.#world.state.bin;
    const fitted = uid === undefined ? undefined : empMode(store, uid);
    return fitted === 'beam' && emp.isWide ? 'pulse' : fitted;
  }

  /** Z modułem skupiającym gracz wybiera: jeden cel albo cały obszar razem z Pixem. */
  get canSwitch(): boolean {
    const uid = this.#uid;
    return uid !== undefined && empMode(this.#world.state.bin.store, uid) === 'beam';
  }

  /** Sekundy do następnego użycia. */
  get wait(): number {
    const { emp, clock } = this.#world.state.bin;
    return Math.max(0, emp.readyAt - clock);
  }

  /** Pix poraził sam siebie i przez chwilę nic nie może zrobić. */
  get isShocked(): boolean {
    return this.#shock > 0;
  }

  get shockLeft(): number {
    return this.#shock;
  }

  get isActing(): boolean {
    return this.#action !== undefined;
  }

  /** Śmierć albo zmiana miejsca kończy porażenie i strzał. */
  reset(): void {
    this.#shock = 0;
    this.#action = undefined;
    this.#relax(1);
  }

  /** Impuls obszarowy. Zwraca false, gdy EMP się ładuje. */
  pulse(): boolean {
    const { state, ui } = this.#world;
    if (this.#action !== undefined || this.isShocked) {
      return false;
    }
    if (this.wait > 0) {
      ui.toast('emp.charging');
      return false;
    }
    state.bin.emp.readyAt = state.bin.clock + EMP.pulse.cooldown;
    this.#action = { kind: 'pulse', time: 0 };
    cue('emp.charge', this.#world.puppet.walker);
    return true;
  }

  /** Medusa w miejscu dotknięcia. `project` zwraca miejsce na ekranie od −1 do 1. */
  unitAt(
    point: { x: number; y: number },
    aspect: number,
    isTouch: boolean,
    project: (point: Vector3) => { x: number; y: number },
  ): MedusaUnit | undefined {
    let best: MedusaUnit | undefined;
    let bestDistance = (isTouch ? EMP.pickTouch : EMP.pick) * 2;
    for (const unit of this.#world.medusas.units) {
      const at = project(unit.node.position);
      const distance = Math.hypot((at.x - point.x) * aspect, at.y - point.y);
      if (distance < bestDistance) {
        best = unit;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Jeden strzał w wybraną Medusę. Przy nieważnym celu pokazuje przyczynę. */
  shoot(unit: MedusaUnit): boolean {
    const { state, ui } = this.#world;
    if (this.#action !== undefined) {
      return false;
    }
    const problem = targetProblem(this.#lookAt(unit), this.wait);
    if (problem !== undefined) {
      ui.toast(problem);
      return false;
    }
    state.bin.emp.readyAt = state.bin.clock + EMP.beam.cooldown;
    this.#action = { kind: 'beam', time: 0, unit, aim: unit.node.position.clone(), isLost: false };
    cue('emp.charge', this.#world.puppet.walker);
    return true;
  }

  /** Najbliższa Medusa, w którą da się teraz trafić, dla przycisku na ekranie. */
  shootNearest(): void {
    const { medusas, ui, puppet } = this.#world;
    if (this.wait > 0) {
      ui.toast('emp.charging');
      return;
    }
    const { x, z } = puppet.walker;
    const [target] = medusas.units
      .filter((unit) => targetProblem(this.#lookAt(unit), 0) === undefined)
      .sort(
        (a, b) =>
          Math.hypot(a.patrol.x - x, a.patrol.z - z) - Math.hypot(b.patrol.x - x, b.patrol.z - z),
      );
    if (target === undefined) {
      ui.toast('emp.noTarget');
    } else {
      this.shoot(target);
    }
  }

  #lookAt({ node, brain }: MedusaUnit): { distance: number; isBlocked: boolean; isStunned: boolean } {
    const { puppet, surfaceAt } = this.#world;
    const eye = before(puppet, 0, 1.25, 0);
    const way = node.position.subtract(eye);
    const reach = way.length();
    const isBlocked = castToSurface(eye, way.normalize(), reach - 0.5, surfaceAt, new Vector3());
    return {
      distance: Math.hypot(node.position.x - eye.x, node.position.z - eye.z),
      isBlocked,
      isStunned: brain.isStunned,
    };
  }

  /** `canShow` jest false, gdy ręce Pixa są zajęte czymś innym. */
  update(dt: number, canShow: boolean): void {
    this.#time += dt;
    this.#isVisible = canShow;
    this.#effects.begin();
    if (!canShow && this.#action?.kind === 'beam') {
      this.#action = undefined;
      this.#relax(1);
    }
    const action = this.#action;
    if (action?.kind === 'pulse') {
      this.#updatePulse(action, dt);
    } else if (action?.kind === 'beam') {
      this.#updateBeam(action, dt);
    } else if (this.#shock <= 0 && canShow) {
      this.#relax(1 - Math.exp(-9 * dt));
    }
    this.#updateShock(dt);
    this.#drawStuns();
    this.#effects.end(this.#time);
    void this.#keepModel();
  }

  #updatePulse(action: Extract<Action, { kind: 'pulse' }>, dt: number): void {
    const { puppet, medusas, random, state } = this.#world;
    const { charge, wave, radius, stun, self } = EMP.pulse;
    action.time += dt;
    const raise = ease(Math.min(1, action.time / 0.35));
    // Pix unosi EMP przed siebie oburącz, jakby bał się tego, co za chwilę zrobi.
    this.#hold(before(puppet, -0.05, 1.12, 0.52), facing(puppet, 0, 0.1, 1), raise);
    puppet.pose.crouch = 0.05 * raise;
    if (action.time < charge) {
      const at = this.#muzzle();
      const share = action.time / charge;
      this.#ring(at, 0.75 - 0.55 * share, 0.02 + 0.03 * share, 0.6 + 1.6 * share, 0);
      this.#sparks(at, 0.22, 3, 0.8 * share);
      return;
    }
    if (action.center === undefined) {
      const center = before(puppet, 0, 1.05, 0.4);
      action.center = center;
      cue('emp.pulse', center);
      const { x, z } = puppet.walker;
      const hit = medusas.stunAround({ x, z }, radius, () => between(random, stun));
      for (const { node } of hit) {
        cue('medusa.stunned', node.position);
      }
      this.#shock = self;
      // Pierwsze porażenie liczy się także bez trafionej Medusy.
      if (state.arc.shock === 'none') {
        state.arc.shock = 'felt';
      }
      cue('emp.shock', center);
      state.bin.emp.isHeld = true;
      this.#world.save();
    }
    const share = Math.min(1, (action.time - charge) / wave);
    for (const lag of [0, 0.14, 0.28]) {
      const part = Math.max(0, share - lag);
      if (part > 0) {
        this.#ring(action.center, radius * part, 0.09, 2.4 * (1 - part), 0);
        this.#ring(action.center, radius * part * 0.92, 0.05, 1.3 * (1 - part), 0.9);
      }
    }
    if (share >= 1) {
      this.#action = undefined;
    }
  }

  #updateBeam(action: Extract<Action, { kind: 'beam' }>, dt: number): void {
    const { puppet } = this.#world;
    const { charge, hold, fade, range, stun } = EMP.beam;
    const { walker, pose } = puppet;
    const before_ = action.time;
    action.time += dt;
    const { unit, aim } = action;
    if (action.time < charge + hold && !action.isLost) {
      aim.copyFrom(unit.node.position);
    }
    // Tułów obraca się za celem. Gdy Pix idzie, nogi idą dalej, a skręca się tylko góra ciała.
    const turn = shortestAngle(walker.yaw, Math.atan2(aim.x - walker.x, aim.z - walker.z));
    const isWalking = Math.hypot(walker.velocityX, walker.velocityZ) > 0.3;
    if (!isWalking) {
      walker.yaw += turn * (1 - Math.exp(-14 * dt));
    }
    const twist = isWalking ? Math.max(-0.9, Math.min(0.9, turn)) : 0;
    pose.twist += (twist - pose.twist) * (1 - Math.exp(-12 * dt));
    const end = charge + hold + fade;
    const raise = Math.min(1, action.time / 0.16) * Math.min(1, Math.max(0, (end + 0.15 - action.time) / 0.25));
    const shoulder = before(puppet, -0.2, 1.05, 0);
    const way = aim.subtract(shoulder).normalize();
    this.#hold(shoulder.add(way.scale(0.62)), way, ease(raise));
    pose.headPitch = -0.35 * raise * Math.max(0, way.y);
    const from = this.#muzzle();
    if (action.time < charge) {
      this.#ring(from, 0.3 - 0.2 * (action.time / charge), 0.02, 2, 0, way);
      this.#sparks(from, 0.12, 2, 0.8);
      return;
    }
    if (before_ < charge) {
      const { distance, isBlocked } = this.#lookAt(unit);
      cue('emp.beam', from);
      if (isBlocked || distance > range + 1.5) {
        // Cel schował się w ostatniej chwili. Strumień kończy się na przeszkodzie.
        action.isLost = true;
        this.#world.ui.toast(isBlocked ? 'emp.blocked' : 'emp.far');
        const hit = new Vector3();
        if (castToSurface(from, way, range, this.#world.surfaceAt, hit)) {
          aim.copyFrom(hit);
        }
      } else {
        unit.brain.stun(stun);
        cue('medusa.stunned', aim);
      }
    }
    const left = action.time < charge + hold ? 1 : Math.max(0, 1 - (action.time - charge - hold) / fade);
    if (left > 0) {
      const flicker = 0.85 + 0.15 * Math.sin(this.#time * 70);
      this.#effects.beam(from, 0.17 * left, aim, 0.15 * left, CYAN, 2.4 * left * flicker);
      this.#effects.beam(from, 0.05 * left, aim, 0.045 * left, PALE, 6 * left);
      // Okręgi biegną wzdłuż strumienia od głowicy do celu.
      for (let i = 0; i < 4; i++) {
        const share = (this.#time * 2.6 + i / 4) % 1;
        const swell = Math.sin(Math.PI * share);
        this.#ring(Vector3.Lerp(from, aim, share), 0.12 + 0.26 * swell, 0.018, 1.5 * left * swell, 0, way);
      }
      this.#sparks(aim, 0.55, 5, left);
    }
    if (action.time > end + 0.15) {
      this.#action = undefined;
    }
  }

  /** Paraliż: drżenie, iskry i pochylona głowa. Potem Pix prostuje się i odzyskuje sterowanie. */
  #updateShock(dt: number): void {
    if (this.#shock <= 0) {
      return;
    }
    const { puppet, state, onRecovered, save } = this.#world;
    const { pose } = puppet;
    this.#shock = Math.max(0, this.#shock - dt);
    const strength = Math.min(1, this.#shock / 0.5);
    const shake = (rate: number): number => Math.sin(this.#time * rate) * strength;
    pose.tilt = 0.05 * shake(47) + 0.08 * strength;
    pose.twist = 0.07 * shake(39);
    pose.headYaw = 0.1 * shake(53);
    pose.headPitch = 0.3 * strength + 0.05 * shake(61);
    pose.crouch = 0.07 * strength;
    this.#sparks(before(puppet, 0, 0.95, 0), 0.6, 5, strength);
    if (this.#shock > 0) {
      return;
    }
    Object.assign(pose, { tilt: 0, twist: 0, headYaw: 0, headPitch: 0, crouch: 0 });
    cue('emp.recover', puppet.walker);
    if (!state.bin.emp.hasLearned && state.health > 0) {
      state.bin.emp.hasLearned = true;
      save();
      onRecovered();
    }
  }

  /** Ogłuszone Medusy iskrzą, więc widać, że na razie nie są groźne. */
  #drawStuns(): void {
    for (const { brain, node } of this.#world.medusas.units) {
      if (brain.isStunned) {
        // Przed odzyskaniem sprawności iskry rzedną.
        this.#sparks(node.position, 1.15, SPARKS, Math.min(1, brain.stunLeft / 1.5));
      }
    }
  }

  // Rysowanie

  /** Krótkie, łamane wyładowania. Zmieniają kształt kilkanaście razy na sekundę, bez błysków ekranu. */
  #sparks(center: Vector3, radius: number, count: number, strength: number): void {
    const beat = Math.floor(this.#time * 14);
    const noise = (seed: number): number => {
      const value = Math.sin(seed * 127.1 + beat * 311.7 + center.x * 3.3) * 43758.5453;
      return (value - Math.floor(value)) * 2 - 1;
    };
    for (let i = 0; i < count; i++) {
      let from = center.add(new Vector3(noise(i), noise(i + 20), noise(i + 40)).scaleInPlace(radius * 0.7));
      for (let part = 0; part < 2; part++) {
        const seed = i * 7 + part * 3 + 60;
        const to = from.add(
          new Vector3(noise(seed), noise(seed + 1), noise(seed + 2)).scaleInPlace(radius * 0.55),
        );
        this.#effects.beam(from, 0.075, to, 0.03, CYAN, 3 * strength);
        this.#effects.beam(from, 0.02, to, 0.012, PALE, 7 * strength);
        from = to;
      }
    }
  }

  /** Okrąg z krótkich odcinków. Bez `normal` leży poziomo. */
  #ring(center: Vector3, radius: number, width: number, strength: number, lift: number, normal?: Vector3): void {
    if (strength <= 0.01 || radius <= 0.01) {
      return;
    }
    const axis = normal ?? Vector3.Up();
    const side = Vector3.Cross(axis, Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : Vector3.Up()).normalize();
    const other = Vector3.Cross(axis, side);
    const sides = radius < 0.6 ? 12 : RING_SIDES;
    const at = (index: number): Vector3 => {
      const angle = (index / sides) * 2 * Math.PI;
      return center
        .add(side.scale(Math.cos(angle) * radius))
        .addInPlace(other.scale(Math.sin(angle) * radius))
        .addInPlaceFromFloats(0, lift, 0);
    };
    for (let i = 0; i < sides; i++) {
      this.#effects.beam(at(i), width, at(i + 1), width, CYAN, strength);
    }
  }

  // Model w dłoni

  /** Dłoń na uchwycie. Kierunek emitera wyznacza `aim`. */
  #hold(point: Vector3, aim: Vector3, weight: number): void {
    const { right } = this.#world.puppet.pose;
    right.weight = weight;
    right.point.copyFrom(point);
    right.fingers.copyFrom(aim.scale(0.55).add(new Vector3(0, -0.75, 0))).normalize();
    right.thumb.copyFrom(aim);
    right.curl = 1;
    this.#aim.copyFrom(aim);
    this.#raise = weight;
  }

  readonly #aim = new Vector3(0, 0, 1);
  #raise = 0;

  #relax(share: number): void {
    if (this.#raise === 0) {
      return;
    }
    const { pose } = this.#world.puppet;
    this.#raise = this.#raise < 0.02 ? 0 : this.#raise * (1 - share);
    pose.right.weight = this.#raise;
    for (const key of ['twist', 'headPitch', 'crouch'] as const) {
      pose[key] = this.#raise === 0 ? 0 : pose[key] * (1 - share);
    }
  }

  #muzzle(): Vector3 {
    const node = this.#shown?.loose.node;
    return node?.isEnabled() === true
      ? node.position.add(MUZZLE.scale(SIZE).applyRotationQuaternionInPlace(node.rotationQuaternion ?? Quaternion.Identity()))
      : before(this.#world.puppet, -0.15, 1.05, 0.7);
  }

  /** Stawia model w dłoni. Wywoływać po animacji sceny, gdy kości mają już pozę tej klatki. */
  fit(): void {
    const shown = this.#shown;
    const { hand, body } = this.#world;
    const bone = hand();
    if (shown === undefined || bone === undefined) {
      return;
    }
    const { node } = shown.loose;
    node.setEnabled(this.#isVisible);
    const rest = body.absoluteRotationQuaternion;
    const flat = new Vector3(this.#aim.x, 0, this.#aim.z).length();
    const aimed = Quaternion.RotationYawPitchRoll(
      Math.atan2(this.#aim.x, this.#aim.z),
      -Math.atan2(this.#aim.y, flat),
      0,
    );
    const turn = Quaternion.Slerp(rest, aimed, Math.min(1, this.#raise * 1.2));
    node.scaling.setAll(SIZE);
    node.rotationQuaternion = turn;
    node.position
      .copyFrom(bone.getAbsolutePosition())
      .subtractInPlace(GRIP.scale(SIZE).applyRotationQuaternionInPlace(turn));
  }

  /** Wczytuje model po wzięciu EMP do ręki, a po zmianie nasadki wymienia go na nowy. */
  async #keepModel(): Promise<void> {
    const { library, state, register } = this.#world;
    const uid = this.#uid;
    // Wygląd zależy od założonego modułu, a nie od wybranego trybu.
    const mode = uid === undefined ? undefined : empMode(state.bin.store, uid);
    if (this.#shown !== undefined && (this.#shown.uid !== uid || this.#shown.mode !== mode)) {
      library.discard(this.#shown.loose);
      this.#shown = undefined;
    }
    if (uid === undefined || mode === undefined || this.#shown !== undefined || this.#isLoading) {
      return;
    }
    this.#isLoading = true;
    try {
      const loose = await library.loose(state.bin.store, uid);
      register([loose.mesh]);
      this.#shown = { uid, loose, mode };
    } catch (error) {
      console.error('Nie udało się wczytać EMP.', error);
    } finally {
      this.#isLoading = false;
    }
  }
}
