import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Quality } from './quality.js';
import type { ViewArea } from './view.js';

/**
 * Okluzja otoczenia dla kamery ortogonalnej. Głębię zapisują materiały w kanale alfa,
 * więc okluzja widzi dokładnie to samo co obraz, także dachy w trakcie znikania.
 */
Effect.ShadersStore['kernelOcclusionFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 size;    // wymiary kadru w metrach
uniform vec2 texel;
const float RADIUS = 0.6;
const int SAMPLES = 12;

vec3 at(vec2 uv){ return vec3((uv - 0.5) * size, -texture2D(textureSampler, uv).a); }

void main(){
  vec4 color = texture2D(textureSampler, vUV);
  vec3 p = at(vUV);
  vec3 r = at(vUV + vec2(texel.x, 0.0)) - p;
  vec3 l = p - at(vUV - vec2(texel.x, 0.0));
  vec3 t = at(vUV + vec2(0.0, texel.y)) - p;
  vec3 b = p - at(vUV - vec2(0.0, texel.y));
  vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float occlusion = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float angle = (float(i) + noise) * 2.39996;
    float reach = sqrt((float(i) + 0.5) / float(SAMPLES)) * RADIUS;
    vec3 v = at(vUV + vec2(cos(angle), sin(angle)) * reach / size) - p;
    float distance2 = dot(v, v);
    float falloff = max(0.0, 1.0 - distance2 / (RADIUS * RADIUS * 2.0));
    occlusion += max(0.0, dot(normal, v) / sqrt(distance2 + 0.0001) - 0.15) * falloff;
  }
  gl_FragColor = vec4(color.rgb, clamp(1.0 - occlusion * 2.3 / float(SAMPLES), 0.0, 1.0));
}`;

Effect.ShadersStore['kernelOcclusionBlurFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 texel;
void main(){
  vec3 color = texture2D(textureSampler, vUV).rgb;
  float occlusion = 0.0;
  for (int y = -1; y < 3; y++) {
    for (int x = -1; x < 3; x++) {
      occlusion += texture2D(textureSampler, vUV + (vec2(float(x), float(y)) - 0.5) * texel).a;
    }
  }
  occlusion /= 16.0;
  // Świecące powierzchnie nie ciemnieją w zakamarkach.
  float light = max(color.r, max(color.g, color.b));
  gl_FragColor = vec4(color * mix(occlusion, 1.0, smoothstep(0.5, 1.6, light)), 1.0);
}`;

export interface PostProcessing {
  /** Wyłącza okluzję i wielokrotne próbkowanie. FXAA dalej wygładza krawędzie. */
  setLight: (isLight: boolean) => void;
}

/** Naświetlenie i barwy obrazu. Każdy rozdział ma własny nastrój. */
export interface ImageLook {
  clearColor: Color4;
  exposure: number;
  contrast: number;
  bloom: { threshold: number; weight: number };
  vignette: number;
  saturation: number;
  shadows: { hue: number; density: number };
  highlights: { hue: number; density: number };
}

/** Deszczowa noc The Bin: chłodne cienie i lekko ciepłe światła, jak w kolorowaniu filmowym. */
export const NIGHT_LOOK: ImageLook = {
  clearColor: new Color4(0.024, 0.037, 0.067, 1),
  exposure: 1.35,
  contrast: 1.12,
  bloom: { threshold: 0.75, weight: 0.3 },
  vignette: 1.4,
  saturation: 12,
  shadows: { hue: 225, density: 35 },
  highlights: { hue: 28, density: 12 },
};

/** Okluzja otoczenia, poświata, mapowanie tonów, filmowa korekcja barw i wygładzanie krawędzi. */
export function createPostProcessing(
  scene: Scene,
  camera: Camera,
  quality: Quality,
  view: ViewArea,
  look: ImageLook = NIGHT_LOOK,
): PostProcessing {
  const engine = scene.getEngine();
  scene.clearColor = look.clearColor;

  const effects: PostProcess[] = [];
  if (quality.ambientOcclusion) {
    const create = (name: string, fragment: string, uniforms: string[]): PostProcess =>
      new PostProcess(
        name,
        fragment,
        uniforms,
        null,
        1,
        camera,
        Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
        engine,
        false,
        null,
        Constants.TEXTURETYPE_HALF_FLOAT,
      );
    const occlusion = create('occlusion', 'kernelOcclusion', ['size', 'texel']);
    occlusion.samples = quality.msaa;
    occlusion.onApply = (effect) => {
      effect.setFloat2('size', view.halfWidth * 2, view.halfHeight * 2);
      effect.setFloat2('texel', 1 / occlusion.width, 1 / occlusion.height);
    };
    const blur = create('occlusion blur', 'kernelOcclusionBlur', ['texel']);
    blur.onApply = (effect) => {
      effect.setFloat2('texel', 1 / blur.width, 1 / blur.height);
    };
    effects.push(occlusion, blur);
  }

  const pipeline = new DefaultRenderingPipeline('film', true, scene, [camera]);
  if (!quality.ambientOcclusion) {
    pipeline.samples = quality.msaa;
  }
  pipeline.fxaaEnabled = true;
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = look.bloom.threshold;
  pipeline.bloomWeight = look.bloom.weight;
  pipeline.bloomKernel = 56;
  pipeline.bloomScale = quality.bloomScale;

  pipeline.imageProcessingEnabled = true;
  const image = pipeline.imageProcessing;
  image.toneMappingEnabled = true;
  image.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  image.exposure = look.exposure;
  image.contrast = look.contrast;
  image.vignetteEnabled = true;
  image.vignetteWeight = look.vignette;
  image.vignetteStretch = 0.4;
  image.vignetteColor = new Color4(0.01, 0.015, 0.04, 0);
  image.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
  const curves = new ColorCurves();
  curves.globalSaturation = look.saturation;
  curves.shadowsHue = look.shadows.hue;
  curves.shadowsDensity = look.shadows.density;
  curves.highlightsHue = look.highlights.hue;
  curves.highlightsDensity = look.highlights.density;
  image.colorCurvesEnabled = true;
  image.colorCurves = curves;

  let isLight = false;
  return {
    setLight: (wanted) => {
      if (wanted === isLight) {
        return;
      }
      isLight = wanted;
      for (const [index, effect] of effects.entries()) {
        if (isLight) {
          camera.detachPostProcess(effect);
        } else {
          // Okluzja czyta głębię z obrazu sceny, więc musi być przed poświatą.
          camera.attachPostProcess(effect, index);
        }
      }
      if (effects.length === 0) {
        pipeline.samples = isLight ? 1 : quality.msaa;
      }
    },
  };
}
