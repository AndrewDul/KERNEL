import type { Camera } from '@babylonjs/core/Cameras/camera.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector2 } from '@babylonjs/core/Maths/math.vector.js';
import { BlurPostProcess } from '@babylonjs/core/PostProcesses/blurPostProcess.js';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess.js';
import '@babylonjs/core/PostProcesses/postProcessManager.js';
import '@babylonjs/core/Shaders/ShadersInclude/helperFunctions.js';
import '@babylonjs/core/Shaders/ShadersInclude/imageProcessingDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/imageProcessingFunctions.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Detail, Quality } from './quality.js';
import type { ViewArea } from './view.js';

/** Alfa liścia w obrazie sceny. Okluzja pomija takie piksele, także na wygładzonych brzegach. */
export const NO_OCCLUSION = 4000;

/**
 * Okluzja otoczenia dla kamery ortogonalnej. Głębię zapisują materiały w kanale alfa,
 * więc okluzja widzi dokładnie to samo co obraz, także dachy w trakcie znikania. Liczy się w
 * połowie rozdzielczości, a obok niej zostaje głębia, według której wygładza ją składanie.
 */
Effect.ShadersStore['kernelOcclusionFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D sceneSampler;
uniform sampler2D textureSampler;
uniform vec2 size;    // wymiary kadru w metrach
uniform vec2 texel;
const float RADIUS = 0.6;
const int SAMPLES = 12;

float deep(vec2 uv){ return texture2D(sceneSampler, uv).a; }
vec3 at(vec2 uv){ return vec3((uv - 0.5) * size, -deep(uv)); }

void main(){
  vec2 here = (floor(vUV / texel) + 0.5) * texel;
  vec3 p = at(here);
  if (-p.z > 90.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
  vec3 r = at(here + vec2(texel.x, 0.0)) - p;
  vec3 l = p - at(here - vec2(texel.x, 0.0));
  vec3 t = at(here + vec2(0.0, texel.y)) - p;
  vec3 b = p - at(here - vec2(0.0, texel.y));
  vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float occlusion = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float angle = (float(i) + noise) * 2.39996;
    float reach = sqrt((float(i) + 0.5) / float(SAMPLES)) * RADIUS;
    vec3 v = at(here + vec2(cos(angle), sin(angle)) * reach / size) - p;
    float distance2 = dot(v, v);
    float falloff = max(0.0, 1.0 - distance2 / (RADIUS * RADIUS * 2.0));
    occlusion += max(0.0, dot(normal, v) / sqrt(distance2 + 0.0001) - 0.15) * falloff;
  }
  gl_FragColor = vec4(clamp(1.0 - occlusion * 2.3 / float(SAMPLES), 0.0, 1.0), -p.z, 0.0, 1.0);
}`;

/** Jasne miejsca obrazu, z których powstaje poświata. */
Effect.ShadersStore['kernelGlareFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D sceneSampler;
uniform float threshold;
uniform float exposure;
void main(){
  vec3 color = min(texture2D(sceneSampler, vUV).rgb, vec3(24.0));
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722)) * exposure;
  // Miękki próg: mały jasny punkt w ruchu nie zapala się i nie gaśnie skokiem.
  gl_FragColor = vec4(color * smoothstep(threshold * 0.85, threshold * 1.15, luma), 1.0);
}`;

/** Składa obraz: scena, okluzja i poświata, a potem naświetlenie, mapowanie tonów i barwy. */
Effect.ShadersStore['kernelComposeFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;   // poświata
uniform sampler2D sceneSampler;
uniform sampler2D occlusionSampler;
uniform vec4 blend;                 // teksel okluzji, jej siła, siła poświaty
#include<imageProcessingDeclaration>
#include<helperFunctions>
#include<imageProcessingFunctions>

float shade(float depth){
  float sum = 0.0;
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 side = vec2(float(i & 1) * 2.0 - 1.0, float(i >> 1) * 2.0 - 1.0);
    vec2 near = texture2D(occlusionSampler, vUV + side * blend.xy).rg;
    // Cień z innej głębi nie przechodzi przez krawędź, więc wokół postaci nie ma poświaty.
    float weight = 1.0 / (0.08 + abs(near.g - depth));
    sum += near.r * weight;
    total += weight;
  }
  return sum / total;
}

void main(){
  vec4 result = texture2D(sceneSampler, vUV);
  if (blend.z > 0.0 && result.a < 90.0) {
    // Świecące powierzchnie nie ciemnieją w zakamarkach.
    float light = max(result.r, max(result.g, result.b));
    float open = mix(shade(result.a), 1.0, smoothstep(0.5, 1.6, light));
    result.rgb *= mix(1.0, open, blend.z);
  }
  result.rgb = max(result.rgb + texture2D(textureSampler, vUV).rgb * blend.w, vec3(0.0));
  gl_FragColor = vec4(applyImageProcessing(vec4(result.rgb, 1.0)).rgb, 1.0);
}`;

/**
 * Ostatni krok, już w pełnej rozdzielczości płótna. Wygładza schodki, które zostały po
 * próbkowaniu, powiększa obraz i wyostrza go zależnie od miejscowego kontrastu, więc krawędzie
 * nie dostają obwódek. Ziarno mniejsze niż jeden odcień usuwa pasy na gładkich przejściach.
 */
Effect.ShadersStore['kernelFinishFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 texel;
uniform vec2 strength;  // wygładzanie, wyostrzanie
uniform vec4 glitch;    // środek w obrazie, promień jako część wysokości, siła
uniform vec3 glitchTime; // czas, proporcje obrazu, udział ruchu
vec2 place;
float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 at(vec2 shift){ return texture2D(textureSampler, place + shift * texel).rgb; }
void main(){
  place = vUV;
  // Miejscowe zakłócenie: przesunięte paski obrazu, szum i chwilowe zanikanie w kole o miękkim brzegu.
  float trouble = 0.0;
  float beat = 0.0;
  if (glitch.w > 0.001) {
    vec2 away = (vUV - glitch.xy) * vec2(glitchTime.y, 1.0) / glitch.z;
    trouble = glitch.w * smoothstep(1.0, 0.25, length(away));
    if (trouble > 0.001) {
      beat = floor(glitchTime.x * 9.0);
      float band = floor(vUV.y * 46.0 + beat * 0.37);
      float jump = hash(vec2(band, beat));
      float slide = (jump - 0.5) * step(0.62, hash(vec2(band * 1.7, beat + 3.0)));
      place.x += slide * 0.055 * trouble * glitchTime.z;
      vec2 cell = floor(vUV * vec2(30.0 * glitchTime.y, 30.0));
      float tear = step(0.9, hash(cell + beat));
      place += (vec2(hash(cell.yx + beat), hash(cell + 7.0)) - 0.5) * 0.05 * tear * trouble * glitchTime.z;
    }
  }
  vec3 c = at(vec2(0.0));
  vec3 n = at(vec2(0.0, 1.0)), s = at(vec2(0.0, -1.0));
  vec3 e = at(vec2(1.0, 0.0)), w = at(vec2(-1.0, 0.0));
  float m = luma(c), a = luma(n), b = luma(s), r = luma(e), l = luma(w);
  float low = min(m, min(min(a, b), min(r, l)));
  float high = max(m, max(max(a, b), max(r, l)));
  float range = high - low;
  vec3 color = c;
  if (strength.x > 0.0 && range > max(0.055, high * 0.16)) {
    // Kierunek krawędzi, jak w FXAA: uśrednia się wzdłuż niej, a nie w poprzek.
    float nw = luma(at(vec2(-0.5, 0.5))), ne = luma(at(vec2(0.5, 0.5)));
    float sw = luma(at(vec2(-0.5, -0.5))), se = luma(at(vec2(0.5, -0.5)));
    vec2 way = vec2((nw + ne) - (sw + se), (sw + nw) - (se + ne));
    way.x = -way.x;
    float least = 1.0 / (min(abs(way.x), abs(way.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078));
    way = clamp(way * least, -6.0, 6.0);
    vec3 near = 0.5 * (at(way * -0.16667) + at(way * 0.16667));
    vec3 wide = near * 0.5 + 0.25 * (at(way * -0.5) + at(way * 0.5));
    float far = luma(wide);
    color = mix(c, far < low || far > high ? near : wide, strength.x);
  }
  vec3 least = min(c, min(min(n, s), min(e, w)));
  vec3 most = max(c, max(max(n, s), max(e, w)));
  vec3 room = sqrt(clamp(min(least, 1.0 - most) / max(most, vec3(0.004)), 0.0, 1.0));
  float amount = -0.2 * strength.y * dot(room, vec3(0.3, 0.6, 0.1));
  color = clamp((color + (n + s + e + w) * amount) / (1.0 + 4.0 * amount), 0.0, 1.0);
  if (trouble > 0.001) {
    float noise = hash(floor(gl_FragCoord.xy / 2.0) + beat);
    float line = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.6 + glitchTime.x * 9.0);
    vec3 split = vec3(at(vec2(5.0, 0.0) * trouble).r, color.g, at(vec2(-5.0, 0.0) * trouble).b);
    color = mix(color, split, 0.75 * trouble * glitchTime.z);
    color = mix(color, vec3(noise * 0.5 + 0.12) * vec3(0.7, 1.0, 1.08), 0.3 * trouble);
    color *= 1.0 - 0.22 * trouble * line;
    // Całe płaty na moment gasną, jakby powierzchnia przestawała się rysować.
    vec2 patch_ = floor(vUV * vec2(11.0 * glitchTime.y, 11.0));
    color *= 1.0 - 0.3 * trouble * step(0.86, hash(patch_ + floor(glitchTime.x * 2.5)));
  }
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(color + (grain - 0.5) / 255.0, 1.0);
}`;

/** Rzeczywisty stan obróbki obrazu, do narzędzi i pomiarów. */
export interface ImageState {
  samples: number;
  hasFxaa: boolean;
  hasOcclusion: boolean;
  sharpness: number;
  /** Wymiary, w których rysuje się świat, i ich stosunek do płótna. */
  width: number;
  height: number;
  scale: number;
}

/** Ręczne poprawki z narzędzi deweloperskich, dodawane do nastroju pory dnia. */
export interface Grade {
  exposure: number;
  contrast: number;
  saturation: number;
  bloom: number;
}

export interface ScreenGlitch {
  x: number;
  y: number;
  /** Część wysokości obrazu. */
  radius: number;
  strength: number;
  time: number;
  /** Udział przesunięć. Zmniejsza go ustawienie ograniczonego ruchu. */
  motion: number;
}

export interface PostProcessing {
  /**
   * `clean` wyłącza okluzję, a `light` zostawia dwie próbki na krawędziach. `scale` to ułamek
   * rozdzielczości świata. Płótno i napisy zostają ostre.
   */
  setDetail: (detail: Detail, scale?: number) => void;
  readonly state: ImageState;
  /** Porównanie metod wygładzania w narzędziach deweloperskich. */
  setAntialiasing: (samples: number, hasFxaa: boolean, sharpness?: number) => void;
  /** Płynnie zmieniane naświetlenie i barwy. */
  setLook: (look: ImageLook) => void;
  readonly grade: Grade;
  /** Miejscowe zakłócenie obrazu: środek na ekranie od −1 do 1, promień i siła od 0 do 1. */
  setGlitch: (glitch: ScreenGlitch) => void;
  /**
   * Oddalenie kamery od 0 do 1. Z daleka szczegóły są mniejsze od piksela, więc wyostrzanie
   * tylko wzmacniałoby ich migotanie w ruchu.
   */
  calm: number;
  /** Udział rozdzielczości płótna wynikający z samego profilu, bez chwilowych ograniczeń. */
  readonly baseScale: number;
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
  /** `neutral` zachowuje barwy słonecznego dnia, a filmowe `aces` pasuje do nocy w Koszu. */
  tones?: 'aces' | 'neutral';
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

const BLOOM_KERNEL = 56;
const SHARPNESS = 0.45;

/** Silnik czyta ten ułamek przy każdej klatce, ale nie daje do niego publicznego dostępu. */
function setRatio(process: PostProcess, ratio: number): void {
  (process as unknown as { _options: number })._options = ratio;
}

/**
 * Okluzja otoczenia, poświata, mapowanie tonów, filmowa korekcja barw, wygładzanie krawędzi i
 * wyostrzanie. Świat rysuje się w rozdzielczości profilu, a ostatni krok w pełnej.
 */
export function createPostProcessing(
  scene: Scene,
  camera: Camera,
  quality: Quality,
  view: ViewArea,
  look: ImageLook = NIGHT_LOOK,
): PostProcessing {
  const engine = scene.getEngine();
  scene.clearColor = look.clearColor;
  let samples = quality.msaa;
  let hasFxaa = true;
  let sharpness = SHARPNESS;
  let calm = 0;
  let detail: Detail = 'full';
  let wantedScale = 1;
  let hasOcclusion = quality.ambientOcclusion;
  const grade: Grade = { exposure: 1, contrast: 0, saturation: 0, bloom: 1 };

  const image = new ImageProcessingConfiguration();
  image.toneMappingEnabled = true;
  image.exposure = look.exposure;
  image.contrast = look.contrast;
  image.vignetteEnabled = true;
  image.vignetteWeight = look.vignette;
  image.vignetteStretch = 0.4;
  image.vignetteColor = new Color4(0.01, 0.015, 0.04, 0);
  const curves = new ColorCurves();
  curves.shadowsHue = look.shadows.hue;
  curves.highlightsHue = look.highlights.hue;
  image.colorCurvesEnabled = true;
  image.colorCurves = curves;
  // Materiały oddają liniowe światło, bo obraz naświetla dopiero składanie.
  scene.imageProcessingConfiguration.applyByPostProcess = true;
  let glow = look.bloom;

  const make = (
    name: string,
    fragment: string,
    uniforms: string[],
    samplers: string[],
    type: number,
    defines: string | null = null,
  ): PostProcess =>
    new PostProcess(name, fragment, {
      uniforms,
      samplers,
      size: 1,
      camera,
      samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
      engine,
      textureType: type,
      defines,
    });
  const half = Constants.TEXTURETYPE_HALF_FLOAT;
  const occlusion = make(
    'okluzja',
    'kernelOcclusion',
    ['size', 'texel'],
    ['sceneSampler'],
    half,
  );
  const glare = make(
    'jasne miejsca',
    'kernelGlare',
    ['threshold', 'exposure'],
    ['sceneSampler'],
    half,
  );
  const kernel = BLOOM_KERNEL * quality.bloomScale;
  const [blurX, blurY] = [new Vector2(1, 0), new Vector2(0, 1)].map(
    (direction, index) =>
      new BlurPostProcess(
        `poświata ${String(index)}`,
        direction,
        kernel,
        quality.bloomScale,
        camera,
        Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
        engine,
        false,
        half,
      ),
  ) as [BlurPostProcess, BlurPostProcess];
  const compose = make(
    'składanie',
    'kernelCompose',
    [
      'blend',
      'exposureLinear',
      'contrast',
      'vInverseScreenSize',
      'vignetteSettings1',
      'vignetteSettings2',
      'vCameraColorCurveNegative',
      'vCameraColorCurveNeutral',
      'vCameraColorCurvePositive',
    ],
    ['sceneSampler', 'occlusionSampler'],
    half,
    [
      '#define IMAGEPROCESSING',
      '#define EXPOSURE',
      '#define CONTRAST',
      '#define VIGNETTE',
      '#define VIGNETTEBLENDMODEMULTIPLY',
      '#define COLORCURVES',
      `#define TONEMAPPING ${look.tones === 'neutral' ? '3' : '2'}`,
    ].join('\n'),
  );
  const finish = make(
    'wykończenie',
    'kernelFinish',
    ['texel', 'strength', 'glitch', 'glitchTime'],
    [],
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );

  /** Efekt, do którego obrazu rysuje się scena. */
  const first = (): PostProcess => (hasOcclusion ? occlusion : glare);
  occlusion.onApply = (effect) => {
    effect.setTextureFromPostProcess('sceneSampler', occlusion);
    effect.setFloat2('size', view.halfWidth * 2, view.halfHeight * 2);
    effect.setFloat2('texel', 1 / occlusion.width, 1 / occlusion.height);
  };
  glare.onApply = (effect) => {
    effect.setTextureFromPostProcess('sceneSampler', first());
    effect.setFloat('threshold', glow.threshold);
    effect.setFloat('exposure', image.exposure);
  };
  compose.onApply = (effect) => {
    effect.setTextureFromPostProcess('sceneSampler', first());
    // Bez okluzji pod tą nazwą stoi poświata, bo próbnik nie może zostać pusty.
    effect.setTextureFromPostProcess('occlusionSampler', hasOcclusion ? glare : compose);
    effect.setFloat4(
      'blend',
      1 / glare.width,
      1 / glare.height,
      hasOcclusion ? 1 : 0,
      glow.weight * grade.bloom,
    );
    image.outputTextureWidth = finish.width;
    image.outputTextureHeight = finish.height;
    image.bind(effect);
  };
  let glitch: ScreenGlitch = { x: 0, y: 0, radius: 0.2, strength: 0, time: 0, motion: 1 };
  finish.onApply = (effect) => {
    effect.setFloat4('glitch', glitch.x / 2 + 0.5, glitch.y / 2 + 0.5, glitch.radius, glitch.strength);
    effect.setFloat3('glitchTime', glitch.time, finish.width / Math.max(1, finish.height), glitch.motion);
    effect.setFloat2('texel', 1 / finish.width, 1 / finish.height);
    // Powiększony obraz potrzebuje więcej ostrości.
    const lost = 1 - finish.width / Math.max(1, engine.getRenderWidth(true));
    effect.setFloat2(
      'strength',
      hasFxaa ? (samples > 1 ? 0.75 : 1) : 0,
      sharpness * (1 + lost) * (1 - calm * 0.85),
    );
  };

  /** Udział wynikający z budżetu pikseli profilu. */
  const baseScale = (): number => {
    const pixels = engine.getRenderWidth(true) * engine.getRenderHeight(true);
    return Math.min(1, Math.sqrt(quality.pixelBudget / Math.max(1, pixels)));
  };
  let applied = 0;
  const resize = (): void => {
    const scale = baseScale() * wantedScale;
    if (scale === applied) {
      return;
    }
    applied = scale;
    setRatio(occlusion, scale);
    setRatio(glare, hasOcclusion ? scale * 0.5 : scale);
    setRatio(blurX, scale * quality.bloomScale);
    setRatio(blurY, scale * quality.bloomScale);
    setRatio(compose, scale * quality.bloomScale);
    setRatio(finish, scale);
  };
  const applySamples = (): void => {
    const wanted = detail === 'light' ? Math.min(2, samples) : samples;
    occlusion.samples = hasOcclusion ? wanted : 1;
    glare.samples = hasOcclusion ? 1 : wanted;
  };
  if (!hasOcclusion) {
    camera.detachPostProcess(occlusion);
  }
  const resized = engine.onResizeObservable.add(resize);
  scene.onDisposeObservable.addOnce(() => {
    engine.onResizeObservable.remove(resized);
    if (!hasOcclusion) {
      occlusion.dispose(camera);
    }
  });
  resize();
  applySamples();

  const applyLook = (next: ImageLook): void => {
    scene.clearColor = next.clearColor;
    glow = next.bloom;
    image.exposure = next.exposure * grade.exposure;
    image.contrast = next.contrast + grade.contrast;
    image.vignetteWeight = next.vignette;
    curves.globalSaturation = next.saturation + grade.saturation;
    curves.shadowsDensity = next.shadows.density;
    curves.highlightsDensity = next.highlights.density;
  };
  applyLook(look);

  return {
    grade,
    get calm() {
      return calm;
    },
    set calm(value) {
      calm = value;
    },
    get baseScale() {
      return baseScale();
    },
    get state() {
      const target = first();
      return {
        samples: target.samples,
        hasFxaa,
        hasOcclusion,
        sharpness,
        width: target.width,
        height: target.height,
        scale: applied,
      };
    },
    setAntialiasing: (wanted, isOn, sharp = SHARPNESS) => {
      samples = wanted;
      hasFxaa = isOn;
      sharpness = sharp;
      applySamples();
    },
    setLook: applyLook,
    setGlitch: (next) => {
      glitch = next;
    },
    setDetail: (wanted, scale = 1) => {
      detail = wanted;
      wantedScale = scale;
      const isOccluded = quality.ambientOcclusion && detail === 'full';
      if (isOccluded !== hasOcclusion) {
        hasOcclusion = isOccluded;
        if (isOccluded) {
          // Okluzja czyta głębię z obrazu sceny, więc musi być pierwsza.
          camera.attachPostProcess(occlusion, 0);
        } else {
          camera.detachPostProcess(occlusion);
        }
        applied = 0;
      }
      resize();
      applySamples();
    },
  };
}
