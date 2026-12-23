import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import type { Effect } from '@babylonjs/core/Materials/effect.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Climate } from './climate.js';
import { bindClimate, bindMaps, CLIMATE_SAMPLERS, CLIMATE_UNIFORMS } from './climateUniforms.js';
import {
  COMMON,
  FINISH,
  FRAGMENT_COMMON,
  FRAGMENTS,
  LAMPLIGHT,
  SUNLIGHT,
  VERTICES,
  type VillageKind,
} from './villageShader.js';

/** Tekstury materiału według nazwy w shaderze. */
export type Samplers = Readonly<Record<string, BaseTexture>>;

export interface VillageLook {
  kind: VillageKind;
  samplers: Samplers;
  /** Dodatkowe przełączniki shadera, na przykład V_TREE. */
  flags?: readonly string[];
}

/** Silnik dzieli shadery według przełączników, więc rodzaj materiału też nim jest. */
function flagsOf({ kind, flags }: VillageLook): string[] {
  return [`V_KIND_${kind.toUpperCase()}`, ...(flags ?? [])];
}

const SENT = new WeakMap<Effect, number>();

/** Dodaje do materiału PBR warstwy tekstur, wiatr, cienie chmur i odsłanianie wnętrz. */
class VillagePlugin extends MaterialPluginBase {
  readonly #look: VillageLook;
  readonly #climate: Climate;

  constructor(material: PBRMaterial, look: VillageLook, climate: Climate) {
    super(
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      material,
      'KernelVillage',
      200,
      Object.fromEntries(flagsOf(look).map((flag) => [flag, true])),
      // Rejestracja od razu pyta o kod shadera, dlatego czeka na ustawienie pól.
      false,
      false,
      true,
    );
    this.#look = look;
    this.#climate = climate;
    this._pluginManager._addPlugin(this);
    this._enable(true);
  }

  override getClassName(): string {
    return 'VillagePlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefines(defines: MaterialDefines): void {
    for (const flag of flagsOf(this.#look)) {
      defines[flag] = true;
    }
  }

  override isReadyForSubMesh(): boolean {
    return Object.values(this.#look.samplers).every((texture) => texture.isReady());
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(...VERTICES[this.#look.kind].attributes);
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(...Object.keys(this.#look.samplers), ...CLIMATE_SAMPLERS);
  }

  override getUniforms(): { externalUniforms: string[] } {
    return { externalUniforms: [...CLIMATE_UNIFORMS] };
  }

  override bindForSubMesh(
    _buffer: UniformBuffer,
    scene: Scene,
    _engine: AbstractEngine,
    subMesh: SubMesh,
  ): void {
    const { effect } = subMesh;
    if (effect === null) {
      return;
    }
    for (const [name, texture] of Object.entries(this.#look.samplers)) {
      effect.setTexture(name, texture);
    }
    bindMaps(effect, this.#climate);
    const frame = scene.getFrameId();
    if (SENT.get(effect) === frame) {
      return;
    }
    SENT.set(effect, frame);
    bindClimate(effect, this.#climate);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    const { kind } = this.#look;
    if (shaderType === 'vertex') {
      const { definitions, position, world } = VERTICES[kind];
      return {
        CUSTOM_VERTEX_DEFINITIONS: COMMON + definitions,
        CUSTOM_VERTEX_UPDATE_POSITION: position,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: world,
        // Cała kępa liści bierze cień z jednego miejsca tuż przed koroną, więc nie jest pocięta.
        ...(kind === 'leaf' && {
          '!(vPositionFromLight\\d)=(lightMatrix\\d)\\*worldPos;':
            '$1=$2*vec4(vLightAt,1.0);',
        }),
      };
    }
    const { definitions, begin, surface, light } = FRAGMENTS[kind];
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: COMMON + FRAGMENT_COMMON + definitions,
      CUSTOM_FRAGMENT_MAIN_BEGIN: begin,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: surface,
      // Metaliczność i szorstkość zależą od warstwy, więc podmieniają stałe materiału.
      '!vec3 baseColor=surfaceAlbedo;reflectivityOutParams':
        'vec3 baseColor=surfaceAlbedo;aoOut.ambientOcclusionColor=vec3(vAo);vec4 vOwnReflectivity=vec4(vMetal,vRough,vReflectivityColor.ba);reflectivityOutParams',
      '!reflectivityBlock\\(\\s*vReflectivityColor': 'reflectivityBlock(vOwnReflectivity',
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: light + SUNLIGHT + LAMPLIGHT,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: FINISH,
    };
  }
}

export function createVillageMaterial(
  name: string,
  scene: Scene,
  climate: Climate,
  look: VillageLook,
): PBRMaterial {
  const material = new PBRMaterial(name, scene);
  material.albedoColor = Color3.White();
  material.metallic = 0;
  material.roughness = 1;
  // Trójkąty są nawinięte jak w glTF: przeciwnie do ruchu wskazówek zegara.
  material.sideOrientation = Material.CounterClockWiseSideOrientation;
  material.backFaceCulling = look.kind === 'terrain' || look.kind === 'solid';
  // Rozproszone światło nieba liczy się w pikselach, bo normalne zmieniają się dopiero tam.
  material.forceIrradianceInFragment = true;
  // Połysk na drobnych krawędziach nie iskrzy, bo szorstkość rośnie z krzywizną.
  material.enableSpecularAntiAliasing = true;
  new VillagePlugin(material, look, climate);
  return material;
}
