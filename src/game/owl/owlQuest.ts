import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Director } from '../animation/director.js';
import { during, ease, stepTo, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import type { Shot } from '../cameraRig.js';
import { TOP } from '../home/benchScripts.js';
import type { HomeLife } from '../home/homeLife.js';
import type { ItemId } from '../items/defs.js';
import { learnItem } from '../items/knowledge.js';
import { t } from '../../i18n/index.js';
import { shortestAngle, type Vec2 } from '../movement.js';
import type { SalvageLibrary } from '../salvage/library.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';
import type { ViewArea } from '../view.js';
import { Owl } from './owl.js';
import { OwlFlight, OwlWatch, type OwlWorld, type PixState } from './owlFlight.js';
import { completeDiagnosis, owlBody, owlHint, owlParts, OWL_PARTS, refreshOwlStage, type OwlHint } from './owlRules.js';

export interface OwlQuestWorld extends OwlWorld {
  scene: Scene;
  state: StoryState;
  library: SalvageLibrary;
  isSmall: boolean;
  director: Director;
  home: HomeLife;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'>;
  frame: (shot?: Shot) => void;
  register: (meshes: readonly AbstractMesh[]) => void;
  /** Usuwa ze stołu przedmiot, który właśnie stał się towarzyszem. */
  clearBench: () => void;
  learn: () => void;
  save: () => void;
}

/** Zadanie z sową od znalezienia do pierwszego lotu, a potem jej życie u boku Pixa. */
export class OwlQuest {
  readonly #world: OwlQuestWorld;
  readonly flight: OwlFlight;
  readonly watch = new OwlWatch();
  #owl: Owl | undefined;
  #loading: Promise<Owl> | undefined;
  /** Scenka prowadzi sowę sama, więc zwykły lot czeka. */
  #isStaged = false;
  #glow = 1;
  #isWarning = false;

  constructor(world: OwlQuestWorld) {
    this.#world = world;
    this.flight = new OwlFlight(world);
    const wardrobe = world.home.furniture('wardrobe');
    const top = wardrobe.node.getHierarchyBoundingVectors(true).max.y;
    const { x, z } = wardrobe.at(0, 0, 0.05);
    this.flight.perch = { x, y: top, z, yaw: wardrobe.yaw };
    this.flight.goHome();
    if (this.isAwake) {
      void this.#load();
    }
  }

  get isAwake(): boolean {
    return this.#world.state.bin.owl.stage === 'awake';
  }

  /** Leci z Pixem, a nie odpoczywa w domu. */
  get isActive(): boolean {
    return this.isAwake && this.#world.state.bin.owl.isActive;
  }

  get hint(): OwlHint | undefined {
    return owlHint(this.#world.state.bin);
  }

  #load(): Promise<Owl> {
    const { library, scene, isSmall, register } = this.#world;
    this.#loading ??= Owl.load(library, scene, isSmall).then((owl) => {
      register(owl.meshes);
      this.#owl = owl;
      return owl;
    });
    this.#loading.catch((error: unknown) => {
      console.error('Nie udało się wczytać sowy.', error);
      this.#loading = undefined;
    });
    return this.#loading;
  }

  /** Przywołuje sowę albo odsyła ją do domu. */
  toggle(pix: PixState): void {
    const { state, ui, save } = this.#world;
    if (!this.isAwake || this.#isStaged) {
      return;
    }
    const { owl } = state.bin;
    owl.isActive = !owl.isActive;
    if (owl.isActive) {
      this.flight.call(pix);
      cue('owl.fly', pix);
      ui.toast('owl.called');
    } else {
      this.flight.dismiss();
      ui.toast('owl.dismissed');
    }
    save();
  }

  update(
    dt: number,
    view: ViewArea,
    pixelsHigh: number,
    pix: PixState,
    medusas: readonly { x: number; y: number; z: number }[],
    /** Zbliżenie na stół albo automat. Sowa czeka wtedy z boku i nie zasłania rąk Pixa. */
    isCloseUp = false,
  ): void {
    const owl = this.#owl;
    if (owl === undefined || !(this.isAwake || this.#isStaged)) {
      return;
    }
    const { flight, watch } = this;
    if (!this.#isStaged) {
      if (this.isActive && flight.mode === 'home') {
        flight.call(pix);
      }
      const isScouting = this.isActive && flight.mode !== 'home' && flight.mode !== 'leave';
      watch.update(dt, isScouting ? flight : undefined, medusas);
      const threat = isScouting ? watch.threatTo(pix) : undefined;
      if (threat !== undefined && !this.#isWarning) {
        cue('owl.warn', flight);
      }
      this.#isWarning = threat !== undefined;
      const wasAirborne = flight.isAirborne;
      flight.update(Math.min(dt, 0.05), pix, threat);
      if (wasAirborne && flight.mode === 'perch') {
        cue('owl.land', flight);
      }
    }
    owl.light(this.#glow, this.#isWarning && !this.#isStaged, dt);
    if (isCloseUp && !this.#isStaged) {
      owl.hide();
    } else {
      owl.show(flight, flight.pose, view, pixelsHigh);
    }
  }

  // Zadanie

  /** Pix wyciągnął uszkodzoną sowę ze sterty. */
  async found(def: ItemId): Promise<void> {
    const { state, ui, learn } = this.#world;
    if (def !== 'owlBody' || state.bin.owl.stage !== 'none') {
      return;
    }
    state.bin.owl.stage = 'found';
    ui.toast('toast.sideQuest', 'quest');
    ui.refresh();
    learn();
    await ui.say([
      { speaker: 'pix', key: 'pix.owlFound1' },
      { speaker: 'pix', key: 'pix.owlFound2' },
    ]);
  }

  /** Wynik diagnostyki przy stole albo przy komputerze. Zwraca true za pierwszym razem. */
  diagnose(): boolean {
    const { state, ui, learn, save } = this.#world;
    const { bin } = state;
    if (owlBody(bin.store) === undefined || !completeDiagnosis(bin)) {
      return false;
    }
    learnItem(bin, 'owlBody', 3, 'owl');
    ui.toast('toast.found', 'reward', { x: t('item.owlFirmware') });
    ui.refresh();
    learn();
    save();
    return true;
  }

  /** Lista części do ekranu komputera. */
  get parts(): { part: (typeof OWL_PARTS)[number]; isFitted: boolean }[] {
    const fitted = owlParts(this.#world.state.bin);
    return OWL_PARTS.map((part) => ({ part, isFitted: fitted[part] }));
  }

  /** Sprawdza etap po każdej zmianie części. */
  check(): void {
    const { state, ui } = this.#world;
    const change = refreshOwlStage(state.bin);
    if (change !== undefined) {
      if (change === 'completed') {
        ui.toast('owl.complete', 'quest');
      }
      ui.refresh();
    }
  }

  /** Pierwsze uruchomienie: oczy, spojrzenie na Pixa, rozłożenie skrzydeł i pierwszy lot. */
  async wake(): Promise<void> {
    const { state, director, home, ui, frame, clearBench, learn, save } = this.#world;
    const { bench } = home.benchSet;
    await this.#load();
    const { flight } = this;
    const { puppet } = director;
    const { walker, pose } = puppet;
    const start = bench.at(0, TOP, 0.4);
    const spot = bench.at(0.25, 0, 2.35);
    this.#isStaged = true;
    this.#glow = 0;
    clearBench();
    Object.assign(flight, { x: start.x, y: start.y, z: start.z, yaw: bench.yaw });
    Object.assign(flight.pose, { fold: 1, flap: 0, flapTip: 0, pitch: 0, bank: 0, headYaw: 0, headPitch: 0.45, tuck: 0 });
    frame({ center: bench.at(0, 1.5, 1), size: 3.1 });
    const look = (): void => {
      // Pix nie spuszcza sowy z oczu.
      const turn = shortestAngle(walker.yaw, Math.atan2(flight.x - walker.x, flight.z - walker.z));
      walker.yaw += turn * 0.05;
      pose.headYaw = Math.max(-0.8, Math.min(0.8, turn));
      pose.headPitch = -Math.max(-0.2, Math.min(0.6, (flight.y - walker.y - 1.1) * 0.35));
    };
    const shine = (level: number): void => {
      this.#glow = level;
    };
    const scene = function* (): Script {
      yield* stepTo(puppet, { x: spot.x, z: spot.z }, bench.yaw + Math.PI, 1);
      yield* during(0.5);
      cue('owl.wake', start);
      // Oczy zapalają się nierówno, jak stara lampa, ale bez ostrych błysków.
      yield* during(1.5, (share) => {
        shine(Math.min(1, share * 1.1) * (0.78 + 0.22 * Math.sin(share * 21)));
        flight.pose.headPitch = 0.45 * (1 - ease(share));
      });
      shine(1);
      yield* during(0.7, (share) => {
        flight.pose.headYaw = -0.7 * Math.sin(share * Math.PI);
      });
      const toPix = shortestAngle(flight.yaw, Math.atan2(walker.x - flight.x, walker.z - flight.z));
      yield* during(0.6, (share) => {
        flight.pose.headYaw = toPix * ease(share);
        flight.pose.headPitch = -0.12 * ease(share);
        look();
      });
      yield* during(0.8, look);
      cue('owl.fly', start);
      yield* during(1.1, (share) => {
        flight.pose.fold = 1 - ease(share);
        flight.pose.flap = 0.55 * Math.sin(share * Math.PI) + 0.12;
        look();
      });
      // Kilka próbnych machnięć na stole, a potem wznoszenie i jedno okrążenie nad Pixem.
      let phase = 0;
      const beat = (dt: number, rate: number, size: number): void => {
        phase += dt * rate * 2 * Math.PI;
        flight.pose.flap = 0.12 + size * Math.sin(phase);
        flight.pose.flapTip = size * 1.1 * Math.sin(phase - 1);
      };
      yield* during(1.1, (share, dt) => {
        beat(dt, 2.6, 0.3 + 0.45 * share);
        look();
      });
      yield* during(1.6, (share, dt) => {
        beat(dt, 3, 0.75);
        flight.y = start.y + 1.05 * ease(share);
        flight.pose.pitch = 0.34 * ease(share);
        flight.pose.tuck = 0.5 * ease(share);
        look();
      });
      const from = { x: flight.x, z: flight.z };
      const radius = Math.hypot(from.x - walker.x, from.z - walker.z);
      const angle = Math.atan2(from.x - walker.x, from.z - walker.z);
      yield* during(3.6, (share, dt) => {
        const part = ease(share);
        const turn = angle + part * 2 * Math.PI;
        const reach = radius + (1.35 - radius) * Math.sin(Math.PI * part);
        flight.x = walker.x + Math.sin(turn) * reach;
        flight.z = walker.z + Math.cos(turn) * reach;
        flight.y = start.y + 1.05 + 0.25 * Math.sin(Math.PI * part);
        const heading = turn + Math.PI / 2;
        flight.yaw += shortestAngle(flight.yaw, heading) * Math.min(1, dt * 7);
        flight.pose.pitch = 0.34 + 0.45 * Math.sin(Math.PI * part);
        flight.pose.bank = -0.32 * Math.sin(Math.PI * part);
        beat(dt, 2.5, 0.75 - 0.4 * Math.sin(Math.PI * part));
        look();
      });
      yield* during(0.3, (share) => {
        pose.headYaw *= 1 - share;
        pose.headPitch *= 1 - share;
      });
      pose.headYaw = 0;
      pose.headPitch = 0;
    };
    state.bin.owl.stage = 'awake';
    state.bin.owl.isActive = true;
    save();
    try {
      await director.play(scene());
    } finally {
      this.#isStaged = false;
      this.#glow = 1;
      flight.follow();
    }
    ui.toast('owl.awake', 'reward');
    ui.refresh();
    learn();
    await ui.say([{ speaker: 'pix', key: 'pix.owlAwake' }]);
    save();
  }

  /** Zaznaczone miejsce wskazówki dla map i strzałki. */
  get spot(): (Vec2 & { name: 'map.goal.owl' }) | undefined {
    const hint = this.hint;
    return hint === undefined ? undefined : { x: hint.x, z: hint.z, name: 'map.goal.owl' };
  }
}

