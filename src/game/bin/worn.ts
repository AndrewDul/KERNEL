import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { ItemId } from '../items/defs.js';
import { itemsIn, type ItemStore } from '../items/store.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';

interface Fit {
  socket: 'Socket_Back';
  /** Przesunięcie w metrach i obrót względem Pixa. */
  shift: Vector3;
  turn: Quaternion;
}

/** Powerbank wisi na plecach pionowo, poniżej karku. */
const FITS: Readonly<Partial<Record<ItemId, Fit>>> = {
  powerbank: {
    socket: 'Socket_Back',
    shift: new Vector3(0, -0.03, -0.035),
    turn: Quaternion.RotationYawPitchRoll(0, -Math.PI / 2, 0),
  },
};

export interface WornWorld {
  store: () => ItemStore;
  library: SalvageLibrary;
  find: (socket: string) => TransformNode | undefined;
  /** Węzeł Pixa. Jego kierunek ustawia rzeczy niezależnie od osi kości. */
  body: TransformNode;
  register: (meshes: readonly AbstractMesh[]) => void;
}

/** Rzeczy, które Pix ma na sobie. Model pojawia się i znika razem ze stanem magazynu. */
export class Worn {
  readonly #world: WornWorld;
  readonly #shown = new Map<string, { def: ItemId; loose: LooseItem }>();
  readonly #loading = new Set<string>();
  /** Obrót kości względem Pixa w spoczynku, zmierzony przy zakładaniu. */
  readonly #rest = new Map<string, Quaternion>();

  constructor(world: WornWorld) {
    this.#world = world;
  }

  /** Wywoływać po animacji sceny, gdy kości są już na miejscu. */
  update(): void {
    const { store, library, find, body } = this.#world;
    const worn = new Map(itemsIn(store(), 'pix').map(([uid, { def }]) => [uid, def]));
    for (const [uid, def] of worn) {
      if (FITS[def] !== undefined && !this.#shown.has(uid) && !this.#loading.has(uid)) {
        void this.#load(uid, def);
      }
    }
    for (const [uid, { def, loose }] of this.#shown) {
      if (!worn.has(uid)) {
        library.discard(loose);
        this.#shown.delete(uid);
        continue;
      }
      const fit = FITS[def];
      const bone = fit === undefined ? undefined : find(fit.socket);
      if (fit === undefined || bone === undefined) {
        continue;
      }
      const facing = body.absoluteRotationQuaternion;
      const now = bone.absoluteRotationQuaternion;
      const rest = this.#rest.get(uid) ?? facing.invert().multiply(now);
      this.#rest.set(uid, rest);
      // Obrót tułowia bez osi kości: rzecz pochyla się i skręca razem z plecami.
      const torso = now.multiply(rest.invert());
      loose.node.scaling.setAll(1.35);
      loose.node.rotationQuaternion = torso.multiply(fit.turn);
      loose.node.position
        .copyFrom(bone.getAbsolutePosition())
        .addInPlace(fit.shift.applyRotationQuaternion(torso));
    }
  }

  async #load(uid: string, def: ItemId): Promise<void> {
    const { library, store, register } = this.#world;
    this.#loading.add(uid);
    try {
      const loose = await library.loose(store(), uid);
      register([loose.mesh]);
      this.#shown.set(uid, { def, loose });
    } catch (error) {
      console.error('Nie udało się pokazać założonej rzeczy.', error);
    } finally {
      this.#loading.delete(uid);
    }
  }
}
