import { OPEN_HOUSES, SUN_DIRECTION, WATER_LEVEL } from './climate.js';

/** Wspólne funkcje: szum, wiatr, cienie chmur i odsłanianie wnętrz. */
export const COMMON = `
#define V_HOUSES ${String(OPEN_HOUSES)}
#define V_SUN vec3(${SUN_DIRECTION.map((value) => value.toFixed(3)).join(', ')})
#define V_WATER ${WATER_LEVEL.toFixed(2)}
uniform vec4 vScene;      // czas, siła wiatru, szerokość kadru, wysokość stóp Pixa
uniform vec3 vFocus;
uniform vec4 vHero;       // tułów Pixa i promień odsłonięcia
uniform vec4 vHouseArea[V_HOUSES];
uniform vec4 vHouseLevel[V_HOUSES];

float vHash(vec2 p){
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float vNoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vHash(i), vHash(i + vec2(1.0, 0.0)), f.x),
             mix(vHash(i + vec2(0.0, 1.0)), vHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

/** Zero albo jedynka w polu 1 × 1, z miękkim brzegiem. */
float vDigit(vec2 p, float isOne, float soft){
  vec2 q = (p - 0.5) * 2.0;
  float ring = abs(length(q / vec2(0.62, 0.86)) - 0.82) - 0.17;
  float bar = max(abs(q.x - 0.05) - 0.14, abs(q.y) - 0.84);
  float foot = max(abs(q.x) - 0.48, abs(q.y + 0.74) - 0.12);
  float flag = max(abs(q.x + q.y * 0.0 + 0.2) - 0.2, abs(q.y - 0.5 - q.x * 0.6) - 0.13);
  float d = isOne > 0.5 ? min(bar, min(foot, flag)) : ring;
  return 1.0 - smoothstep(-soft, soft, d);
}

/** Wspólny wiatr z zachodu. Podmuchy przesuwają się falami, więc cała łąka faluje razem. */
vec2 vWind(vec2 xz, float phase){
  float t = vScene.x;
  vec2 along = vec2(0.93, 0.36);
  float gust = vNoise(xz * 0.075 - along * t * 0.42);
  float swell = sin(dot(xz, along) * 0.55 - t * 1.9 + gust * 4.0);
  float power = vScene.y * (0.35 + 1.1 * gust * gust + 0.28 * swell);
  float flutter = sin(t * (2.6 + phase * 1.7) + phase * 40.0 + xz.x * 0.9);
  return along * power + vec2(-along.y, along.x) * flutter * 0.16 * vScene.y;
}
`;

export const FRAGMENT_COMMON = `
/** Jaka część powierzchni zostaje widoczna: 1 cała, 0 nic. */
float vHouseVisible(vec3 p){
  float visible = 1.0;
  for (int i = 0; i < V_HOUSES; i++) {
    float open = vHouseLevel[i].y;
    if (open <= 0.0) { continue; }
    vec4 area = vHouseArea[i];
    float height = p.y - vHouseLevel[i].x;
    #ifdef V_ROOF
    // Dach leży na osobnych siatkach i znika w całości, razem z okapem i daszkami.
    vec2 beside = max(area.xy - p.xz, p.xz - area.zw);
    if (max(beside.x, beside.y) < 5.0) { visible = min(visible, 1.0 - open); }
    #else
    #ifdef V_WALLS
    bool isAbove = height > 3.32;
    #else
    // Drzewa i przedmioty znikają tylko tam, gdzie zasłaniają podłogę.
    bool isAbove = false;
    #endif
    if (isAbove) {
      vec2 out2 = max(area.xy - p.xz, p.xz - area.zw);
      // Dach razem z okapem i daszkami, które zasłaniałyby pokoje.
      if (max(out2.x, out2.y) < 3.2) { visible = min(visible, 1.0 - open); }
    } else if (height > 0.9) {
      // Punkt podłogi zasłonięty przez ten fragment, bo kamera patrzy wzdłuż (-1, -1, -1).
      vec2 behind = p.xz - height;
      vec2 depth = min(behind - area.xy, area.zw - behind);
      if (min(depth.x, depth.y) > -0.2) { visible = min(visible, 1.0 - open); }
    }
    #endif
  }
  return visible;
}

/** Korony drzew przed Pixem robią się przejrzyste. */
float vHeroVisible(vec3 p, float least){
  vec3 d = p - vHero.xyz;
  float front = dot(d, vec3(0.57735));
  vec2 side = vec2((d.x - d.z) * 0.70711, d.y * 0.8165 - (d.x + d.z) * 0.40825);
  float r = length(side) / vHero.w;
  return front < 0.4 ? 1.0 : mix(least, 1.0, smoothstep(0.62, 1.15, r));
}

float vDither(){
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}

/** Miękkie cienie chmur wędrujące po ziemi. */
float vCloud(vec3 p){
  vec2 at = (p.xz - V_SUN.xz / V_SUN.y * p.y) * 0.016 - vec2(0.021, 0.008) * vScene.x;
  float n = vNoise(at) * 0.62 + vNoise(at * 2.3 + 7.0) * 0.28 + vNoise(at * 5.1 + 3.0) * 0.1;
  return mix(1.0, 0.66, smoothstep(0.58, 0.78, n));
}

/** Układ styczny z pochodnych. Zastępuje styczne zapisane w wierzchołkach. */
vec3 vBend(vec3 n, vec3 p, vec2 uv, vec2 slope){
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 px = cross(dy, n), py = cross(n, dx);
  vec3 t = px * ux.x + py * uy.x;
  vec3 b = px * ux.y + py * uy.y;
  float s = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
  return normalize(n * sqrt(max(0.05, 1.0 - dot(slope, slope))) + (t * slope.x + b * slope.y) * s);
}
`;

/** Rozproszone światło przechodzi przez liście, a chmury przygaszają słońce. */
export const SUNLIGHT = `
float vShade = vCloud(vPositionW);
finalDiffuse *= vShade;
#ifdef SPECULARTERM
finalSpecularScaled *= vShade;
#endif
`;

/** Lekka letnia mgiełka w głębi kadru i głębia dla okluzji otoczenia w kanale alfa. */
export const FINISH = `
float vDepth = dot(vPositionW - vFocus, vec3(-0.57735));
float vHaze = clamp((vDepth + 4.0) / 90.0, 0.0, 1.0) * smoothstep(14.0, 60.0, vScene.z);
finalColor.rgb = mix(finalColor.rgb, vec3(0.62, 0.76, 0.86), vHaze * 0.07);
#ifndef V_BLEND
finalColor.a = vDepth;
#endif
`;

const TERRAIN_FRAGMENT = `
varying vec4 vSplatA;
varying vec4 vSplatB;
uniform highp sampler2DArray vGroundColour;
uniform highp sampler2DArray vGroundRelief;
`;

/**
 * Osiem materiałów podłoża. Granice wyznacza nie sam udział, ale też wysokość szczegółów,
 * dlatego trawa wrasta między kamienie, a żwir rozsypuje się po ziemi.
 */
const TERRAIN_SURFACE = `
vec2 vAt = vPositionW.xz * 0.5;
float vPatch = vNoise(vPositionW.xz * 0.31);
float vWide = vNoise(vPositionW.xz * 0.045 + 11.0);
float vMetal = 0.0;
float vRough = 0.0;
float vAo = 1.0;
{
  float w[8];
  w[0] = vSplatA.x; w[1] = vSplatA.y; w[2] = vSplatA.z; w[3] = vSplatA.w;
  w[4] = vSplatB.x; w[5] = vSplatB.y; w[6] = vSplatB.z; w[7] = vSplatB.w;
  vec2 dx = dFdx(vAt), dy = dFdy(vAt);
  // Drugi odczyt jest obrócony i przesunięty, a szum wybiera między nimi.
  vec2 at2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * vAt * 0.87 + 0.37;
  vec2 dx2 = dFdx(at2), dy2 = dFdy(at2);
  float turn = smoothstep(0.38, 0.62, vNoise(vPositionW.xz * 0.23 + 4.0));
  vec3 colour = vec3(0.0);
  vec3 relief = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 8; i++) {
    if (w[i] < 0.02) { continue; }
    float layer = float(i);
    vec4 c;
    vec3 r;
    #ifdef V_DETILING
    if (turn < 0.999 || i == 7) {
      c = textureGrad(vGroundColour, vec3(vAt, layer), dx, dy);
      r = textureGrad(vGroundRelief, vec3(vAt, layer), dx, dy).xyz;
    }
    if (turn > 0.001 && i != 7) {
      vec4 c2 = textureGrad(vGroundColour, vec3(at2, layer), dx2, dy2);
      vec3 r2 = textureGrad(vGroundRelief, vec3(at2, layer), dx2, dy2).xyz;
      c = turn > 0.999 ? c2 : mix(c, c2, turn);
      r = turn > 0.999 ? r2 : mix(r, r2, turn);
    }
    #else
    c = textureGrad(vGroundColour, vec3(vAt, layer), dx, dy);
    r = textureGrad(vGroundRelief, vec3(vAt, layer), dx, dy).xyz;
    #endif
    float bright = dot(c.rgb, vec3(0.4));
    float weight = w[i] * w[i] * (0.25 + bright * 2.2);
    weight *= weight;
    colour += c.rgb * weight;
    relief += r * weight;
    total += weight;
  }
  colour /= total;
  relief /= total;
  float green = clamp(vSplatA.x + vSplatA.y, 0.0, 1.0);
  // Trawa ma odcienie od soczystej do spłowiałej od słońca. Te same liczy shader źdźbeł.
  colour *= mix(vec3(1.0), mix(vec3(0.88, 0.94, 0.62), vec3(1.36, 1.14, 0.74), vWide) * (0.82 + 0.34 * vPatch), green);
  colour *= 0.9 + 0.2 * mix(0.5, vPatch, 1.0 - green);
  // Przy wodzie ziemia jest mokra: ciemniejsza i gładsza.
  float wet = 1.0 - smoothstep(0.03, 0.34, vPositionW.y - V_WATER + (vPatch - 0.5) * 0.12);
  colour *= mix(1.0, 0.52, wet);
  surfaceAlbedo = colour;
  vRough = mix(clamp(relief.z, 0.3, 1.0), 0.42, wet * 0.8);
  vec2 slope = relief.xy * 2.0 - 1.0;
  normalW = vBend(normalW, vPositionW, vAt, slope * 0.9);
}
`;

const SOLID_FRAGMENT = `
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCodes;
uniform highp sampler2DArray vSolidColour;
uniform highp sampler2DArray vSolidRelief;
`;

/** Jeden materiał dla murów, dachów, drewna, metalu, kory i kamieni. */
const SOLID_SURFACE = `
float vMetal = 0.0;
float vRough = 0.8;
float vAo = vTints.a;
vec3 vGlow = vec3(0.0);
{
  float layer = floor(vCodes.x + 0.5);
  float upper = floor(vCodes.y + 0.5);
  bool isCap = false;
  #ifdef V_HOUSE
  isCap = !gl_FrontFacing;
  #endif
  #ifdef V_GLASS
  if (gl_FrontFacing) {
    // Z zewnątrz szyba jest ciemna i odbija niebo.
    surfaceAlbedo = vec3(0.012, 0.02, 0.024);
    vRough = 0.07;
    normalW = normalize(normalW + 0.03 * vec3(vNoise(vPositionW.xy * 2.1) - 0.5, vNoise(vPositionW.zy * 1.7) - 0.5, 0.0));
  } else {
    // Od środka widać rozmyte, jasne podwórko.
    float leaves = vNoise(vec2(vPositionW.x + vPositionW.z, vPositionW.y) * 3.1);
    vGlow = mix(vec3(0.34, 0.46, 0.2) * (0.6 + 0.8 * leaves), vec3(0.78, 0.92, 1.0), smoothstep(1.5, 2.3, vPositionW.y - vHouseLevel[0].x + leaves * 0.7)) * 0.9;
    surfaceAlbedo = vec3(0.02);
    vRough = 0.3;
  }
  #else
  if (isCap) {
    // Przekrój ściany po odsłonięciu wnętrza: pełny, jasny mur zamiast pustej skorupy.
    surfaceAlbedo = vec3(0.34, 0.27, 0.2);
    normalW = vec3(0.0, 1.0, 0.0);
    vAo = 1.0;
    vRough = 0.95;
  } else if (layer > 16.5) {
    // Wnętrze komputera. Płyta i nadruki to maski, a barwę podaje model.
    vec3 paint = vTints.rgb * 2.0;
    paint *= paint;
    float grain = vNoise(vPositionW.xz * 7.0 + vPositionW.y * 5.0);
    if (layer < 19.5) {
      vec3 mask = texture(vSolidColour, vec3(vUvs, layer - 1.0)).rgb;
      vec3 relief = texture(vSolidRelief, vec3(vUvs, layer - 1.0)).xyz;
      normalW = vBend(normalW, vPositionW, vUvs, relief.xy * 2.0 - 1.0);
      vRough = clamp(relief.z, 0.2, 1.0);
      if (layer < 17.5) {
        vec3 trace = paint * 3.0 + vec3(0.02, 0.05, 0.045);
        surfaceAlbedo = mix(paint, trace, mask.r);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62, 0.6, 0.52), mask.b);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.86, 0.52, 0.15), mask.g);
        vMetal = 0.7 * mask.g;
      } else if (layer < 18.5) {
        surfaceAlbedo = mask * paint;
        vMetal = 0.6 * (1.0 - smoothstep(0.36, 0.44, vRough));
      } else {
        // vCodes.z: 0 to jasny znak na barwnym tle, 1 barwny znak na ciemnej fudze.
        vec3 ground = mix(paint, paint * 0.12, vCodes.z);
        surfaceAlbedo = mix(ground, mix(vec3(0.84, 0.8, 0.7), paint, vCodes.z), mask.r);
        vRough = mix(vRough, 0.85, vCodes.z);
      }
      surfaceAlbedo *= 0.9 + 0.2 * grain;
    } else {
      surfaceAlbedo = paint * (0.86 + 0.28 * grain);
      bool isChrome = layer > 20.5;
      vRough = isChrome ? 0.3 + 0.12 * grain : 0.42 + 0.16 * grain;
      vMetal = isChrome ? 0.8 : 0.0;
    }
  } else if (layer > 15.5) {
    surfaceAlbedo = vTints.rgb * 0.5;
    vGlow = vTints.rgb * vTints.rgb * 2.6;
    vRough = 0.4;
  } else {
    vec2 uv = vUvs;
    vec3 colour = texture(vSolidColour, vec3(uv, layer)).rgb;
    vec3 relief = texture(vSolidRelief, vec3(uv, layer)).xyz;
    vec3 tint = vTints.rgb * 2.0;
    colour *= tint * tint;
    // Tekstura starego drewna jest ciemna, a słońce wybieliło deski we wsi.
    if (layer == 3.0) { colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))), colour, 0.8) * 1.8; }
    float amount = vCodes.z;
    if (amount > 0.004) {
      vec3 colour2 = texture(vSolidColour, vec3(uv, upper)).rgb;
      vec3 relief2 = texture(vSolidRelief, vec3(uv, upper)).xyz;
      // Brzeg tynku i mchu jest poszarpany.
      float edge = vNoise(vPositionW.xz * 5.3 + vPositionW.y * 4.1) * 0.6 + vNoise(vPositionW.zx * 17.0 - vPositionW.y * 15.0) * 0.4;
      float share = smoothstep(0.44, 0.56, amount * 1.24 - 0.12 + (edge - 0.5) * 0.62);
      // Pod odpadniętym tynkiem widać cień jego krawędzi.
      float rim = share * (1.0 - share) * 4.0;
      colour = mix(colour, colour2, share) * (1.0 - 0.38 * rim);
      relief = mix(relief, relief2, share);
    }
    // Deszcz i kurz: mury są ciemniejsze przy ziemi i pod okapem.
    colour *= 0.88 + 0.24 * vNoise(vPositionW.xz * 0.9 + vPositionW.y * 0.7);
    vec2 slope = relief.xy * 2.0 - 1.0;
    normalW = vBend(normalW, vPositionW, uv, slope);
    vRough = clamp(relief.z, 0.12, 1.0);
    vMetal = layer == 7.0 ? 0.55 : 0.0;
    // Wypalona dachówka jest bardziej ruda niż czerwona.
    if (layer == 5.0) { colour *= vec3(1.0, 1.4, 1.3); }
    if (layer == 13.0) { colour = mix(vec3(dot(colour, vec3(0.4, 0.4, 0.2))), colour, 0.55); }
    surfaceAlbedo = colour;
  }
  #endif
}
`;

const LEAF_FRAGMENT = `
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCrown;
uniform sampler2D vLeafColour;
uniform sampler2D vLeafRelief;
`;

const LEAF_DISCARD = `
vec4 vLeaf = texture2D(vLeafColour, vUvs);
{
  // Na małych mipmapach krycie zanika, więc z daleka próg łagodnieje i korony nie rzedną.
  vec2 texel = max(abs(dFdx(vUvs)), abs(dFdy(vUvs))) * vec2(textureSize(vLeafColour, 0));
  vLeaf.a *= 1.0 + 0.28 * clamp(log2(max(texel.x, texel.y) + 0.001), 0.0, 5.0);
  float shown = min(vHeroVisible(vPositionW, 0.12), vHouseVisible(vPositionW));
  if (vLeaf.a < 0.42 || (shown < 0.999 && shown <= vDither())) { discard; }
}
`;

const LEAF_SURFACE = `
float vMetal = 0.0;
float vRough = 0.62;
float vAo = vTints.a;
{
  vec4 relief = texture2D(vLeafRelief, vUvs);
  vec3 side = gl_FrontFacing ? normalW : -normalW;
  vec2 slope = relief.xy * 2.0 - 1.0;
  side = vBend(side, vPositionW, vUvs, slope * 0.8);
  // Normalna korony daje miękkie, bryłowe światło, a normalna liścia drobne błyski.
  normalW = normalize(vCrown * 1.25 + side * 0.65);
  vec3 tint = vTints.rgb * 2.0;
  surfaceAlbedo = toLinearSpace(vLeaf.rgb) * tint * tint * vec3(1.28, 1.06, 0.78);
  vRough = 0.66 + 0.3 * relief.z;
}
`;

/** Słońce prześwieca przez liście od tyłu. */
const LEAF_LIGHT = `
float vThrough = max(0.0, dot(vCrown, V_SUN) * 0.6 + 0.4);
finalDiffuse += surfaceAlbedo * vec3(1.15, 1.25, 0.45) * vThrough * 0.75 * vAo * clamp(aggShadow * 1.4 - 0.25, 0.0, 1.0);
`;

const FLORA_FRAGMENT = `
varying vec4 vTints;
varying vec3 vBlade;
`;

const FLORA_SURFACE = `
float vMetal = 0.0;
float vRough = 0.7;
float vAo = vTints.a < 0.02 ? 1.0 : vTints.a;
{
  float rib = 0.9 + 0.16 * abs(vBlade.x);
  surfaceAlbedo = vTints.rgb * vTints.rgb * rib;
  normalW = normalize(gl_FrontFacing ? normalW : -normalW);
  normalW = normalize(vec3(0.0, 1.1, 0.0) + normalW * 0.6);
}
`;

const FLORA_LIGHT = `
// Okluzja równa zero oznacza diodę: środek kwiatu, pestkę albo koniec światłowodu.
if (vTints.a < 0.02) { finalEmissive += surfaceAlbedo * 1.7; }
finalDiffuse += surfaceAlbedo * vec3(0.95, 1.0, 0.5) * vBlade.y * 0.42 * clamp(aggShadow * 1.4 - 0.25, 0.0, 1.0);
`;

const HOUSE_DISCARD = `
{
  float shown = vHouseVisible(vPositionW);
  if (shown < 0.999 && shown <= vDither()) { discard; }
}
`;

export type VillageKind = 'terrain' | 'solid' | 'house' | 'leaf' | 'flora';

export interface FragmentParts {
  definitions: string;
  begin: string;
  surface: string;
  light: string;
}

export const FRAGMENTS: Readonly<Record<VillageKind, FragmentParts>> = {
  terrain: { definitions: TERRAIN_FRAGMENT, begin: '', surface: TERRAIN_SURFACE, light: '' },
  solid: { definitions: SOLID_FRAGMENT, begin: HOUSE_DISCARD, surface: SOLID_SURFACE, light: 'finalEmissive += vGlow;' },
  house: { definitions: SOLID_FRAGMENT, begin: HOUSE_DISCARD, surface: SOLID_SURFACE, light: 'finalEmissive += vGlow;' },
  leaf: { definitions: LEAF_FRAGMENT, begin: LEAF_DISCARD, surface: LEAF_SURFACE, light: LEAF_LIGHT },
  flora: { definitions: FLORA_FRAGMENT, begin: HOUSE_DISCARD, surface: FLORA_SURFACE, light: FLORA_LIGHT },
};

/** Zakres współrzędnych tekstury zapisanych w 16 bitach, jak w mesh.py. */
export const UV_SPAN = 32;

const SOLID_VERTEX = `
attribute vec2 vUv;
attribute vec4 vTint;
attribute vec2 vCode;
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCodes;
`;

const SOLID_POSITION = `
vUvs = vUv * ${UV_SPAN.toFixed(1)};
vTints = vTint;
float vLayers = floor(vCode.x * 65535.0 + 0.5);
vCodes = vec3(mod(vLayers, 256.0), floor(vLayers / 256.0), vCode.y);
`;

export interface VertexParts {
  attributes: readonly string[];
  definitions: string;
  position: string;
  world: string;
}

/** Gnie całe drzewo i drży gałązkami. `vTint.a` to okluzja, `vSway` ruchliwość wierzchołka. */
const TREE_WORLD = `
{
  vec3 root = vec3(finalWorld[3]);
  float tall = max(0.0, worldPos.y - root.y);
  float phase = fract(root.x * 0.37 + root.z * 0.71);
  vec2 push = vWind(root.xz, phase);
  worldPos.xz += push * tall * tall * 0.0028;
  V_SWAY
  vPositionW = worldPos.xyz;
}
`;

const LEAF_SWAY = `
  vec2 small = vWind(worldPos.xz * 1.7 + worldPos.y, fract(vSway.x * 7.3));
  float beat = sin(vScene.x * (3.1 + vSway.x * 2.3) + vSway.x * 60.0 + worldPos.y * 1.3);
  worldPos.xyz += vec3(small.x, beat * 0.35 * vScene.y, small.y) * vSway.y * 0.16;
`;

export const VERTICES: Readonly<Record<VillageKind, VertexParts>> = {
  terrain: {
    attributes: ['vSplat0', 'vSplat1'],
    definitions: `
attribute vec4 vSplat0;
attribute vec4 vSplat1;
varying vec4 vSplatA;
varying vec4 vSplatB;
`,
    position: 'vSplatA = vSplat0; vSplatB = vSplat1;',
    world: '',
  },
  solid: {
    attributes: ['vUv', 'vTint', 'vCode'],
    definitions: SOLID_VERTEX,
    position: SOLID_POSITION,
    world: `
#ifdef V_TREE
${TREE_WORLD.replace('V_SWAY', '')}
#endif
`,
  },
  house: {
    attributes: ['vUv', 'vTint', 'vCode'],
    definitions: SOLID_VERTEX,
    position: SOLID_POSITION,
    world: '',
  },
  leaf: {
    attributes: ['vUv', 'vTint', 'vSway', 'vRound'],
    definitions: `
attribute vec2 vUv;
attribute vec4 vTint;
attribute vec2 vSway;
attribute vec3 vRound;
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCrown;
`,
    position: 'vUvs = vUv; vTints = vTint;',
    world: `
vCrown = normalize(mat3(finalWorld) * vRound);
{
  // Odcień każdego drzewa trochę się różni.
  float own = vHash(floor(finalWorld[3].xz * 3.0));
  vTints.rgb *= mix(vec3(0.93, 0.97, 0.9), vec3(1.06, 1.02, 0.98), own);
}
${TREE_WORLD.replace('V_SWAY', LEAF_SWAY)}
`,
  },
  flora: {
    attributes: ['vTint', 'vSway', 'vPlace', 'vLook'],
    definitions: `
attribute vec4 vTint;     // barwa i okluzja
attribute vec2 vSway;     // giętkość i strona źdźbła
attribute vec4 vPlace;    // położenie i skala
attribute vec4 vLook;     // obrót, odcień, wysokość, faza
varying vec4 vTints;
varying vec3 vBlade;
`,
    position: `
{
  float angle = vLook.x * 6.28319;
  float c = cos(angle), s = sin(angle);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vec3 grown = positionUpdated * vPlace.w;
  grown.y *= 0.72 + 0.56 * vLook.z;
  positionUpdated = turn * grown;
  normalUpdated = turn * normalUpdated;
  vec2 push = vWind(vPlace.xz, vLook.w) * 0.9;
  // Pix rozchyla wysoką trawę wokół nóg.
  vec2 away = vPlace.xz + positionUpdated.xz * 0.5 - vHero.xz;
  float near = 1.0 - smoothstep(0.35, 1.15, length(away));
  near *= 1.0 - smoothstep(0.6, 1.4, abs(vPlace.y - vScene.w));
  push += normalize(away + 0.0001) * near * 2.6;
  float bend = vSway.x * vPlace.w;
  vec2 lean = push * bend * 0.34;
  positionUpdated.xz += lean;
  positionUpdated.y -= dot(lean, lean) * 0.55 / max(0.2, bend) + near * bend * 0.12;
  positionUpdated += vPlace.xyz;
  // Ten sam odcień co na podłożu, więc źdźbła wyrastają z łąki, a nie leżą na niej.
  float wide = vNoise(vPlace.xz * 0.045 + 11.0);
  float local = vNoise(vPlace.xz * 0.31);
  vec3 tone = mix(vec3(1.0, 0.98, 0.76), vec3(1.26, 1.1, 0.8), wide) * (0.9 + 0.17 * local);
  float isGreen = step(vTint.r, vTint.g * 1.02) * step(vTint.b, vTint.g * 0.9);
  vTints = vec4(vTint.rgb * mix(vec3(1.0), tone, isGreen) * (0.9 + 0.2 * vLook.y), vTint.a);
  vBlade = vec3(vSway.y, clamp(vSway.x * 1.4, 0.0, 1.0), 0.0);
}
`,
    // Silnik uznaje kępy za kopie z własnymi macierzami, których tu nie ma.
    world: `
worldPos = vec4(positionUpdated, 1.0);
vPositionW = positionUpdated;
vNormalW = normalize(normalUpdated);
`,
  },
};
