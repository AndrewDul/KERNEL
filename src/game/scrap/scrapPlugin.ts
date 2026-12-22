import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

/**
 * Dane efektu na wierzchołku sterty: rodzaj, faza, okres albo opóźnienie i miejsce na długości
 * przewodu. Dzięki nim przewody i diody świecą niezależnie, choć cała strefa to jedna siatka.
 */
export const SCRAP_KIND = 'kScrap';

export const EFFECTS = { none: 0, wire: 1, forkedWire: 2, standby: 3, drive: 4 } as const;

const FUNCTIONS = `
#ifdef KERNEL_SCRAP
bool kIsWire(){ return vScrap.x > 0.5 && vScrap.x < 2.5; }

float kSlot(float k, float phase, float low, float high){
  return k * (low + high) * 0.5 + (high - low) * 0.25 * sin(k * 5.12 + phase * 19.31);
}

/** Czas od ostatniego zdarzenia. Odstępy zdarzeń wypadają nierówno między low i high. */
float kSince(float time, float phase, float low, float high){
  float mean = (low + high) * 0.5;
  float t = time + phase * mean;
  float k = floor(t / mean);
  if (kSlot(k, phase, low, high) > t) { k -= 1.0; }
  else if (kSlot(k + 1.0, phase, low, high) <= t) { k += 1.0; }
  return t - kSlot(k, phase, low, high);
}

/** Smuga światła biegnąca przewodem. Na rozwidleniu słabnie ku końcom ramion. */
vec3 kPulse(float time){
  float phase = vScrap.y;
  float gap = abs(vScrap.w - fract(time / vScrap.z + phase));
  gap = min(gap, 1.0 - gap);
  float amount = 0.04 + 0.06 * (0.5 + 0.5 * sin((time + phase * 5.0) * 0.8));
  float split = vScrap.x > 1.5 ? 1.0 - 0.78 * smoothstep(0.42, 1.0, vScrap.w) : 1.0;
  return vec3(0.84, 0.56, 1.0) * exp(-750.0 * gap * gap) * amount * split;
}

/** Jasność diody czuwania zasilacza (3) albo jednej z trzech diod dysku (4). */
float kDiode(float time){
  if (vScrap.x < 3.5) {
    float d = kSince(time, vScrap.y, 12.0, 23.0);
    return 0.04 + 0.48 * (smoothstep(0.0, 0.5, d) - smoothstep(0.5, 1.5, d));
  }
  float d = kSince(time, vScrap.y, 14.0, 25.0) - vScrap.z;
  float wave = sin(clamp(d, 0.0, 1.0) * 3.14159265);
  return 0.04 + 0.49 * wave * wave;
}
#endif
`;

/** Rysuje w materiale stert przewody bez tekstur, ich impulsy i diody. */
export class ScrapPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    super(material, 'KernelScrap', 190, { KERNEL_SCRAP: false }, true, true);
  }

  override getClassName(): string {
    return 'ScrapPlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    defines['KERNEL_SCRAP'] = mesh.isVerticesDataPresent(SCRAP_KIND);
  }

  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    if (mesh.isVerticesDataPresent(SCRAP_KIND)) {
      attributes.push(SCRAP_KIND);
    }
  }

  override getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef KERNEL_SCRAP
attribute vec4 ${SCRAP_KIND};
varying vec4 vScrap;
#endif
`,
        CUSTOM_VERTEX_MAIN_END: `
#ifdef KERNEL_SCRAP
vScrap = ${SCRAP_KIND};
#endif
`,
      };
    }
    return {
      CUSTOM_FRAGMENT_BEGIN: `
#ifdef KERNEL_SCRAP
precision highp float;
varying vec4 vScrap;
#endif
`,
      CUSTOM_FRAGMENT_DEFINITIONS: FUNCTIONS,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
#ifdef KERNEL_SCRAP
if (kIsWire()) {
  surfaceAlbedo = vec3(0.21, 0.035, 0.28);
  normalW = normalize(vNormalW);
}
#endif
`,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
#ifdef KERNEL_SCRAP
if (vScrap.x > 0.5 && vScrap.x < 2.5) {
  metallicRoughness = vec2(0.15, 0.21);
}
#endif
`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef KERNEL_SCRAP
if (kIsWire()) {
  finalEmissive = kPulse(kScene.x);
} else if (vScrap.x > 2.5) {
  finalEmissive *= kDiode(kScene.x);
}
#endif
`,
    };
  }
}
