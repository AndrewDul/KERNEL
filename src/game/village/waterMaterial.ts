import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneFragment.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneFragmentDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneVertex.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneVertexDeclaration.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Climate } from './climate.js';
import { bindClimate, bindMaps, CLIMATE_SAMPLERS, CLIMATE_UNIFORMS } from './climateUniforms.js';
import { COMMON, FRAGMENT_COMMON } from './villageShader.js';
import type { WaterMirror } from './waterMirror.js';

/** Obrys kadłuba na wodzie. Ten sam kształt mają burty w structures.py. `boat` to środek oraz cosinus i sinus obrotu. */
export const HULL_GLSL = `
bool isInHull(vec2 p, vec4 boat, float share) {
  vec2 b = p - boat.xy;
  vec2 hull = vec2(b.x * boat.z - b.y * boat.w, b.x * boat.w + b.y * boat.z) / vec2(1.18, 2.8);
  float along = abs(hull.y);
  // Rufa jest ścięta prosto, więc sucho jest aż do pawęży. Dziób się zwęża.
  return hull.y > -1.0 && hull.y < 0.96 && abs(hull.x) < (hull.y < 0.0 ? 1.0 - 0.3 * pow(along, 2.4) : 1.0 - pow(along, 2.5)) * share;
}`;

Effect.ShadersStore['kernelWaterVertexShader'] = `
precision highp float;
#include<clipPlaneVertexDeclaration>
attribute vec3 position;
attribute vec4 wFlow;
uniform mat4 viewProjection;
varying vec3 vPositionW;
varying vec4 vFlow;
void main(){
  vPositionW = position;
  vFlow = wFlow;
  vec4 worldPos = vec4(position, 1.0);
  gl_Position = viewProjection * worldPos;
#include<clipPlaneVertex>
}`;

/**
 * Woda strumienia i jeziora. Drobne fale to szum przesuwany z prądem albo z wiatrem, barwa
 * zależy od głębokości, a odbicie od kąta patrzenia. Słońce iskrzy się na grzbietach.
 */
Effect.ShadersStore['kernelWaterFragmentShader'] = `
precision highp float;
varying vec3 vPositionW;
varying vec4 vFlow;
${COMMON}
${FRAGMENT_COMMON}
uniform vec4 wBoat;

#ifdef W_MIRROR
uniform sampler2D wMirror;
uniform mat4 wMirrorMatrix;
#endif

float aggregate(vec3 light){ return dot(light, vec3(0.34)); }
float depthMask(float depth){ return smoothstep(0.1, 0.5, depth); }

vec2 ripple(vec2 p, float t){
  vec2 e = vec2(0.09, 0.0);
  float a = vNoise(p), b = vNoise(p + e.xy), c = vNoise(p + e.yx);
  return vec2(b - a, c - a) / e.x;
}

/** Dwie fazy szumu płynące z prądem. Przenikają się, więc wzór się nie rozciąga. */
vec2 stream(vec2 p, vec2 flow, float t){
  float f1 = fract(t * 0.45), f2 = fract(t * 0.45 + 0.5);
  vec2 g1 = ripple((p - flow * f1 * 2.1) * vec2(3.1) + 13.0 * floor(t * 0.45), t);
  vec2 g2 = ripple((p - flow * f2 * 2.1) * vec2(3.1) + 13.0 * floor(t * 0.45 + 0.5) + 5.0, t);
  return mix(g1, g2, abs(f1 * 2.0 - 1.0));
}

${HULL_GLSL}
#include<clipPlaneFragmentDeclaration>
void main(){
#include<clipPlaneFragment>
  float t = vScene.x;
  vec2 p = vPositionW.xz;
  // Wnętrze kadłuba jest suche.
  if (isInHull(p, wBoat, 0.88)) { discard; }
  float depth = vFlow.x;
  float speed = length(vFlow.yz);
  vec2 breeze = vWind(p * 0.6, 0.5);
  vec2 slope = ripple(p * 0.55 - vec2(0.5, 0.2) * t * 0.55, t) * 0.055
    + ripple(p * 1.7 + vec2(0.3, -0.5) * t * 0.7, t) * 0.07 * (0.5 + length(breeze))
    + ripple(p * 4.3 - vec2(1.1, 0.4) * t * 0.9, t) * 0.032;
  slope = mix(slope, stream(p, vFlow.yz * 1.6, t) * 0.13 + ripple(p * 6.3 - vFlow.yz * t * 6.0, t) * 0.03, clamp(speed * 1.6, 0.0, 0.85));
  // Z daleka drobne fale są mniejsze od piksela, więc zostają tylko duże.
  slope *= mix(1.0, 0.6, smoothstep(24.0, 60.0, vScene.z));
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 eye = vec3(0.57735);
  float facing = max(0.0, dot(n, eye));
  float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
  // W dzień niebo tylko muska falę, żeby zostało widać barwę wody. Nocą odbija się mocniej.
  fresnel = clamp(fresnel * mix(1.5, 2.6, vSun.a) + 0.02, 0.0, 1.0);
  vec3 r = reflect(-eye, n);
  vec3 sky = vSkyAt(r, 0.12);
  float night = vSun.a;
#ifdef W_MIRROR
  {
    // Odbite domy, drzewa, most i pomost drżą na falach, w pionie mocniej niż na boki.
    vec4 at = wMirrorMatrix * vec4(p.x, V_WATER, p.y, 1.0);
    float sway = clamp(16.0 / vScene.z, 0.25, 1.5);
    vec2 uv = at.xy / at.w * 0.5 + 0.5 + vec2(slope.x - slope.y, (slope.x + slope.y) * 1.7) * 0.055 * sway;
    // Szerokie, wolne falowanie łamie proste krawędzie pni i gałęzi.
    float bend = vNoise(vec2(p.x + p.y, p.x - p.y) * vec2(1.7, 0.5) + t * vec2(0.5, 0.1)) - 0.5;
    uv.x += bend * 0.022 * sway;
    vec2 spread = vec2(0.0025 * sway, 0.004 * sway);
    vec4 seen = texture2D(wMirror, uv) * 0.5 + texture2D(wMirror, uv + spread) * 0.25 + texture2D(wMirror, uv - spread) * 0.25;
    float there = clamp(1.0 + min(seen.a, 0.0) / 1000.0, 0.0, 1.0);
    sky = sky * (1.0 - there) + min(seen.rgb, vec3(4.0));
    fresnel = mix(fresnel, max(fresnel, 0.4), there);
  }
#endif
  float cloud = vCloud(vPositionW);
  // Pod lustrem widać dno: im głębiej, tym mniej czerwieni, a na końcu sam błękit.
  float path = max(0.0, depth) * 1.7;
  vec3 deep = mix(vec3(0.004, 0.105, 0.19), vec3(0.008, 0.135, 0.165), clamp(speed * 1.5, 0.0, 1.0));
  vec3 shallow = vec3(0.05, 0.27, 0.22);
  float cover = 1.0 - exp(-path * 0.62);
  vec3 body = mix(shallow, deep, smoothstep(0.1, 2.4, depth)) * (0.55 + 0.6 * cloud) * vLevel.rgb;
  // Załamane światło na płytkim dnie.
  float net = vNoise(p * 2.6 + slope * 2.0 + t * 0.35) + vNoise(p * 2.9 - slope * 2.0 - t * 0.3);
  float caustic = pow(clamp(1.0 - abs(net - 1.0) * 2.6, 0.0, 1.0), 3.0) * exp(-path * 1.2) * cloud * clamp(aggregate(vSunshine.rgb), 0.0, 1.0);
  float edge = smoothstep(0.0, 0.16, depth);
  float lap = vNoise(p * 3.4 + slope * 3.0 + vec2(t * 0.25, -t * 0.18));
  float rim = (1.0 - smoothstep(0.02, 0.13 + 0.09 * sin(t * 0.8 + p.x * 0.7 + p.y * 0.5), depth + (lap - 0.5) * 0.12)) * step(0.0, depth + 0.05);
  float churn = vNoise((p - vFlow.yz * t * 1.5) * 4.2) * vNoise((p - vFlow.yz * t * 1.1) * 9.7 + 3.0);
  float riffle = smoothstep(0.5, 0.8, vNoise(vec2(dot(p, vec2(0.95, 0.3)) * 1.5, dot(p, vec2(-0.3, 0.95)) * 0.33) - vec2(0.0, 0.05 * t))) * clamp(speed * 1.4, 0.0, 1.0);
  float streak = smoothstep(0.46, 0.66, churn + riffle * 0.3) * riffle * 0.5;
  float foam = clamp(streak + smoothstep(0.34, 0.62, churn + vFlow.w * 0.42) * vFlow.w * 1.5 + rim * 0.42 * lap, 0.0, 0.92);
  vec3 toLight = -vSun.xyz;
  vec3 h = normalize(eye + toLight);
  float glint = pow(max(0.0, dot(n, h)), 420.0);
  // Smuga słońca albo księżyca: im niżej stoi, tym dłuższa i cieplejsza ścieżka na falach.
  vec2 away = normalize(toLight.xz);
  vec2 bent = r.xz + slope * 2.4;
  float across = dot(bent, vec2(-away.y, away.x));
  float toward = dot(bent, away);
  float low = 1.0 - smoothstep(0.25, 0.85, toLight.y);
  float trail = exp(-across * across * 26.0) * smoothstep(0.1, 0.75, toward) * low;
  // Łuski światła są szerokie i niskie, jak grzbiety fal widziane pod kątem.
  vec2 scale2 = vec2(p.x - p.y, p.x + p.y) * vec2(1.5, 4.1) * clamp(24.0 / vScene.z, 0.5, 1.3);
  float broken = smoothstep(0.45, 0.72, vNoise(scale2 + slope * 7.0 + t * vec2(0.3, -0.7)) * 0.65 + vNoise(scale2 * 2.3 - t * vec2(0.5, 0.9)) * 0.35);
  // Każdy widzi własną ścieżkę światła, więc wędruje ona razem z kamerą.
  float lane = dot(p - vFocus.xz, vec2(-away.y, away.x)) + slope.x * 9.0;
  float width = 1.6 + 0.075 * vScene.z;
  float path2 = exp(-lane * lane / (width * width));
  trail *= (0.06 + 1.7 * broken) * path2;
  // Iskra ma zawsze kilka pikseli, niezależnie od przybliżenia.
  vec2 spot = p * 130.0 / vScene.z;
  vec2 cell = floor(spot);
  float star = smoothstep(0.32, 0.05, length(fract(spot) - 0.5)) * step(0.965, vHash(cell + floor(t * 3.0))) * smoothstep(0.80, 0.95, dot(n, h));
  vec3 colour = body * cover + vec3(0.35, 0.5, 0.36) * caustic * 0.35;
  float alpha = cover;
  colour = colour * (1.0 - fresnel) + sky * fresnel;
  // Gwiazdy odbite w spokojnej wodzie.
  float stars = night * (1.0 - vSkyTop.a) * smoothstep(0.02, 0.0, vSunAt.y + 0.16) * (1.0 - clamp(speed * 4.0, 0.0, 1.0));
  if (stars > 0.01) {
    vec2 far = (p + slope * 1.6) * 1.7;
    vec2 at = floor(far);
    float chance = vHash(at + 41.0);
    vec2 off = vec2(vHash(at + 3.0), vHash(at + 9.0)) * 0.6 + 0.2;
    float dotSize = 0.035 + 0.05 * vScene.z / 60.0;
    colour += vec3(0.75, 0.86, 1.0) * stars * step(0.72, chance) * smoothstep(dotSize, dotSize * 0.3, length(fract(far) - off)) * (0.35 + 0.65 * sin(t * (0.7 + chance) + chance * 90.0) * sin(t * (0.7 + chance) + chance * 90.0)) * 0.8 * depthMask(depth);
  }
  alpha = alpha + fresnel * (1.0 - alpha);
  colour = mix(colour, vec3(0.82, 0.88, 0.88) * vLevel.rgb * (0.5 + 0.5 * cloud), foam);
  alpha = max(alpha, foam) * edge;
  // Droga słońca jest złota, a księżyca srebrna, i nie wypala fal do białości.
  vec3 path3 = mix(vec3(0.72, 0.47, 0.24), vec3(2.6), night) * trail;
  colour = colour * edge + (glint * 6.0 + star * 5.0 * mix(1.0, path2, low) + path3) * vSunshine.rgb * cloud * edge * (1.0 - foam * 0.7);
  // Lampy odbijają się w wodzie jako drżące, pionowe smugi.
  if (vSunshine.a > 0.002) {
    vec3 warm = vec3(0.0);
    for (int part = 0; part < V_LAMP_PARTS; part++) {
      vec4 ids = vLampIds(p, part);
      for (int i = 0; i < 4; i++) {
        int id = int(ids[i]);
        if (id == 0) { break; }
        vec4 light = texelFetch(vLampData, ivec2(id, 1), 0);
        if (light.a >= 2.0 || light.r + light.g < 0.004) { continue; }
        vec3 to = texelFetch(vLampData, ivec2(id, 0), 0).xyz - vPositionW;
        vec3 ray = normalize(r + vec3(slope.x, 0.0, slope.y) * 1.5);
        float flat2 = max(0.0, dot(to, ray));
        vec3 miss = to - ray * flat2;
        float sideways = dot(miss, vec3(0.70711, 0.0, -0.70711));
        float upward = length(miss - vec3(0.70711, 0.0, -0.70711) * sideways);
        warm += light.rgb * exp(-sideways * sideways * 34.0 - upward * upward * 1.5) * step(0.0, to.y);
        float d2 = dot(to, to);
        warm += light.rgb * 0.012 / (0.4 + d2);
      }
    }
    colour += warm * 0.11 * edge * (0.7 + 0.6 * broken);
    alpha = max(alpha, min(0.9, warm.r * 0.05) * edge);
  }
  // Strumień niesie dane: rzędy zer i jedynek płyną z prądem i gasną na płyciznach.
  float current = clamp(speed * 3.0, 0.0, 1.0);
  vec2 data = vec2(p.x - slope.x * 0.35, p.y - slope.y * 0.35 - sign(vFlow.z + 0.0001) * t * 0.62) / vec2(0.36, 0.5);
  float column = floor(data.x);
  data.y += vHash(vec2(column, 3.0)) * 7.0 + t * 0.12 * (vHash(vec2(column, 9.0)) - 0.5);
  vec2 field = floor(data);
  float chance = vHash(field + 17.0);
  float show = step(0.52, chance) * (0.35 + 0.65 * vHash(field + 5.0)) * (0.75 + 0.25 * sin(t * 2.0 + chance * 60.0));
  vec2 glyph = fract(data);
  glyph = (vec2(glyph.x, 1.0 - glyph.y) - 0.5) / vec2(0.78, 0.8) + 0.5;
  float digit = vDigit(glyph, step(0.76, chance), 0.1 + vScene.z * 0.004) * show * step(max(abs(glyph.x - 0.5), abs(glyph.y - 0.5)), 0.5);
  float wash = digit * current * smoothstep(0.12, 0.5, depth) * (1.0 - foam) * (0.7 + 0.3 * cloud);
  colour += vec3(0.1, 0.62, 0.66) * wash * mix(1.0, 0.42, night);
  alpha = max(alpha, wash * 0.5);
  // Na jeziorze zera i jedynki unoszą się na falach: prosto do kamery, skupiskami, i powoli gasną.
  float still = (1.0 - smoothstep(0.02, 0.12, speed)) * smoothstep(0.35, 1.1, depth);
  if (still > 0.01) {
    // Kołyszą się na szerokich falach. Drobne zmarszczki rozrywałyby kształt cyfr.
    vec2 float2 = p + ripple(p * 0.32 - vec2(0.3, 0.12) * t, t) * 0.09 + slope * 0.22 + vec2(0.16, -0.05) * t;
    vec2 upright = vec2(float2.x - float2.y, (float2.x + float2.y) * 0.57735) * 0.70711;
    float big = clamp(vScene.z / 34.0, 0.8, 1.8);
    vec2 grid = upright / (vec2(0.74, 1.02) * big);
    float lane2 = floor(grid.x);
    grid.y += vHash(vec2(lane2, 21.0)) * 5.0;
    vec2 at2 = floor(grid);
    float luck = vHash(at2 + 53.0);
    // Skupiska wędrują razem z wodą, a każda cyfra ma własny rytm zapalania.
    float swarm = smoothstep(0.42, 0.7, vNoise(at2 * 0.16 + 7.0));
    float pulse = smoothstep(-0.2, 0.7, sin(t * (0.35 + 0.4 * luck) + luck * 70.0));
    vec2 sign2 = fract(grid);
    sign2 = (vec2(sign2.x, 1.0 - sign2.y) - 0.5) / vec2(0.66, 0.7) + 0.5;
    float number = vDigit(sign2, step(0.72, luck), 0.08 + vScene.z * 0.0022) * step(max(abs(sign2.x - 0.5), abs(sign2.y - 0.5)), 0.5);
    float lit = number * step(0.34, luck) * swarm * pulse * still * (0.55 + 0.45 * vHash(at2 + 8.0));
    colour += mix(vec3(0.2, 0.72, 0.8), vec3(0.06, 0.34, 0.42), night) * lit * 0.62;
    alpha = max(alpha, lit * 0.5);
  }
  float back = dot(vPositionW - vFocus, vec3(-0.57735));
  float haze = clamp((back + 4.0) / 90.0, 0.0, 1.0) * smoothstep(14.0, 60.0, vScene.z) * vSide.a * 0.6;
  haze = max(haze, vMistAt(vPositionW) * edge);
  colour = mix(colour, vMist.rgb * alpha, haze);
  gl_FragColor = vec4(colour, alpha);
}`;

export function createWaterMaterial(
  scene: Scene,
  climate: Climate,
  mirror?: WaterMirror,
): ShaderMaterial {
  const material = new ShaderMaterial(
    'woda',
    scene,
    { vertex: 'kernelWater', fragment: 'kernelWater' },
    {
      // Null: tylko wtedy, gdy scena jest odcięta, czyli przy zapisywaniu mapy.
      useClipPlane: null,
      attributes: ['position', 'wFlow'],
      uniforms: ['viewProjection', 'wBoat', 'wMirrorMatrix', ...CLIMATE_UNIFORMS],
      samplers: ['wMirror', ...CLIMATE_SAMPLERS],
      defines: mirror === undefined ? [] : ['#define W_MIRROR'],
      needAlphaBlending: true,
    },
  );
  // Barwa jest już pomnożona przez krycie, więc błyski dodają się także na płyciźnie.
  material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.onBindObservable.add(() => {
    const effect = material.getEffect();
    bindClimate(effect, climate);
    bindMaps(effect, climate);
    effect.setFloat4('wBoat', ...climate.boat);
    if (mirror !== undefined) {
      effect.setTexture('wMirror', mirror.texture);
      effect.setMatrix('wMirrorMatrix', mirror.matrix);
    }
  });
  return material;
}
