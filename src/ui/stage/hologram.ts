import { Constants } from '@babylonjs/core/Engines/constants.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector4 } from '@babylonjs/core/Maths/math.vector.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { DESIGN_HEIGHT, type Spot } from './backdrop.js';
import { BEAM_FRAGMENT, FLAT_VERTEX } from './shaders.js';

/** Moc wiązki w kolejnych stanach napisu. */
const POWER = { off: 0.16, rest: 0.55, current: 0.9, hot: 1, pressed: 1.2 };
/** Szybkość rozjaśniania. Po 230 ms, czyli razem z napisem, wiązka jest prawie pełna. */
const FADE_RATE = 9;
/** Projektor widać lekko z góry. */
const TILT = 0.2;
const SPIN = 0.22;
/** Świecące części projektora mają na modelu wspólny materiał. */
const LIT_MATERIAL = 'Emitter';

/** Model projektora scalony do jednej siatki na materiał. */
export class EmitterModel {
  readonly #parts: { mesh: Mesh; isLit: boolean }[] = [];

  constructor(container: AssetContainer) {
    container.addAllToScene();
    const groups = new Map<Material, Mesh[]>();
    for (const mesh of container.meshes) {
      if (mesh instanceof Mesh && mesh.getTotalVertices() > 0 && mesh.material !== null) {
        const group = groups.get(mesh.material) ?? [];
        group.push(mesh);
        groups.set(mesh.material, group);
      }
    }
    for (const [material, meshes] of groups) {
      const mesh = Mesh.MergeMeshes(meshes, true, true);
      if (mesh !== null) {
        mesh.material = material;
        if (material instanceof PBRMaterial) {
          // Krążek ma być ciemnym metalem, na którym świecą tylko pierścienie.
          material.albedoColor = material.albedoColor.scale(0.3);
          material.environmentIntensity = 0.6;
          material.directIntensity = 0.9;
        }
        mesh.setEnabled(false);
        this.#parts.push({ mesh, isLit: material.name === LIT_MATERIAL });
      }
    }
  }

  place(parent: TransformNode, lit: Material): void {
    for (const { mesh, isLit } of this.#parts) {
      const copy = mesh.clone('UI emitter', parent);
      copy.setEnabled(true);
      copy.isPickable = false;
      copy.alwaysSelectAsActiveMesh = true;
      if (isLit) {
        copy.material = lit;
      }
    }
  }
}

/** Projektor i wiązka pod jednym napisem HTML. */
export class Hologram {
  readonly element: HTMLElement;
  readonly #label: Element;
  readonly #isBig: boolean;
  readonly #tint = Color3.White();
  readonly #stand: TransformNode;
  readonly #spinner: TransformNode;
  readonly #lit: StandardMaterial;
  readonly #beam: Mesh;
  readonly #beamMaterial: ShaderMaterial;
  readonly #area = new Vector4();
  readonly #shape = new Vector4();
  readonly #phase: number;
  #level = 0;
  spot: Spot | undefined;

  constructor(element: HTMLElement, index: number, scene: Scene) {
    this.element = element;
    this.#label = element.querySelector('span') ?? element;
    this.#isBig = element.classList.contains('holo-big');
    this.#phase = index * 1.7;
    this.#stand = new TransformNode('UI emitter', scene);
    this.#stand.rotation.x = TILT;
    this.#spinner = new TransformNode('UI emitter spin', scene);
    this.#spinner.parent = this.#stand;
    this.#lit = new StandardMaterial('UI emitter light', scene);
    this.#lit.disableLighting = true;
    this.#beam = CreatePlane('UI beam', { size: 1 }, scene);
    this.#beam.isPickable = false;
    this.#beam.alwaysSelectAsActiveMesh = true;
    this.#beamMaterial = new ShaderMaterial(
      'UI beam',
      scene,
      { vertexSource: FLAT_VERTEX, fragmentSource: BEAM_FRAGMENT },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'tint', 'time', 'power', 'area', 'shape'],
        needAlphaBlending: true,
      },
    );
    this.#beamMaterial.backFaceCulling = false;
    this.#beamMaterial.alphaMode = Constants.ALPHA_ADD;
    this.#beamMaterial.disableDepthWrite = true;
    this.#beam.material = this.#beamMaterial;
  }

  /** Dokłada model, gdy się wczyta. Do tego czasu widać samą wiązkę. */
  addModel(model: EmitterModel): void {
    // Babylon składa klasy materiałów z mixinów, więc reguła nie rozpoznaje dziedziczenia.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    model.place(this.#spinner, this.#lit);
  }

  /** Dopasowuje projekcję do miejsca i szerokości napisu. `scale` to piksele CSS na jednostkę. */
  update(view: DOMRect, time: number, elapsed: number, isStill: boolean): void {
    const wanted = this.#wantedPower();
    this.#level += (wanted - this.#level) * (isStill ? 1 : 1 - Math.exp(-FADE_RATE * elapsed));
    // Zakładka zmienia kolor, gdy staje się bieżąca.
    this.#tint.copyFrom(Color3.FromHexString(this.element.dataset['ink'] ?? '#ffffff'));
    const unit = DESIGN_HEIGHT / view.height;
    const box = this.element.getBoundingClientRect();
    const label = this.#label.getBoundingClientRect();
    const x = (box.left + box.width / 2 - view.left) * unit;
    const y = (box.top + box.height * (this.#isBig ? 0.87 : 0.85) - view.top) * unit;
    const text = {
      width: label.width * unit,
      height: label.height * unit,
      bottom: (label.bottom - view.top) * unit,
    };
    const isShown = box.width > 0 && box.height > 0;
    this.#stand.setEnabled(isShown);
    this.#beam.setEnabled(isShown);
    if (!isShown) {
      this.spot = undefined;
      return;
    }
    const toX = (value: number): number => (value - (view.width * unit) / 2) / DESIGN_HEIGHT;
    const toY = (value: number): number => 0.5 - value / DESIGN_HEIGHT;

    const width = Math.min(box.width * unit * 0.4, this.#isBig ? 114 : 87);
    this.#stand.position.set(toX(x), toY(y), 1);
    this.#stand.scaling.setAll(width / DESIGN_HEIGHT);
    this.#spinner.rotation.y = time * SPIN + this.#phase;

    // Napis ma pod literami zapas na ogonki, więc stożek kończy się nieco wyżej.
    const cone = Math.max(12, y - text.bottom + text.height * (this.#isBig ? 0.2 : 0.3));
    const half = this.#isBig ? text.width / 2 + 11 : text.width / 2 + 38;
    const tall = this.#isBig ? text.height * 0.72 : text.height * 0.4;
    const base = -44;
    const area = { width: half * 2.7 + 40, height: cone + tall + 6 - base };
    this.#area.set(area.width, area.height, base, this.#isBig ? 1 : 0);
    this.#shape.set(cone, half, tall, width * 0.055);
    this.#beam.position.set(toX(x), toY(y - base - area.height / 2), 1.6);
    this.#beam.scaling.set(area.width / DESIGN_HEIGHT, area.height / DESIGN_HEIGHT, 1);
    this.#beamMaterial
      .setColor3('tint', this.#tint)
      .setVector4('area', this.#area)
      .setVector4('shape', this.#shape)
      .setFloat('time', time + this.#phase)
      .setFloat('power', this.#level * 1.25);
    this.#tint.toLinearSpaceToRef(this.#lit.emissiveColor);
    this.#lit.emissiveColor.scaleToRef(0.25 + this.#level * 1.5, this.#lit.emissiveColor);
    const { r, g, b } = this.#tint;
    this.spot = this.#isBig
      ? { x, y, width, power: this.#level, color: [r, g, b] }
      : undefined;
  }

  dispose(): void {
    this.#stand.dispose();
    this.#beam.dispose();
    this.#beamMaterial.dispose();
    this.#lit.dispose();
  }

  #wantedPower(): number {
    const { element } = this;
    if (element.matches(':disabled')) {
      return POWER.off;
    }
    if (element.matches(':active')) {
      return POWER.pressed;
    }
    if (element.matches(':hover, :focus-visible')) {
      return POWER.hot;
    }
    return element.hasAttribute('aria-current') ? POWER.current : POWER.rest;
  }
}
