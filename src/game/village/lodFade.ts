import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';

/** Czas przejścia między wariantami modelu w sekundach. */
const FADE_TIME = 0.4;

/** Ustawia próg rozpraszania tylko dla rysowania tej siatki, bo materiał jest wspólny. */
class Veil {
  readonly #mesh: Mesh;
  readonly #begin;
  readonly #before;
  readonly #after;
  #isImage = false;
  /** Od 0 do 1 pojawia się, od -0 do -1 znika. Zero to zwykły obraz. */
  value = 0;

  constructor(mesh: Mesh) {
    this.#mesh = mesh;
    const send = (value: number): void => {
      for (const { effect } of mesh.subMeshes) {
        effect?.setFloat('vSwap', value);
      }
    };
    // Mapa cieni rysuje innym shaderem, więc próg dostaje tylko obraz.
    this.#begin = mesh.onBeforeRenderObservable.add(() => {
      this.#isImage = true;
    });
    this.#before = mesh.onBeforeDrawObservable.add(() => {
      if (this.#isImage) {
        send(this.value);
      }
    });
    this.#after = mesh.onAfterRenderObservable.add(() => {
      this.#isImage = false;
      send(0);
    });
  }

  dispose(): void {
    this.#mesh.onBeforeRenderObservable.remove(this.#begin);
    this.#mesh.onBeforeDrawObservable.remove(this.#before);
    this.#mesh.onAfterRenderObservable.remove(this.#after);
  }
}

/**
 * Płynna zmiana wariantu modelu. Przez chwilę rysują się oba, a każdy piksel wybiera jeden z nich,
 * więc nie widać skoku kształtu.
 */
export class LodFade {
  #old: readonly Mesh[] = [];
  #veils: { veil: Veil; sign: number }[] = [];
  #time = 0;

  get isActive(): boolean {
    return this.#veils.length > 0;
  }

  start(from: readonly Mesh[], to: readonly Mesh[]): void {
    this.finish();
    this.#old = from;
    this.#time = 0;
    this.#veils = [
      ...from.map((mesh) => ({ veil: new Veil(mesh), sign: -1 })),
      ...to.map((mesh) => ({ veil: new Veil(mesh), sign: 1 })),
    ];
    this.update(0);
  }

  update(elapsed: number): void {
    if (!this.isActive) {
      return;
    }
    this.#time += elapsed / FADE_TIME;
    if (this.#time >= 1) {
      this.finish();
      return;
    }
    for (const { veil, sign } of this.#veils) {
      veil.value = sign * Math.max(0.001, this.#time);
    }
  }

  finish(): void {
    for (const { veil } of this.#veils) {
      veil.dispose();
    }
    this.#veils = [];
    for (const mesh of this.#old) {
      mesh.setEnabled(false);
    }
    this.#old = [];
  }
}
