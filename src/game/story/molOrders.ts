import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { TextKey } from '../../i18n/index.js';
import { t } from '../../i18n/index.js';
import type { Interactions } from '../interactions.js';
import type { Vec2 } from '../movement.js';
import type { Mol } from '../npc/mol.js';
import type { CompanionNews, MolCompanion } from '../npc/molCompanion.js';
import { GAME_SCALE } from '../gameScale.js';
import type { StoryUi } from './storyUi.js';

/** Z tylu metrów można wydać Patchowi polecenie. */
const EARSHOT = 11;
const DOTS = 28;
const DOT_GAP = 0.7;

export const NEWS: Readonly<Record<CompanionNews, TextKey>> = {
  home: 'order.home2',
  noWay: 'order.noWay',
  noCover: 'order.noCover',
  arrived: 'order.arrived',
};

export interface OrdersWorld {
  scene: Scene;
  interactions: Interactions;
  companion: MolCompanion;
  mol: Mol;
  ui: Pick<StoryUi, 'toast'>;
  floorAt: (x: number, z: number) => number;
  /** Prośba o pomoc przy stanowisku, jeżeli jakieś jest obok. */
  helpHere: () => boolean;
}

/** Sześć poleceń Patcha jako akcje na jego kafelku, wskazywanie miejsca i narysowana droga. */
export class MolOrders {
  readonly #world: OrdersWorld;
  readonly #ring: Mesh;
  readonly #dots: Mesh[];
  /** Gracz wybrał „Podejdź tutaj” i ma teraz wskazać podłogę. */
  isPicking = false;
  #time = 0;

  constructor(world: OrdersWorld) {
    this.#world = world;
    const { scene } = world;
    const paint = new StandardMaterial('mol route', scene);
    paint.disableLighting = true;
    paint.emissiveColor = new Color3(1, 0.72, 0.2);
    paint.alpha = 0.85;
    const wear = (mesh: Mesh): Mesh => {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      (mesh as { material: Material | null }).material = paint;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      return mesh;
    };
    this.#ring = wear(CreateTorus('mol target', { diameter: 1.1, thickness: 0.06, tessellation: 40 }, scene));
    this.#dots = Array.from({ length: DOTS }, (_, index) => {
      const dot = CreateDisc(`mol route ${String(index)}`, { radius: 0.07, tessellation: 14, sideOrientation: 2 }, scene);
      dot.rotation.x = Math.PI / 2;
      return wear(dot);
    });
    this.#addInteractions();
  }

  #addInteractions(): void {
    const { interactions, companion, mol, ui, helpHere } = this.#world;
    const place = mol.stroller.walker;
    const act = (id: string, label: () => TextKey | undefined, perform: () => void): void => {
      interactions.add({
        id: `mol ${id}`,
        kind: 'npc',
        subject: { id: 'mol', name: 'name.mol' },
        get x() {
          return place.x;
        },
        get y() {
          return place.y + 0.6 * GAME_SCALE.mol;
        },
        get z() {
          return place.z;
        },
        pickRadius: 0.55 * GAME_SCALE.mol,
        reach: EARSHOT,
        label: () => (companion.isOut ? label() : undefined),
        perform: () => {
          this.isPicking = false;
          perform();
        },
      });
    };
    const order = (id: 'follow' | 'wait' | 'hide' | 'home', key: TextKey): void => {
      act(
        id,
        () => (companion.order === id ? undefined : key),
        () => {
          companion.give(id);
          if (companion.order === id) {
            ui.toast('order.status', 'info', { x: t(`order.now.${id}`) });
          }
        },
      );
    };
    order('follow', 'order.follow');
    order('wait', 'order.wait');
    order('hide', 'order.hide');
    act('goto', () => 'order.goto', () => {
      this.isPicking = true;
      ui.toast('order.pick', 'quest');
    });
    act('help', () => 'order.help', () => {
      if (!helpHere()) {
        ui.toast('order.noHelp');
      }
    });
    order('home', 'order.home');
    act(
      'cancel',
      () => (['goto', 'hide', 'home', 'help'].includes(companion.order) ? 'order.cancel' : undefined),
      () => {
        companion.give('wait');
      },
    );
  }

  /** Dotknięte miejsce, gdy gracz właśnie je wskazuje. Zwraca true, jeśli zużyło dotknięcie. */
  point(at: Vec2): boolean {
    if (!this.isPicking) {
      return false;
    }
    this.isPicking = false;
    if (this.#world.companion.goTo(at)) {
      this.#world.ui.toast('order.status', 'info', { x: t('order.now.goto') });
    }
    return true;
  }

  update(dt: number): void {
    const { companion, floorAt, mol } = this.#world;
    this.#time += dt;
    const target = companion.isOut ? companion.target : undefined;
    this.#ring.setEnabled(target !== undefined);
    if (target !== undefined) {
      this.#ring.position.set(target.x, floorAt(target.x, target.z) + 0.05, target.z);
      this.#ring.scaling.setAll(1 + 0.08 * Math.sin(this.#time * 5));
    }
    const route = companion.isOut ? companion.route : [];
    let used = 0;
    let from: Vec2 = mol.stroller.walker;
    let rest = DOT_GAP;
    for (const to of route) {
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      while (rest <= length && used < DOTS) {
        const dot = this.#dots[used++];
        const share = rest / length;
        const x = from.x + (to.x - from.x) * share;
        const z = from.z + (to.z - from.z) * share;
        dot?.position.set(x, floorAt(x, z) + 0.045, z);
        dot?.setEnabled(true);
        rest += DOT_GAP;
      }
      rest -= length;
      from = to;
    }
    for (const dot of this.#dots.slice(used)) {
      dot.setEnabled(false);
    }
  }
}
