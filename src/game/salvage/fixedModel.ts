import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { ItemPose } from '../home/gestures.js';
import type { ItemStore } from '../items/store.js';
import type { LooseItem, SalvageLibrary } from './library.js';

/** Urządzenie, które stoi w świecie na stałe i pokazuje swój stan także poza sesją naprawy. */
export class FixedModel {
  readonly #library: SalvageLibrary;
  readonly #store: () => ItemStore;
  readonly #register: (meshes: readonly AbstractMesh[]) => void;
  readonly #pose: () => ItemPose;
  #shown: LooseItem | undefined;
  /** Rośnie z każdą zmianą, więc spóźniony model starego stanu się nie pokaże. */
  #version = 0;
  #isHidden = false;

  constructor(
    library: SalvageLibrary,
    store: () => ItemStore,
    register: (meshes: readonly AbstractMesh[]) => void,
    pose: () => ItemPose,
  ) {
    this.#library = library;
    this.#store = store;
    this.#register = register;
    this.#pose = pose;
  }

  get isHidden(): boolean {
    return this.#isHidden;
  }

  /** Na czas pracy zastępuje go model z osobnymi częściami. */
  set isHidden(value: boolean) {
    this.#isHidden = value;
    this.#shown?.node.setEnabled(!value);
  }

  /** Buduje wygląd od nowa po zmianie części. */
  async refresh(uid: string | undefined): Promise<void> {
    const version = ++this.#version;
    if (uid === undefined) {
      return;
    }
    try {
      const next = await this.#library.still(this.#store(), uid);
      if (version !== this.#version) {
        this.#library.discard(next);
        return;
      }
      if (this.#shown !== undefined) {
        this.#library.discard(this.#shown);
      }
      this.#shown = next;
      this.#register([next.mesh]);
      this.place();
      next.node.setEnabled(!this.#isHidden);
    } catch (error) {
      console.error('Nie udało się pokazać stałego urządzenia.', error);
    }
  }

  /** Ustawia model tam, gdzie teraz jest jego właściciel. */
  place(): void {
    const node = this.#shown?.node;
    if (node !== undefined) {
      const { position, rotation } = this.#pose();
      node.position.copyFrom(position);
      node.rotationQuaternion = rotation;
    }
  }
}
