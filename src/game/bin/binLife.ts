import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Director } from '../animation/director.js';
import type { CameraRig } from '../cameraRig.js';
import type { GameScreen } from '../game.js';
import type { HomeLife } from '../home/homeLife.js';
import { frontSpot } from '../home/decorScripts.js';
import type { Interactions } from '../interactions.js';
import type { BagAction, BagContext, BagEntry } from '../items/bag.js';
import { examineItem, fixItem, readSchematic, sellItem } from '../items/bagActions.js';
import { ITEM_DEFS, type ItemId } from '../items/defs.js';
import { learnItem } from '../items/knowledge.js';
import { hasBagRoom, moveItem } from '../items/store.js';
import type { Obstacle } from '../movement.js';
import { createRandom } from '../random.js';
import { Bench } from '../salvage/bench.js';
import { handsBusy } from '../items/bag.js';
import { hasGraph } from '../salvage/graphs.js';
import { SalvageLibrary } from '../salvage/library.js';
import { Scavenger } from '../salvage/scavenger.js';
import { Trail } from '../story/trail.js';
import { facing } from '../home/gestures.js';
import type { Story } from '../story/story.js';
import type { StoryState } from '../story/state.js';
import type { BagActions } from '../../ui/inventoryView.js';
import { t } from '../../i18n/index.js';
import type { ViewArea } from '../view.js';
import { isInsideCave, type Cave } from '../layout.js';
import type { MedusaSwarm } from '../npc/medusaSwarm.js';
import type { Vec2 } from '../movement.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { cue } from '../audioEvents.js';
import { itemsIn } from '../items/store.js';
import { Danger, NOISE } from './danger.js';
import { Drops } from './drops.js';
import { Radios } from './radio.js';
import { Worn } from './worn.js';
import { EMP } from '../emp/empRules.js';
import { EmpTool } from '../emp/empTool.js';
import type { AtmosphereSource } from '../models.js';
import { OwlQuest } from '../owl/owlQuest.js';
import type { PixState } from '../owl/owlFlight.js';
import type { Workstation } from '../home/workstation.js';
import type { ToolState } from '../../ui/hud.js';
import { Station } from './station.js';
import { Arcade } from '../arcade/arcade.js';
import type { Population } from '../population.js';
import type { StoryProps } from '../story/storyProps.js';
import type { ArcScenes } from '../story/story.js';
import { OwnEyes } from '../animation/ownEyes.js';
import { VaultQuest } from '../story/vaultQuest.js';
import { ChargeStation } from '../story/chargeStation.js';
import { FrameQuest } from '../story/frameQuest.js';
import { MolOrders, NEWS } from '../story/molOrders.js';
import { isBlockedView, MolCompanion } from '../npc/molCompanion.js';
import type { RestoreContainer } from '../props/restoreContainer.js';
import type { WalkGrid } from '../movement.js';
import { LegsScene } from '../story/legsScene.js';
import { molTalk } from '../story/molQuest.js';
import { loadLongLeg } from '../npc/molLegs.js';
import { fitView } from '../framing.js';
import { isEmpWhole } from '../story/arc.js';
import type { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';

/** Zawartość pierwszego zrzutu: przewody, komputer i stare radio, które samo się włącza. */
const FIRST_CONTENTS: readonly ItemId[] = ['radio', 'pc', 'cables'];

/** Z tej odległości Pix sięga do stołu i do schowka w komodzie. */
const REACH = 3.2;

export interface BinWorldParts {
  scene: Scene;
  state: StoryState;
  /** Atlas Quality Lab wspólny ze stertami. */
  material: Material;
  director: Director;
  interactions: Interactions;
  ui: GameScreen;
  rig: CameraRig;
  home: HomeLife;
  story: Story;
  floorAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number) => number;
  clearance: (x: number, z: number) => number;
  register: (meshes: readonly AbstractMesh[]) => void;
  aspect: () => number;
  medusas: MedusaSwarm;
  population: Population;
  props: StoryProps;
  /** Koniec przewodu Pixa. */
  plugTip: () => Vector3;
  caves: readonly Cave[];
  /** Wejścia i drogi, których zrzut nie może zasypać. */
  exits: readonly Vec2[];
  /** Czy Pix dojdzie z obecnego miejsca do podanego. */
  canWalkTo: (at: Vec2) => boolean;
  pix: { node: TransformNode; meshes: readonly AbstractMesh[]; find: (name: string) => TransformNode | undefined };
  atmosphere: AtmosphereSource;
  /** Telefon dostaje mniejsze tekstury sowy i EMP. */
  isSmall: boolean;
  desk: Workstation;
  plug: () => { position: Vector3; rotation: Quaternion };
  grid: WalkGrid;
  /** Strażnik zszedł z miejsca, więc trasy Pixa mogą prowadzić przez platformę. */
  onWardenFree: () => void;
  /** Dom Patcha. */
  cave: Cave;
  container: RestoreContainer;
  containerPlace: Vec2 & { y: number; yaw: number };
  module: { place: (point: Vector3, yaw: number, size: number) => void; hide: () => void };
}

/** Co Pix robi w tej klatce. */
export interface PixPace {
  speed: number;
  pace: 'quiet' | 'run' | 'dash';
  /** Gracz steruje Pixem, więc mogą się zaczynać zdarzenia w świecie. */
  isFree: boolean;
  hasStarted: boolean;
  /** Wysokość obrazu w pikselach, do wyboru wariantu sowy. */
  pixelsHigh: number;
}

/** Życie Kosza dodane do fabuły: odzysk sprzętu, warsztat, schowek i czynności z plecaka. */
export class BinLife {
  readonly #world: BinWorldParts;
  readonly library: SalvageLibrary;
  readonly scavenger: Scavenger;
  readonly bench: Bench;
  readonly danger: Danger;
  readonly drops: Drops;
  readonly radios: Radios;
  readonly #worn: Worn;
  readonly owl: OwlQuest;
  readonly emp: EmpTool;
  readonly station: Station;
  readonly arcade: Arcade;
  readonly vault: VaultQuest;
  readonly legs: LegsScene;
  readonly charger: ChargeStation;
  readonly companion: MolCompanion;
  readonly frame: FrameQuest;
  readonly orders: MolOrders;
  /** Myśl Pixa po pierwszym impulsie czeka na bezpieczną chwilę. */
  #calmFor = 0;
  /** Sceny, które wywołuje fabuła. */
  readonly arc: ArcScenes;
  /** Sowa ma już program i czeka, aż Pix wstanie od stołu. */
  #wakes = false;
  readonly #trail = new Trail();
  readonly #random = createRandom((Date.now() % 1e9) + 1);

  constructor(world: BinWorldParts) {
    this.#world = world;
    const { scene, material, state, director, interactions, ui, rig, home, story } = world;
    const { floorAt, surfaceAt, clearance, register, aspect } = world;
    this.library = new SalvageLibrary(scene, material, world.atmosphere, world.isSmall);
    const save = (): void => {
      story.save();
    };
    const { medusas, caves, exits, canWalkTo, pix } = world;
    const isIndoors = (x: number, z: number): boolean =>
      caves.some((cave) => isInsideCave(cave, x, z, 0.5)) || surfaceAt(x, z) > floorAt(x, z) + 1;
    /** Sterta między miejscem a kamerą zasłoniłaby zrzut i drogę do niego. */
    const isHidden = (x: number, z: number): boolean => {
      const floor = floorAt(x, z);
      for (let step = 0.5; step < 6; step += 0.5) {
        if (surfaceAt(x + step, z + step) > floor + step + 0.3) {
          return true;
        }
      }
      return false;
    };
    this.danger = new Danger(scene, medusas, ({ x, z }) =>
      caves.some((cave) => isInsideCave(cave, x, z, 0)),
    );
    this.scavenger = new Scavenger({
      scene,
      state,
      library: this.library,
      material,
      director,
      interactions,
      ui,
      run: (action) => {
        void story.run(action);
      },
      frame: (shot) => {
        rig.frame(shot);
      },
      floorAt,
      surfaceAt,
      clearance,
      register,
      random: this.#random,
      save,
      onFind: (def) => this.#onFind(def),
      noise: (at, kind) => {
        this.danger.noise(at, NOISE[kind]);
      },
      radio: {
        add: (uid, at, subject, press) => {
          this.radios.addControls(uid, at, subject, press);
        },
        remove: (uid) => {
          this.radios.removeControls(uid);
        },
      },
      lure: {
        canStart: (uid) => this.danger.canLure(uid),
        start: (uid, loose) => {
          this.danger.startLure(uid, loose);
        },
      },
    });
    this.radios = new Radios({
      scene,
      state,
      swarm: medusas,
      interactions,
      ui,
      pix: () => director.puppet.walker,
      floorAt,
      clearance,
      spots: () => this.scavenger.spots,
      place: (uid, at) => this.scavenger.placeAt(uid, at),
      modelOf: (uid) => this.scavenger.modelOf(uid),
      smash: (uid, at) => {
        this.scavenger.smash(uid, at);
      },
      run: (action) => {
        void story.run(action);
      },
      save,
    });
    this.drops = new Drops({
      scene,
      state,
      library: this.library,
      scavenger: this.scavenger,
      floorAt,
      places: () => ({
        clearance,
        isIndoors: (x, z) => isIndoors(x, z) || isHidden(x, z) || !canWalkTo({ x, z }),
        exits,
        busy: interactions.spots.filter(({ x, z }) => {
          // Własny kafelek niesionej rzeczy chodzi razem z Pixem i niczego nie zajmuje.
          const { walker } = director.puppet;
          return x !== walker.x || z !== walker.z;
        }),
      }),
      register,
      random: this.#random,
      save,
      noise: (at, radius) => {
        ui.toast('toast.drop', 'quest');
        // Przy pierwszym zrzucie Medusy zwabia dopiero radio, żeby było widać, do czego lecą.
        if (state.arc.sawRadio) {
          this.danger.noise(at, radius, 2);
        }
      },
      scripted: () => {
        if (state.arc.sawRadio) {
          return undefined;
        }
        medusas.ignoresPix = true;
        return FIRST_CONTENTS;
      },
      isReady: () => state.arc.sawRadio || medusas.alert === 'none',
      onSettled: (uids) => {
        this.#startFirstRadio(uids);
      },
    });
    this.#worn = new Worn({
      store: () => state.bin.store,
      library: this.library,
      find: pix.find,
      body: pix.node,
      register,
    });
    this.bench = new Bench({
      state,
      director,
      home,
      library: this.library,
      scavenger: this.scavenger,
      rig,
      ui,
      register,
      save,
      aspect,
      eyes: new OwnEyes(pix.meshes),
      head: () => pix.find('Head')?.getAbsolutePosition() ?? pix.node.getAbsolutePosition(),
      onLaid: () => undefined,
      onTest: (def) => this.#onTest(def),
      onChanged: (def, path, isOn) => {
        this.owl.check();
        if (def === 'emp' && path === 'focus' && isOn) {
          ui.toast('emp.focusFitted', 'reward');
        }
      },
      onBuilt: () => undefined,
    });
    const isRoofed = (x: number, z: number): boolean =>
      caves.some((cave) => isInsideCave(cave, x, z, 1.2));
    this.owl = new OwlQuest({
      scene,
      state,
      library: this.library,
      isSmall: world.isSmall,
      director,
      home,
      ui,
      frame: (shot) => {
        rig.frame(shot);
      },
      register,
      clearBench: () => {
        this.bench.remove();
      },
      learn: () => {
        story.learn();
      },
      save,
      floorAt,
      surfaceAt,
      isIndoors: isRoofed,
      behindPix: (distance) => this.#trail.behind(director.puppet.walker, distance),
      landing: (near) => this.#landing(near),
    });
    this.emp = new EmpTool({
      scene,
      state,
      library: this.library,
      medusas,
      ui,
      puppet: director.puppet,
      hand: () => pix.find('Socket_Hand_R'),
      body: pix.node,
      register,
      surfaceAt,
      random: this.#random,
      onRecovered: () => {
        // Komentarz pada w bezpiecznej chwili, więc nie zatrzymuje ucieczki (#thinkOfPulse).
        this.#calmFor = 0;
      },
      save,
    });
    this.arcade = new Arcade({
      scene,
      library: this.library,
      director,
      interactions,
      rig,
      ui,
      run: (action) => {
        void story.run(action);
      },
      register,
      floorAt,
      atmosphere: world.atmosphere,
      isSmall: world.isSmall,
      aspect,
      head: () => pix.find('Head')?.getAbsolutePosition() ?? pix.node.getAbsolutePosition(),
      canPlay: () => !handsBusy(state),
    });
    this.station = new Station({
      state,
      desk: world.desk,
      pose: director.puppet.pose,
      floor: () => director.puppet.walker.y,
      ui,
      owl: this.owl,
      plug: world.plug,
      back: () => facing(director.puppet, -0.35, 0.05, -1),
      save,
      library: this.library,
      scene,
      material,
      register,
    });
    this.vault = new VaultQuest({
      state,
      guardian: world.population.guardian,
      bench: this.bench,
      library: this.library,
      director,
      actor: () => home.actor,
      ui,
      register,
      frame: (shot) => {
        rig.frame(shot);
      },
      plug: world.plugTip,
      connect: (from, to) => {
        world.props.connect(from, to);
      },
      disconnect: () => {
        world.props.disconnect();
      },
      free: () => {
        const walk = world.population.freeWarden(() => director.puppet.walker);
        world.onWardenFree();
        return walk;
      },
      learn: () => {
        story.learn();
      },
      save,
    });
    const { mol } = world.population;
    this.legs = new LegsScene({
      state,
      mol,
      home,
      bench: this.bench,
      library: this.library,
      director,
      ui,
      register,
      plug: world.plugTip,
      connect: (from, to) => {
        world.props.connect(from, to);
      },
      disconnect: () => {
        world.props.disconnect();
      },
      orbit: (view) => {
        rig.orbit =
          view === undefined
            ? undefined
            : fitView(view, { points: view.points, aspect: aspect(), least: view.least });
      },
      loadLegs: async () => {
        if (!mol.hasLongLegs) {
          register(mol.attachLegs(await loadLongLeg(scene, world.atmosphere, world.isSmall)));
        }
      },
      learn: () => {
        story.learn();
      },
      save,
    });
    /** Kadr na podane punkty z kierunku kamery gry. */
    const show = (pitch: number, yaw: number) => (points?: readonly Vector3[]): void => {
      rig.orbit = points === undefined ? undefined : fitView({ yaw, pitch }, { points, aspect: aspect(), least: 2.6 });
    };
    this.charger = new ChargeStation({
      scene,
      state,
      library: this.library,
      director,
      interactions,
      actor: () => home.actor,
      ui,
      run: (action) => {
        void story.run(action);
      },
      register,
      frame: (points) => {
        rig.orbit = points === undefined ? undefined : fitView({ yaw: 0.62, pitch: 0.5 }, { points, aspect: aspect(), area: ui.card.area, least: 2.2 });
      },
      save,
    });
    const isRoofedAt = ({ x, z }: Vec2): boolean => caves.some((cave) => isInsideCave(cave, x, z, 0)) || surfaceAt(x, z) > floorAt(x, z) + 1.9;
    this.companion = new MolCompanion({
      mol,
      arc: state.arc,
      grid: world.grid,
      home: world.cave,
      pix: () => director.puppet.walker,
      // Patch wie tylko o tych Medusach, które już kogoś szukają, i tylko z bliska.
      threats: () => medusas.units.filter(({ brain }) => brain.mode === 'chase' || brain.mode === 'search').map(({ patrol }) => ({ x: patrol.x, z: patrol.z })),
      isCovered: (from, to) => isBlockedView(from, to, surfaceAt, floorAt(to.x, to.z) + 1.5),
      isRoofed: isRoofedAt,
      tell: (news) => {
        ui.toast(NEWS[news], news === 'home' || news === 'arrived' ? 'quest' : 'info');
        story.save();
      },
    });
    mol.guide = (dt, view) => {
      this.companion.update(dt, view);
    };
    this.frame = new FrameQuest({
      state,
      container: world.container,
      place: world.containerPlace,
      library: this.library,
      director,
      interactions,
      actor: () => home.actor,
      mol,
      companion: this.companion,
      ui,
      run: (action) => {
        void story.run(action);
      },
      register,
      module: world.module,
      frame: show(0.72, Math.PI / 4),
      makeRoom: (isOn) => {
        world.population.squeezePix(isOn);
      },
      learn: () => {
        story.learn();
      },
      save,
    });
    this.orders = new MolOrders({
      scene,
      interactions,
      companion: this.companion,
      mol,
      ui,
      floorAt,
      helpHere: () => {
        const release = interactions.get('frame release');
        const { walker } = director.puppet;
        if (release?.label?.() === undefined || !world.container.shape.contains(walker.x, walker.z, 1.5)) {
          return false;
        }
        release.perform();
        return true;
      },
    });
    void this.bench.restore();
    this.legs
      .restore()
      .then(() => {
        if (state.arc.mol.isOut && state.arc.legs.isDone) {
          this.companion.start({ x: state.arc.mol.x, z: state.arc.mol.z });
        }
      })
      .catch((error: unknown) => {
      console.error('Nie udało się dopasować nóg Patcha.', error);
    });
    this.arc = {
      guardian: { label: () => this.vault.label(), use: () => this.vault.use() },
      mol: molTalk({
        state,
        legs: this.legs,
        ui,
        learn: () => {
          story.learn();
        },
        takeOut: () => {
          this.companion.start();
          story.save();
        },
      }),
    };
    this.#addStash();
  }

  get #state(): StoryState {
    return this.#world.state;
  }

  get obstacles(): readonly Obstacle[] {
    return this.scavenger.obstacles;
  }

  /** Duży sprzęt w rękach, który spowalnia Pixa. */
  get carried(): ItemId | undefined {
    return this.scavenger.carried?.def;
  }

  /** Wolne miejsce na podłodze obok Pixa, na którym sowa może usiąść. */
  #landing(near: Vec2): Vec2 | undefined {
    const { clearance, director } = this.#world;
    const { walker } = director.puppet;
    const start = Math.atan2(near.x - walker.x, near.z - walker.z);
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.7, -1.7, 2.4, -2.4, Math.PI]) {
      for (const reach of [1.25, 1.7]) {
        const spot = {
          x: walker.x + Math.sin(start + turn) * reach,
          z: walker.z + Math.cos(start + turn) * reach,
        };
        if (clearance(spot.x, spot.z) > 0.45) {
          return spot;
        }
      }
    }
    return undefined;
  }

  get #pix(): PixState {
    const { walker } = this.#world.director.puppet;
    const speed = Math.hypot(walker.velocityX, walker.velocityZ);
    return { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw, speed };
  }

  /** Próba przy stole. Sowa bez programu jeszcze się nie obudzi. */
  #onTest(def: ItemId): { note?: 'owl.needsSoftware'; leaves?: boolean } | undefined {
    if (def !== 'owlBody') {
      return undefined;
    }
    this.owl.diagnose();
    this.owl.check();
    const { stage } = this.#state.bin.owl;
    if (stage === 'flashed') {
      this.#wakes = true;
      return { leaves: true };
    }
    return stage === 'complete' ? { note: 'owl.needsSoftware' } : undefined;
  }

  /** Przyciski EMP i sowy na ekranie. */
  get tools(): ToolState {
    const { mode, wait } = this.emp;
    return {
      emp:
        mode === undefined
          ? undefined
          : {
              wait,
              total: mode === 'pulse' ? EMP.pulse.cooldown : EMP.beam.cooldown,
              mode: this.emp.canSwitch ? mode : undefined,
            },
      owl: this.owl.isAwake ? { isActive: this.owl.isActive } : undefined,
    };
  }

  /** Zmienia tryb EMP z założonym modułem: jeden cel albo cały obszar. */
  switchEmp(): void {
    if (!this.emp.canSwitch) {
      return;
    }
    const { emp } = this.#state.bin;
    emp.isWide = !emp.isWide;
    cue('step.latch');
    this.#world.ui.toast(emp.isWide ? 'emp.wide' : 'emp.narrow');
    this.#world.story.save();
  }

  /** Przycisk EMP: impuls albo strzał w najbliższą Medusę. */
  useEmp(): void {
    const { mode } = this.emp;
    if (mode === undefined || handsBusy(this.#state)) {
      return;
    }
    if (mode === 'pulse') {
      this.emp.pulse();
    } else {
      this.emp.shootNearest();
    }
  }

  /**
   * Pierwszy zrzut: radio samo się włącza, zlatują do niego dwie Medusy i strzelają, aż ucichnie.
   * Pix mówi potem dwa zdania i nic więcej, bez wskazówki, do czego to się może przydać.
   */
  #startFirstRadio(uids: readonly string[]): void {
    const { state, story } = this.#world;
    const uid = uids.find((id) => state.bin.store.all[id]?.def === 'radio');
    const loose = uid === undefined ? undefined : this.scavenger.modelOf(uid);
    if (state.arc.sawRadio || uid === undefined || loose === undefined) {
      this.#world.medusas.ignoresPix = false;
      return;
    }
    cue('device.start', loose.node.position);
    this.radios.start(uid, loose, {
      range: 400,
      most: 2,
      onGone: () => {
        state.arc.sawRadio = true;
        story.save();
        this.#afterRadio = 3.2;
      },
    });
  }

  #afterRadio: number | undefined;
  #peace = 7;

  /** Cisza po radiu. Dwie kwestie padają raz, gdy nikt akurat nie ściga Pixa. */
  #wonder(dt: number, isFree: boolean): void {
    const { medusas } = this.#world;
    if (medusas.ignoresPix && this.#afterRadio === undefined && !this.drops.isActive && !this.radios.isAnyOn) {
      // Medusy odleciały, a Pix już się odezwał. Od teraz znów trzeba uważać.
      this.#peace -= dt;
      medusas.ignoresPix = this.#peace > 0;
    }
    if (this.#afterRadio === undefined || !isFree) {
      return;
    }
    this.#afterRadio -= dt;
    if (this.#afterRadio > 0) {
      return;
    }
    this.#afterRadio = undefined;
    const { ui, story } = this.#world;
    void story.run(() =>
      ui.say([
        { speaker: 'pix', key: 'pix.radio1' },
        { speaker: 'pix', key: 'pix.radio2' },
      ]),
    );
  }

  toggleOwl(): void {
    this.owl.toggle(this.#pix);
  }

  update(
    dt: number,
    view: ViewArea,
    { speed, pace, isFree, hasStarted, pixelsHigh }: PixPace,
  ): void {
    this.arcade.update(dt, view);
    this.orders.update(dt);
    this.#trail.record(this.#world.director.puppet.walker);
    this.owl.update(
      dt,
      view,
      pixelsHigh,
      this.#pix,
      this.#world.medusas.units.map(({ node }) => node.position),
      this.#world.rig.orbit !== undefined,
    );
    this.emp.update(dt, !this.#world.director.isActive && !handsBusy(this.#state));
    if (hasStarted) {
      this.#state.bin.clock += dt;
    }
    this.#thinkOfPulse(dt, isFree && hasStarted);
    this.#wonder(dt, isFree && hasStarted);
    this.radios.update(dt);
    this.scavenger.update(dt, view, speed);
    this.bench.update(dt);
    const { walker } = this.#world.director.puppet;
    this.danger.update(dt, walker, isFree ? pace : 'quiet');
    const isOutside = !this.#world.caves.some((cave) => isInsideCave(cave, walker.x, walker.z, 0));
    this.drops.update(dt, walker, view, isFree && hasStarted && isOutside);
  }

  /**
   * Pierwszy impuls poraził też Pixa. Mówi o tym raz: od razu, a podczas pościgu tylko krótką myślą
   * na ekranie. Zapis albo śmierć przed tą chwilą niczego nie gubi, bo stan `felt` zostaje.
   */
  #thinkOfPulse(dt: number, isFree: boolean): void {
    const { arc } = this.#state;
    const { ui, story, medusas } = this.#world;
    if (arc.shock !== 'felt' || !isFree || this.emp.isShocked) {
      return;
    }
    this.#calmFor += dt;
    if (this.#calmFor < 0.7) {
      return;
    }
    arc.shock = 'said';
    if (medusas.alert === 'none') {
      void story.run(async () => {
        await ui.say([{ speaker: 'pix', key: 'pix.pulse' }]);
        story.learn();
      });
    } else {
      ui.toast('pix.pulse', 'quest');
      story.learn();
      story.save();
    }
  }

  /** Rzeczy na ciele Pixa. Wywoływać, gdy kości mają już pozę tej klatki. */
  fitWorn(): void {
    this.#worn.update();
    this.emp.fit();
  }

  /** Trafienie, śmierć albo porażenie: Pix wypuszcza ciężar w bezpiecznym miejscu. */
  interrupt(): void {
    this.scavenger.release();
    this.emp.reset();
  }

  /** Po odrodzeniu Pixa u Patcha obaj są w domu. Na ciemnym ekranie nie widać przeskoku. */
  bringMolHome(): void {
    const [room] = this.#world.cave.rooms;
    if (this.companion.isOut && room !== undefined) {
      this.companion.stop({ x: (room.minX + room.maxX) / 2, z: (room.minZ + room.maxZ) / 2 });
    }
  }

  async openWorkshop(from?: string): Promise<void> {
    await this.bench.work(from);
    if (this.#wakes) {
      this.#wakes = false;
      await this.owl.wake();
    }
  }

  // Schowek

  #addStash(): void {
    const { home, interactions, ui } = this.#world;
    const sideboard = home.furniture('sideboard');
    const at = sideboard.at(0, 0.6, 0.45);
    interactions.add({
      id: 'home stash',
      kind: 'chest',
      subject: { id: 'home sideboard', name: 'name.sideboard' },
      x: at.x,
      y: at.y,
      z: at.z,
      pickRadius: 0.3,
      reach: 2.4,
      approach: frontSpot(sideboard, 0, 1.15),
      label: () => 'prompt.stash',
      perform: () => {
        ui.openStash();
      },
    });
  }

  // Plecak

  readonly bag: BagActions = {
    context: () => this.#context(),
    perform: (action, entry) => {
      this.#perform(action, entry);
    },
  };

  #context(): BagContext {
    const { home, director } = this.#world;
    const { walker } = director.puppet;
    const near = (id: 'bench' | 'sideboard'): boolean => {
      const { x, z } = home.furniture(id).node.getAbsolutePosition();
      return Math.hypot(walker.x - x, walker.z - z) < REACH;
    };
    return {
      isAtBench: near('bench'),
      isAtStash: near('sideboard'),
      isAtTrader: false,
      canDrop: true,
    };
  }

  #perform(action: BagAction, { uid, def, key, name }: BagEntry): void {
    const { ui, story } = this.#world;
    const { bin } = this.#state;
    if (uid === undefined || def === undefined) {
      if (key === 'battery' && action === 'use') {
        ui.useBattery();
      }
      return;
    }
    const x = t(name);
    const run = (task: () => Promise<void>): void => {
      ui.closePanels();
      void story.run(task);
    };
    switch (action) {
      case 'use':
        this.#use(uid, def);
        break;
      case 'mount':
        if (def === 'powerbank') {
          this.#wearPowerbank(uid);
          break;
        }
        run(() => this.openWorkshop(def === 'empFocus' ? this.#find('emp') : undefined));
        break;
      case 'unmount':
        moveItem(bin.store, uid, { in: 'bag' });
        bin.powerbank.isOn = false;
        ui.toast('powerbank.off');
        break;
      case 'dismantle':
        run(() => this.openWorkshop(hasGraph(def) ? uid : undefined));
        break;
      case 'repair':
        fixItem(this.#state, ui, uid, x);
        break;
      case 'examine':
        examineItem(this.#state, ui, uid, def);
        break;
      case 'stash':
        moveItem(bin.store, uid, { in: 'stash' });
        ui.toast('toast.stashed', 'info', { x });
        break;
      case 'take':
        if (ITEM_DEFS[def].isBig === true) {
          ui.closePanels();
          void this.scavenger.hold(uid);
        } else if (hasBagRoom(bin.store, uid)) {
          moveItem(bin.store, uid, { in: 'bag' });
        }
        break;
      case 'sell':
        sellItem(this.#state, ui, uid, x);
        break;
      case 'drop':
        void this.scavenger.drop(uid).then(() => {
          ui.toast('toast.dropped', 'info', { x });
        });
        break;
    }
    ui.refresh();
    story.save();
  }

  /** Zapas zostaje w powerbanku, więc zdejmowanie i zakładanie niczego nie doładowuje. */
  #wearPowerbank(uid: string): void {
    const { ui } = this.#world;
    const { bin } = this.#state;
    for (const [other, { def }] of itemsIn(bin.store, 'pix')) {
      if (def === 'powerbank') {
        moveItem(bin.store, other, { in: 'bag' });
      }
    }
    moveItem(bin.store, uid, { in: 'pix' });
    bin.powerbank.isOn = true;
    learnItem(bin, 'powerbank', 3);
    cue('powerbank.on');
    ui.toast(bin.powerbank.charge > 0 ? 'powerbank.info' : 'powerbank.on', 'reward');
  }

  #find(wanted: ItemId): string | undefined {
    return Object.entries(this.#state.bin.store.all).find(([, { def }]) => def === wanted)?.[0];
  }

  #use(uid: string, def: ItemId): void {
    const { ui, story } = this.#world;
    if (def === 'emp') {
      // Ta sama czynność bierze EMP do ręki i chowa je z powrotem.
      const { store, emp } = this.#state.bin;
      const isHeld = store.all[uid]?.at.in === 'pix';
      if (!isHeld && !isEmpWhole(store, uid)) {
        ui.toast('act.emp.unbuilt');
        return;
      }
      if (!isHeld && !emp.isFlashed) {
        ui.toast('act.emp.program');
        return;
      }
      moveItem(store, uid, { in: isHeld ? 'bag' : 'pix' });
      emp.isHeld = !isHeld;
      ui.toast(isHeld ? 'emp.stowed' : 'emp.held');
      if (!isHeld && this.emp.mode === 'beam') {
        ui.toast('emp.aimHint', 'quest');
      }
      return;
    }
    if (def === 'radio') {
      ui.closePanels();
      this.radios.startPlacing(uid);
      return;
    }
    if (def.startsWith('schem')) {
      if (def === 'schemBody') {
        ui.closePanels();
      }
      void story.run(async () => {
        await readSchematic(this.#state, ui, def);
        story.learn();
      });
      return;
    }
    if (def === 'ghostProgram') {
      ui.closePanels();
      void story.run(() => ui.say([{ speaker: 'pix', key: 'pix.ghost' }]));
    }
  }

  /** Schemat czyta się sam po znalezieniu ostatniego fragmentu. */
  async #onFind(def: ItemId): Promise<void> {
    await this.owl.found(def);
    if (def.startsWith('schem')) {
      await readSchematic(this.#state, this.#world.ui, def);
      this.#world.story.learn();
    }
  }
}
