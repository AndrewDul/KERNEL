import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import type { Interactable } from '../interactions.js';
import type { LocalLight } from '../layout.js';
import { Model, requireNode, type AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import { toWorld } from '../structures.js';
import { ContainerShape, type ContainerStage, type Placement } from './containerShape.js';
import events from './restore/Events.json';
import interaction from './restore/Interaction.json';

/** Odstęp Pixa od ruchomych skrzydeł, zanim zaczną się otwierać. */
const DOOR_MARGIN = 0.35;
/** Klikalny obszar wystaje poza ściany o zamek i drążki drzwi. */
const PICK_MARGIN = 0.2;
/** Różne progi wejścia i wyjścia zapobiegają migotaniu dachu na granicy. */
const REVEAL_IN = -0.1;
const REVEAL_OUT = 0.35;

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
  readonly interactable: Interactable;
  readonly #mixer: ClipMixer;
  readonly #place: Placement;
  readonly #hooks: ContainerHooks;
  readonly #fading: Fading[];
  readonly #root: Model;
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

    const chip = new Model('RestoreModule', module, scene, atmosphere);
    // Początek modułu leży w jego podstawie, więc staje dokładnie na gnieździe postumentu.
    chip.node.parent = requireNode(nodes, 'Module_Socket');
    this.meshes = [...this.#root.meshes, ...chip.meshes];
    this.shell = this.#meshesOf(['Roof', 'Floor', 'Entry_Ramp', 'Posts_L', 'Posts_R']);
    this.#fading = this.#findFading();
    const center = { x: place.x, z: place.z };
    this.interactable = {
      id: 'restore-container',
      kind: 'door',
      ...center,
      pickRadius: 3,
      contains: ({ x, z }) => this.#stage !== 'open' && this.shape.contains(x, z, PICK_MARGIN),
      perform: () => {
        this.open();
      },
    };
  }

  get isOpen(): boolean {
    return this.#stage === 'open';
  }

  /** Zatrzymuje się tu Pix, który przed otwarciem musi zejść z drogi skrzydłom. */
  get safeSpot(): Vec2 {
    const [x = 0, , z = 0] = interaction.sockets.Interact_Code;
    return toWorld(this.#place, x, z);
  }

  /** Czy Pix stoi w zasięgu skrzydeł, które mają się otworzyć. */
  blocksDoors(pix: Vec2): boolean {
    return this.#stage === 'closed' && this.shape.isInDoorway(pix.x, pix.z, DOOR_MARGIN);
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
