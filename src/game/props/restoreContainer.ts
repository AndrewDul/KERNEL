import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import type { LocalLight } from '../layout.js';
import { GAME_SCALE } from '../gameScale.js';
import { Model, requireNode, type AtmosphereSource } from '../models.js';
import { PIX_RADIUS, type Vec2 } from '../movement.js';
import { toWorld } from '../structures.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { ContainerShape, type ContainerStage, type Placement } from './containerShape.js';
import events from './restore/Events.json';
import interaction from './restore/Interaction.json';

/** Odstęp Pixa od ruchomych skrzydeł, zanim zaczną się otwierać. */
/** Moduł rośnie według GAME_SCALE, a sam kontener zostaje w skali pliku. */
const MODULE_SCALE = GAME_SCALE.restoreModule;
/** Promień Pixa, do którego paczka kontenera dopasowała miejsce przy module. */
const PACK_PIX_RADIUS = 0.32;
const DOOR_MARGIN = 0.35;
/** Klikalny obszar wystaje poza ściany o zamek i drążki drzwi. */
const PICK_MARGIN = 0.2;
/** Krok, którym gra przewija otwieranie po wczytaniu zapisu z otwartym kontenerem. */
const SKIP_STEP = 0.05;
/** Różne progi wejścia i wyjścia zapobiegają migotaniu dachu na granicy. */
const REVEAL_IN = -0.1;
const REVEAL_OUT = 0.35;

/** Kula, w której mieści się kontener z otwartymi drzwiami i rampą. */
const CULL_RADIUS = 5.5;

const CABIN_LIGHT: LocalLight['rgb'] = [1, 0.62, 0.3];

export interface ContainerHooks {
  /** Zmieniły się miejsca, po których da się chodzić. */
  onCollisionChange: () => void;
  /** Włączyło się światło wnętrza. */
  onLampsOn: (light: LocalLight) => void;
}

interface Fading {
  meshes: AbstractMesh[];
  isWanted: boolean;
  shown: number;
}

/** Kontener RESTORE: zamek, drzwi, kolizje, światło, odsłanianie wnętrza i moduł w środku. */
export class RestoreContainer {
  readonly meshes: AbstractMesh[];
  readonly shape: ContainerShape;
  /** Siatki, które wyznaczają dach nad wnętrzem dla deszczu i klikania. */
  readonly shell: AbstractMesh[];
  readonly #mixer: ClipMixer;
  readonly #place: Placement;
  readonly #hooks: ContainerHooks;
  readonly #fading: Fading[];
  readonly #root: Model;
  readonly #chip: Model;
  #stage: ContainerStage = 'closed';
  /** Kolejny klip otwierania z pliku Events.json. */
  #step = 0;
  /** Czas sekwencji w sekundach, do wykrywania zdarzeń z pliku Events.json. */
  #elapsed = 0;
  #isRevealed = false;

  constructor(
    container: AssetContainer,
    module: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    place: Placement,
    hooks: ContainerHooks,
  ) {
    this.#place = place;
    this.#hooks = hooks;
    this.shape = new ContainerShape(place);
    const clips = takeClips(container);
    this.#root = new Model('RestoreContainer', container, scene, atmosphere);
    const { node, nodes } = this.#root;
    node.position.set(place.x, place.y, place.z);
    node.rotation.y = place.yaw;
    this.#mixer = new ClipMixer(clips, nodes);
    this.#mixer.play(events.start, { loop: false, fade: 0 });
    this.#mixer.apply();

    const chip = new Model('RestoreModule', module, scene, atmosphere, MODULE_SCALE);
    this.#chip = chip;
    // Początek modułu leży w jego podstawie, więc staje dokładnie na gnieździe postumentu.
    chip.node.parent = requireNode(nodes, 'Module_Socket');
    this.meshes = [...this.#root.meshes, ...chip.meshes];
    this.shell = this.#meshesOf(['Roof', 'Floor', 'Entry_Ramp', 'Posts_L', 'Posts_R']);
    this.#fading = this.#findFading();
  }

  get isOpen(): boolean {
    return this.#stage === 'open';
  }

  /** Miejsce przed zamkiem, poza zasięgiem otwieranych skrzydeł. */
  get lockSpot(): Vec2 & { yaw: number } {
    const [x = 0, , z = 0] = interaction.sockets.Interact_Code;
    return { ...toWorld(this.#place, x, z), yaw: this.#place.yaw + Math.PI };
  }

  /**
   * Miejsce wewnątrz, z którego Pix sięga po moduł. Punkt z paczki pasuje do Pixa w skali 1,
   * więc większy Pix staje o tyle dalej od postumentu, o ile urósł jego promień.
   */
  get moduleSpot(): Vec2 & { yaw: number } {
    const [x = 0, , z = 0] = interaction.sockets.Interact_Module;
    const [moduleX = 0, , moduleZ = 0] = interaction.sockets.Module_Socket;
    const length = Math.hypot(moduleX - x, moduleZ - z) || 1;
    const back = (PIX_RADIUS - PACK_PIX_RADIUS) / length;
    return {
      ...toWorld(this.#place, x - (moduleX - x) * back, z - (moduleZ - z) * back),
      yaw: this.#place.yaw + Math.atan2(moduleX - x, moduleZ - z),
    };
  }

  /** Położenie modułu na postumencie. */
  get modulePoint(): { x: number; y: number; z: number } {
    const [x = 0, y = 0, z = 0] = interaction.sockets.Module_Socket;
    return {
      ...toWorld(this.#place, x, z),
      y: this.#place.y + y + 0.15 * GAME_SCALE.restoreModule,
    };
  }

  /** Węzeł modułu, żeby Pix mógł go zabrać. */
  get module(): TransformNode {
    return this.#chip.node;
  }

  /** Czy wskazano zamknięty kontener razem z zamkiem. */
  isClosedAt(x: number, z: number): boolean {
    return this.#stage === 'closed' && this.shape.contains(x, z, PICK_MARGIN);
  }

  /** Czy Pix stoi w zasięgu skrzydeł, które mają się otworzyć. */
  blocksDoors(pix: Vec2): boolean {
    return this.#stage === 'closed' && this.shape.isInDoorway(pix.x, pix.z, DOOR_MARGIN);
  }

  /** Od razu ustawia otwarte drzwi, gdy zapis pochodzi z późniejszej części gry. */
  skipToOpen(): void {
    this.open();
    while (this.#stage === 'opening') {
      this.#advance(SKIP_STEP);
    }
  }

  /** Rozpoczyna otwieranie. Kolejne wywołania niczego nie zmieniają. */
  open(): void {
    if (this.#stage !== 'closed') {
      return;
    }
    this.#setStage('opening');
    this.#step = 0;
    this.#elapsed = 0;
    this.#playStep();
  }

  /** Czy punkt leży we wnętrzu, którego dach jest teraz ukryty. */
  isOpenInterior(x: number, z: number): boolean {
    return this.#isRevealed && this.shape.contains(x, z);
  }

  /** Poza kadrem, jego cieniami i odbiciami kontener się nie rysuje. */
  cull(view: ViewArea): void {
    const { x, y, z } = this.#place;
    this.#root.node.setEnabled(isNearFrame(view, { x, y: y + 1.5, z }, CULL_RADIUS));
  }

  update(dt: number, pix: Vec2): void {
    if (this.#stage === 'opening') {
      this.#advance(dt);
    }
    this.#isRevealed = this.shape.isInterior(
      pix.x,
      pix.z,
      this.#isRevealed ? REVEAL_OUT : REVEAL_IN,
    );
    const step = dt / interaction.cutaway.fadeSeconds;
    for (const group of this.#fading) {
      const goal = this.#isRevealed && group.isWanted ? 0 : 1;
      if (group.shown === goal) {
        continue;
      }
      group.shown =
        goal > group.shown ? Math.min(1, group.shown + step) : Math.max(0, group.shown - step);
      const eased = group.shown * group.shown * (3 - 2 * group.shown);
      for (const mesh of group.meshes) {
        mesh.visibility = eased;
        mesh.isVisible = eased > 0;
      }
    }
  }

  #advance(dt: number): void {
    const before = this.#elapsed;
    this.#elapsed += dt;
    this.#mixer.advance(dt);
    for (const { event, sequenceTime } of events.events) {
      if (sequenceTime >= before && sequenceTime < this.#elapsed) {
        if (event === 'LAMPS_ON') {
          this.#hooks.onLampsOn({
            ...toWorld(this.#place, 0, -0.4),
            y: this.#place.y + 2.2,
            rgb: CABIN_LIGHT,
            range: 5.5,
            isEnclosed: true,
          });
        } else if (event === 'DISABLE_ENTRY_BLOCKER') {
          this.#setStage('open');
        }
      }
    }
    if (this.#mixer.isFinished) {
      this.#step++;
      this.#playStep();
    }
    this.#mixer.apply();
  }

  #playStep(): void {
    const clip = events.successSequence[this.#step];
    if (clip !== undefined) {
      this.#mixer.play(clip, { loop: false, fade: 0 });
    }
  }

  #setStage(stage: ContainerStage): void {
    this.#stage = stage;
    this.shape.setStage(stage);
    this.#hooks.onCollisionChange();
  }

  #meshesOf(names: readonly string[]): AbstractMesh[] {
    return names.flatMap((name) => {
      const node = requireNode(this.#root.nodes, name);
      return this.#root.meshes.filter((mesh) => mesh === node || mesh.isDescendantOf(node));
    });
  }

  /**
   * Dach znika zawsze, a ściany i skrzydła tylko po stronie kamery. Kamera stoi po stronie
   * +X i +Z mapy, więc wybór zależy od obrotu kontenera.
   */
  #findFading(): Fading[] {
    const { yaw } = this.#place;
    const right = Math.cos(yaw) - Math.sin(yaw);
    const front = Math.sin(yaw) + Math.cos(yaw);
    const { always, whenCameraLeft, whenCameraRight, whenCameraBehind } = interaction.cutaway;
    const group = (names: readonly string[], isWanted: boolean): Fading => ({
      meshes: this.#meshesOf(names),
      isWanted,
      shown: 1,
    });
    return [
      group(always, true),
      group([...whenCameraLeft, 'Door_L', 'Hinges_L'], right < -0.2),
      group([...whenCameraRight, 'Door_R', 'Hinges_R'], right > 0.2),
      group(whenCameraBehind, front < -0.2),
    ];
  }
}
