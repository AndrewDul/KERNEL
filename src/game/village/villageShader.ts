import { SKY } from '../daytime/skyShader.js';
import { NO_OCCLUSION } from '../postprocess.js';
import { OPEN_HOUSES, WATER_LEVEL } from './climate.js';
import { LAMP_CELL, LAMPS_PER_CELL } from './lamps.js';

/** Wspólne funkcje: szum, wiatr, cienie chmur i odsłanianie wnętrz. */
export const COMMON = `
#define V_HOUSES ${String(OPEN_HOUSES)}
#define V_WATER ${WATER_LEVEL.toFixed(2)}
#define V_LAMP_CELL ${LAMP_CELL.toFixed(1)}
#define V_LAMP_SIDE ${String(192 / LAMP_CELL)}
#define V_LAMP_PARTS ${String(LAMPS_PER_CELL / 4)}
uniform vec4 vScene;      // czas, siła wiatru, szerokość kadru, wysokość stóp Pixa
uniform vec3 vFocus;
uniform vec4 vHero;       // tułów Pixa i promień odsłonięcia
uniform vec4 vDetail;     // spokój szczegółów, udział i powiększenie kęp, próbki na piksel
uniform vec3 vFriend;     // stopy Patcha
uniform vec3 vGuest;      // stopy najbliższego mieszkańca
uniform float vSwap;      // przejście między wariantami modelu
uniform vec3 vLeaves;     // udział kęp liści, ich powiększenie i siła prześwitywania
uniform vec4 vHouseArea[V_HOUSES];
uniform vec4 vHouseLevel[V_HOUSES];
uniform highp sampler2D vGroundMap; // wysokość ziemi, wilgotność i otwarte niebo
${SKY}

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

/** Naturalne, mniej nasycone barwy roślin. */
vec3 vNatural(vec3 c, float amount){
  return mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, amount);
}
/**
 * Odcień łąki: chłodna świeża zieleń w zagłębieniach, soczysta w słońcu i miejscami spłowiała
 * na wzniesieniach. Szerokie plamy zamiast drobnego szumu. Wspólny dla ziemi i źdźbeł.
 */
vec3 vMeadow(vec2 xz){
  float wide = vNoise(xz * 0.045 + 11.0);
  float broad = vNoise(xz * 0.11 + 3.0);
  float patch2 = vNoise(xz * 0.31);
  vec3 tone = mix(vec3(0.63, 0.87, 0.53), vec3(0.95, 1.05, 0.52), smoothstep(0.18, 0.7, wide));
  tone = mix(tone, vec3(1.24, 1.04, 0.66), smoothstep(0.62, 0.92, wide * 0.7 + broad * 0.38) * 0.7);
  return tone * (0.84 + 0.22 * broad + 0.08 * patch2);
}
#define V_GROUND vec3(0.108, 0.142, 0.05)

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

/** Jaka część powierzchni zostaje widoczna: 1 cała, 0 nic. */
float vHouseVisible(vec3 p){
  float visible = 1.0;
  #ifndef V_ROOM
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
  #endif
  return visible;
}

/**
 * Próg znikania. Świat jest wnętrzem systemu, więc rzeczy rozpadają się na sześciany o boku
 * ćwierci metra, od góry w dół. Kropki rozsiane po pikselach wyglądały jak usterka obrazu.
 */
float vBlock(vec3 p){
  vec3 cell = floor(p * 4.0 + 0.013);
  float own = vHash(cell.xz + cell.y * 17.3);
  // Dom rozbiera się od kalenicy, a poszarpany brzeg ma tylko metr czy dwa.
  float rise = clamp((cell.y * 0.25 - vHero.y + 0.8) / 8.0, 0.0, 1.0);
  return clamp(own * 0.24 + 0.76 * rise, 0.002, 0.998);
}

/** Miękkie cienie chmur wędrujące po ziemi. */
float vCloud(vec3 p){
  vec2 at = (p.xz - vSun.xz / vSun.y * p.y) * 0.016 - vec2(0.021, 0.008) * vScene.x;
  float n = vNoise(at) * 0.62 + vNoise(at * 2.3 + 7.0) * 0.28 + vNoise(at * 5.1 + 3.0) * 0.1;
  return mix(1.0, 0.66, smoothstep(0.58, 0.78, n));
}
`;

export const FRAGMENT_COMMON = `
uniform highp sampler2D vLampCells;
uniform highp sampler2D vLampData;

/** Numery lamp pola, w którym leży punkt. */
vec4 vLampIds(vec2 xz, int part){
  ivec2 cell = ivec2(floor((xz + 96.0) / V_LAMP_CELL));
  if (cell.x < 0 || cell.y < 0 || cell.x >= V_LAMP_SIDE || cell.y >= V_LAMP_SIDE) { return vec4(0.0); }
  return floor(texelFetch(vLampCells, ivec2(cell.x * V_LAMP_PARTS + part, cell.y), 0) * 255.0 + 0.5);
}

/** Ciepłe światło lamp, okien i pokoi. \`shine\` zbiera ich połysk na powierzchni. */
vec3 vLampLight(vec3 p, vec3 n, float wrap, float gloss, out float shine){
  vec3 sum = vec3(0.0);
  shine = 0.0;
  for (int part = 0; part < V_LAMP_PARTS; part++) {
    vec4 ids = vLampIds(p.xz, part);
    for (int i = 0; i < 4; i++) {
      int id = int(ids[i]);
      if (id == 0) { return sum; }
      vec4 light = texelFetch(vLampData, ivec2(id, 1), 0);
      if (light.r + light.g < 0.004) { continue; }
      vec4 at = texelFetch(vLampData, ivec2(id, 0), 0);
      vec3 to = at.xyz - p;
      float d2 = dot(to, to);
      float edge = clamp(1.0 - d2 / (at.w * at.w), 0.0, 1.0);
      if (edge <= 0.0) { continue; }
      vec4 side = texelFetch(vLampData, ivec2(id, 2), 0);
      float mask = 1.0;
      // Pokój oświetla szeroki klosz, więc ściana tuż przy nim nie dostaje jaskrawej plamy.
      float soft = light.a >= 2.0 ? 3.2 : 0.5;
      if (light.a >= 2.0) {
        // Lampa pokoju nie świeci poza ściany domu.
        mask = step(side.x - 0.12, p.x) * step(p.x, side.z + 0.12) * step(side.y - 0.12, p.z) * step(p.z, side.w + 0.12) * step(-1.2, to.y);
      } else if (light.a >= 1.0) {
        // Lampa na ścianie i okno świecą tylko na zewnątrz, więc nic nie przechodzi przez mur.
        mask = smoothstep(-0.52, -0.42, -dot(to.xz, side.xy));
      }
      vec3 dir = to * inversesqrt(d2 + 0.0001);
      float facing = clamp((dot(n, dir) + wrap) / (1.0 + wrap), 0.0, 1.0);
      vec3 part3 = light.rgb * (edge * edge / (d2 + soft) * mask);
      sum += part3 * facing;
      shine += part3.r * pow(max(0.0, dot(n, normalize(dir + vec3(0.57735)))), gloss) * step(0.0, dot(n, dir));
    }
  }
  return sum;
}

/** Jasność lampy, której klosz jest w tym miejscu. */
float vLampGlow(vec3 p){
  float best = 1.4;
  float glow = vSunshine.a;
  for (int part = 0; part < V_LAMP_PARTS; part++) {
    vec4 ids = vLampIds(p.xz, part);
    for (int i = 0; i < 4; i++) {
      int id = int(ids[i]);
      if (id == 0) { return glow; }
      vec4 light = texelFetch(vLampData, ivec2(id, 1), 0);
      float far = distance(texelFetch(vLampData, ivec2(id, 0), 0).xyz, p);
      if (light.a < 2.0 && far < best) { best = far; glow = min(1.0, fract(light.a) / 0.99); }
    }
  }
  return glow;
}

/** Światło w oknie. Ten sam wzór ma \`windowGlow\` w lamps.ts. */
float vWindowGlow(vec3 seed){
  bool isInn = seed.z > 0.75;
  if (!isInn && (seed.z > 0.25 || seed.x > 0.74)) { return 0.0; }
  float end = isInn ? 30.0 : 4.0 + 3.5 * seed.y;
  float from = 0.22 + 0.5 * seed.x;
  return smoothstep(from, from + 0.14, vSunshine.a) * (1.0 - smoothstep(end, end + 0.04, vLevel.a));
}

/** Gęstość porannej mgły: leży nisko, pasmami, najgrubsza nad wodą. */
float vMistAt(vec3 p){
  if (vHorizon.a < 0.004) { return 0.0; }
  vec3 ground = texture(vGroundMap, (p.xz + 96.0) / 192.0).rgb;
  vec2 drift = vec2(0.13, 0.05) * vScene.x;
  float bands = vNoise(p.xz * 0.047 - drift * 0.5) * 0.62 + vNoise(p.xz * vec2(0.13, 0.17) - drift) * 0.38;
  float lift = max(0.0, p.y - ground.r);
  float deep = 0.05 + smoothstep(0.38, 0.8, bands) * 0.5 + ground.g * (0.06 + 0.7 * smoothstep(0.3, 0.75, bands));
  return min(0.5, vHorizon.a * deep * 0.8 * exp(-lift * 0.95)) * ground.b;
}

/** Przejście wariantów: nowy zajmuje coraz więcej sześcianów, a stary dokładnie te pozostałe. */
bool vIsFaded(vec3 p){
  return vSwap > 0.0 ? vBlock(p) >= vSwap : vSwap < 0.0 && vBlock(p) < -vSwap;
}

/** Miękki cień pod stopami. Z daleka jest szerszy, więc postać odcina się od łąki. */
float vContact(vec3 p){
  float reach = 0.36 + 0.5 * vDetail.x;
  vec2 a = (p.xz - vHero.xz) / reach;
  vec2 b = (p.xz - vFriend.xz) / (reach * 1.15);
  float one = exp(-dot(a, a)) * (1.0 - smoothstep(0.2, 0.7, abs(p.y - vScene.w)));
  float two = exp(-dot(b, b)) * (1.0 - smoothstep(0.2, 0.7, abs(p.y - vFriend.y)));
  return 1.0 - 0.5 * max(one, two);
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
#if defined(V_KIND_TERRAIN) || defined(V_KIND_FLORA) || defined(V_KIND_LEAF)
// Gęste siatki liczą szerokie plamy chmur w wierzchołkach.
float vShade = vClouds;
#else
float vShade = vCloud(vPositionW);
#endif
finalDiffuse *= vShade;
#ifdef SPECULARTERM
finalSpecularScaled *= vShade;
#endif
`;

/** Światło lamp po zmroku i blask okien w odsłoniętym domu. W dzień na dworze jest pomijane. */
export const LAMPLIGHT = `
#ifdef SPECULARTERM
// Połać dachu ustawiona jak lustro do słońca albo księżyca ma błyszczeć, a nie robić się biała.
{
  float vPeak = max(finalSpecularScaled.r, max(finalSpecularScaled.g, finalSpecularScaled.b));
  float vMost = 0.05 + 0.13 * getLuminance(vLevel.rgb) + 0.35 * vMetal;
  finalSpecularScaled *= vMost / (vMost + vPeak);
}
#endif
if (vSunshine.a > 0.002 || vHouseLevel[0].y + vHouseLevel[1].y > 0.0) {
  float vShine;
  #if defined(V_KIND_LEAF)
  vec3 vWarm = vLampLight(vPositionW, normalW, 0.7, 8.0, vShine);
  finalDiffuse += surfaceAlbedo * vWarm * (0.5 + 0.5 * vAo);
  #else
  vec3 vWarm = vLampLight(vPositionW, normalW, 0.22, mix(90.0, 5.0, vRough), vShine);
  finalDiffuse += surfaceAlbedo * vWarm * vAo;
  finalEmissive += vec3(1.0, 0.55, 0.22) * vShine * vAo * (0.03 + 0.5 * vMetal + 0.35 * max(0.0, 0.5 - vRough));
  #endif
}
`;

/** Mgiełka w głębi kadru, mgła przy ziemi i głębia dla okluzji otoczenia w kanale alfa. */
export const FINISH = `
float vDepth = dot(vPositionW - vFocus, vec3(-0.57735));
float vHaze = clamp((vDepth + 4.0) / 90.0, 0.0, 1.0) * smoothstep(14.0, 60.0, vScene.z);
#ifndef V_KIND_LEAF
finalColor.rgb *= vContact(vPositionW);
#endif
finalColor.rgb = mix(finalColor.rgb, vMist.rgb, vHaze * vSide.a);
finalColor.rgb = mix(finalColor.rgb, vMist.rgb, vMistAt(vPositionW));
#if defined(V_KIND_LEAF)
// Liście mają własne cienie w koronie, więc okluzja je pomija.
// Alfa w brzegach decyduje jeszcze o kryciu próbek, tak samo jak w przebiegu głębi.
finalColor.a = vCover > 0.99 ? ${NO_OCCLUSION.toFixed(1)} : vCover;
#elif defined(V_KIND_FLORA)
// Źdźbła podają głębię ziemi pod sobą, więc okluzja nie ziarni łąki.
finalColor.a = vDepth + (vPositionW.y - vBlade.z) * 1.73205;
#elif !defined(V_BLEND)
finalColor.a = vDepth;
#endif
`;

const TERRAIN_FRAGMENT = `
varying vec3 vMeadows;
varying float vClouds;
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
float vMetal = 0.0;
float vRough = 0.0;
float vAo = 1.0;
{
  float w[8];
  w[0] = vSplatA.x; w[1] = vSplatA.y; w[2] = vSplatA.z; w[3] = vSplatA.w;
  w[4] = vSplatB.x; w[5] = vSplatB.y; w[6] = vSplatB.z; w[7] = vSplatB.w;
  // Z daleka wystarczy łagodniejsza mipmapa: łąka jest spokojną powierzchnią, a nie szumem.
  float soft = 1.0 + mix(0.3, 1.5, clamp(vSplatA.x + vSplatA.y, 0.0, 1.0)) * vDetail.x;
  vec2 dx = dFdx(vAt) * soft, dy = dFdy(vAt) * soft;
  // Drugi odczyt jest obrócony i przesunięty, a szum wybiera między nimi.
  vec2 at2 = mat2(0.7986, 0.6018, -0.6018, 0.7986) * vAt * 0.87 + 0.37;
  vec2 dx2 = dFdx(at2), dy2 = dFdy(at2);
  float turn = smoothstep(0.38, 0.62, vNoise(vPositionW.xz * 0.23 + 4.0));
  vec3 colour = vec3(0.0);
  vec3 relief = vec3(0.0);
  float total = 0.0;
  // Materiał z udziałem poniżej piątej części najsilniejszego i tak ginie w wadze do czwartej potęgi.
  float most = 0.0;
  for (int i = 0; i < 8; i++) { most = max(most, w[i]); }
  for (int i = 0; i < 8; i++) {
    if (w[i] < most * 0.2) { continue; }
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
  colour = mix(colour, vNatural(colour, 0.86) * vMeadows, green);
  colour *= 0.9 + 0.2 * mix(0.5, vPatch, 1.0 - green);
  // Przy wodzie ziemia jest mokra: ciemniejsza i gładsza.
  float wet = 1.0 - smoothstep(0.03, 0.34, vPositionW.y - V_WATER + (vPatch - 0.5) * 0.12);
  colour *= mix(1.0, 0.52, wet);
  surfaceAlbedo = colour;
  vRough = mix(clamp(relief.z, 0.3, 1.0), 0.42, wet * 0.8);
  vec2 slope = relief.xy * 2.0 - 1.0;
  normalW = vBend(normalW, vPositionW, vAt, slope * mix(0.8, 0.35, vDetail.x));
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
  // Z daleka drobne nadruki i rysy zlewają się w jednolitą powierzchnię.
  float soft = 1.5 * vDetail.x;
  float bump = 1.0 - 0.55 * vDetail.x;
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
    // Po zmroku ktoś jest w domu: ciepłe wnętrze, jaśniejsze u góry, z cieniem firanek po bokach.
    float lit = vWindowGlow(vTints.rgb);
    float drape = vNoise(vec2((vPositionW.x + vPositionW.z) * 5.0 + vTints.r * 40.0, vPositionW.y * 0.8));
    float room = 0.62 + 0.5 * vNoise(vPositionW.xz * 2.3 + vPositionW.y * 1.7 + vTints.g * 20.0);
    vGlow = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.52, 0.2), vTints.g) * lit * room * (0.75 + 0.5 * drape) * 1.15;
    normalW = normalize(normalW + 0.03 * vec3(vNoise(vPositionW.xy * 2.1) - 0.5, vNoise(vPositionW.zy * 1.7) - 0.5, 0.0));
  } else {
    // Od środka widać rozmyte podwórko w świetle tej samej pory dnia.
    float leaves = vNoise(vec2(vPositionW.x + vPositionW.z, vPositionW.y) * 3.1);
    vec3 yard = vec3(0.34, 0.46, 0.2) * vLevel.rgb;
    vec3 beyond = vHorizon.rgb + vSide.rgb * 0.25;
    vGlow = mix(yard * (0.6 + 0.8 * leaves), beyond, smoothstep(1.5, 2.3, vPositionW.y - vHouseLevel[0].x + leaves * 0.7)) * 0.9;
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
      vec3 mask = texture(vSolidColour, vec3(vUvs, layer - 1.0), soft).rgb;
      vec3 relief = texture(vSolidRelief, vec3(vUvs, layer - 1.0), soft).xyz;
      normalW = vBend(normalW, vPositionW, vUvs, (relief.xy * 2.0 - 1.0) * bump);
      vRough = clamp(relief.z, 0.2, 1.0);
      if (layer < 17.5) {
        vec3 trace = paint * 3.0 + vec3(0.02, 0.05, 0.045);
        surfaceAlbedo = mix(paint, trace, mask.r);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62, 0.6, 0.52), mask.b);
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.86, 0.52, 0.15), mask.g);
        vMetal = 0.7 * mask.g;
      } else if (layer < 18.5) {
        // Napisy na układach są stonowane, a z daleka giną w barwie obudowy.
        mask = mix(mask, textureLod(vSolidColour, vec3(vUvs, layer - 1.0), 6.0).rgb, 0.3 + 0.55 * vDetail.x);
        surfaceAlbedo = mask * paint;
        #ifndef V_HOUSE
        surfaceAlbedo = mix(surfaceAlbedo, vec3(0.2, 0.19, 0.18), 0.4 * vDetail.x);
        #endif
        vMetal = 0.6 * (1.0 - smoothstep(0.36, 0.44, vRough));
      } else {
        // vCodes.z: 0 to jasny znak na barwnym tle, 1 barwny znak na ciemnej fudze.
        vec3 ground = mix(paint, paint * 0.12, vCodes.z);
        surfaceAlbedo = mix(ground, mix(vec3(0.84, 0.8, 0.7), paint, vCodes.z), mask.r);
        vRough = mix(vRough, 0.85, vCodes.z);
      }
      surfaceAlbedo *= 0.9 + 0.2 * grain;
      #ifndef V_HOUSE
      // Kurz i ziemia na kamieniach ścieżek.
      float dust = smoothstep(0.42, 0.8, vNoise(vPositionW.xz * 1.9) * 0.6 + vNoise(vPositionW.xz * 9.0) * 0.4) * step(0.9, normalW.y);
      surfaceAlbedo = mix(surfaceAlbedo, vec3(0.27, 0.19, 0.11), dust * 0.3);
      #endif
    } else {
      surfaceAlbedo = paint * (0.86 + 0.28 * grain);
      bool isChrome = layer > 20.5;
      vRough = isChrome ? 0.3 + 0.12 * grain : 0.42 + 0.16 * grain;
      vMetal = isChrome ? 0.8 : 0.0;
    }
  } else if (layer > 15.5) {
    surfaceAlbedo = vTints.rgb * 0.5;
    vGlow = vTints.rgb * vTints.rgb * 2.6;
    // Bursztynowe klosze palą się po zmroku, a turkusowe diody świecą zawsze, w nocy łagodniej.
    vGlow *= vTints.r > vTints.b ? mix(0.16, 1.0, vLampGlow(vPositionW)) : mix(1.0, 0.5, vSun.a);
    vRough = 0.4;
  } else {
    vec2 uv = vUvs;
    vec3 colour = texture(vSolidColour, vec3(uv, layer), soft).rgb;
    vec3 relief = texture(vSolidRelief, vec3(uv, layer), soft).xyz;
    vec3 tint = vTints.rgb * 2.0;
    colour *= tint * tint;
    // Tekstura starego drewna jest ciemna, a słońce wybieliło deski we wsi.
    if (layer == 3.0) { colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))), colour, 0.8) * 1.8; }
    float amount = vCodes.z;
    if (amount > 0.004) {
      vec3 colour2 = texture(vSolidColour, vec3(uv, upper), soft).rgb;
      vec3 relief2 = texture(vSolidRelief, vec3(uv, upper), soft).xyz;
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
    vec2 slope = (relief.xy * 2.0 - 1.0) * bump;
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

/** Krycie próbek: brzeg liścia jest miękki, bez ziarna, a z daleka korony nie rzedną. */
const LEAF_COVER = `
float vCoverOf(sampler2D map, vec2 uv, float a){
  // Na małych mipmapach krycie zanika, więc z daleka próg łagodnieje.
  vec2 texel = max(abs(dFdx(uv)), abs(dFdy(uv))) * vec2(textureSize(map, 0));
  a *= 1.0 + 0.28 * clamp(log2(max(texel.x, texel.y) + 0.001), 0.0, 5.0);
  return clamp((a - 0.42) / max(fwidth(a), 0.08) + 0.5, 0.0, 1.0);
}
`;

const LEAF_FRAGMENT = `
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCrown;
varying float vClouds;
uniform sampler2D vLeafColour;
uniform sampler2D vLeafRelief;
${LEAF_COVER}
`;

const LEAF_DISCARD = `
vec4 vLeaf = texture2D(vLeafColour, vUvs);
float vCover = vCoverOf(vLeafColour, vUvs, vLeaf.a);
if (vCover < (vDetail.w > 1.5 ? 0.04 : 0.5)) { discard; }
`;

const LEAF_SURFACE = `
float vMetal = 0.0;
float vRough = 0.62;
// Wnętrze korony i spody kłębów są wyraźnie ciemniejsze, więc drzewo ma bryłę.
float vAo = pow(vTints.a, 1.4);
{
  vec4 relief = texture2D(vLeafRelief, vUvs);
  vec3 side = gl_FrontFacing ? normalW : -normalW;
  vec2 slope = relief.xy * 2.0 - 1.0;
  side = vBend(side, vPositionW, vUvs, slope * mix(0.8, 0.3, vDetail.x));
  // Normalna korony daje miękkie, bryłowe światło, a normalna liścia drobne błyski.
  normalW = normalize(vCrown * 1.25 + side * mix(0.6, 0.3, vDetail.x));
  vec3 tint = vTints.rgb * 2.0;
  surfaceAlbedo = vNatural(toLinearSpace(vLeaf.rgb), 0.78) * tint * tint * vec3(1.34, 1.2, 0.98);
  vRough = 0.66 + 0.3 * relief.z;
}
`;

/** Słońce albo księżyc prześwieca przez liście od tyłu. */
const LEAF_LIGHT = `
float vThrough = max(0.0, dot(vCrown, vSun.xyz) * 0.6 + 0.4);
finalDiffuse += surfaceAlbedo * vec3(0.96, 1.1, 0.62) * min(vSunshine.rgb, vec3(1.15)) * vThrough * vLeaves.z * vAo * clamp(aggShadow * 1.4 - 0.25, 0.0, 1.0);
`;

const FLORA_FRAGMENT = `
varying float vClouds;
varying vec4 vTints;
varying vec3 vBlade;
`;

const FLORA_SURFACE = `
float vMetal = 0.0;
float vRough = 0.7;
float vAo = vTints.a < 0.02 ? 1.0 : mix(vTints.a, 0.92, vDetail.x * 0.8);
{
  float rib = mix(0.9 + 0.16 * abs(vBlade.x), 0.98, vDetail.x);
  surfaceAlbedo = vTints.rgb * vTints.rgb * rib;
  normalW = normalize(gl_FrontFacing ? normalW : -normalW);
  normalW = normalize(vec3(0.0, 1.1, 0.0) + normalW * mix(0.5, 0.12, vDetail.x));
}
`;

const FLORA_LIGHT = `
// Okluzja równa zero oznacza diodę: środek kwiatu, pestkę albo koniec światłowodu.
if (vTints.a < 0.02) { finalEmissive += surfaceAlbedo * mix(1.7, 0.75, vSun.a); }
// Rosa: pojedyncze krople iskrzą się w niskim porannym słońcu.
if (vSkyTop.a > 0.01) {
  vec3 vDrop = floor(vPositionW * 26.0);
  float vSpark = vHash(vDrop.xz + vDrop.y * 7.1);
  float vBlink = 0.5 + 0.5 * sin(vScene.x * (1.0 + 2.0 * vSpark) + vSpark * 700.0);
  finalEmissive += vSunshine.rgb * step(0.988, vSpark) * vBlink * vBlink * vSkyTop.a * clamp(aggShadow * 1.5 - 0.3, 0.0, 1.0) * smoothstep(0.25, 0.7, vBlade.y) * (1.0 - vDetail.x) * 5.0;
}
finalDiffuse += surfaceAlbedo * vec3(0.95, 0.98, 0.6) * vSunshine.rgb * mix(vBlade.y, 0.4, vDetail.x * 0.8) * 0.34 * clamp(aggShadow * 1.4 - 0.25, 0.0, 1.0);
`;

const HOUSE_DISCARD = `
{
  float shown = vHouseVisible(vPositionW);
  if (shown < 0.999 && shown <= vBlock(vPositionW)) { discard; }
  if (vIsFaded(vPositionW)) { discard; }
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
  // O zniknięciu kępy decyduje shader wierzchołków, a bez `discard` karta wcześniej odrzuca zasłonięte piksele.
  flora: { definitions: FLORA_FRAGMENT, begin: '', surface: FLORA_SURFACE, light: FLORA_LIGHT },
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

/** Gnie całe drzewo. Liście liczą to samo w `vPlaceLeaf`. */
const TREE_WORLD = `
{
  vec3 root = vec3(finalWorld[3]);
  float tall = max(0.0, worldPos.y - root.y);
  float phase = fract(root.x * 0.37 + root.z * 0.71);
  vec2 push = vWind(root.xz, phase);
  worldPos.xz += push * tall * tall * 0.0028;
  vPositionW = worldPos.xyz;
}
`;

/** Atrybuty i funkcje wierzchołków liści, wspólne dla barwy i samej głębi. */
export const LEAF_VERTEX = `
attribute vec2 vUv;
attribute vec4 vSway;     // faza, ruchliwość, kolejność znikania i proporcje kępy
attribute vec3 vRound;
attribute vec4 vCluster;  // środek kępy i jej rozmiar, ujemny dla karty o stałym ułożeniu
attribute vec3 vAxis;     // od nasady do czubka gałązki

/** Miejsce kępy względem kogoś, kogo nie wolno zasłonić: 1 zostaje, 0 znika. */
float vClearView(vec3 at, vec3 who, float reach, float size, float own){
  vec3 d = at - who;
  float front = dot(d, vec3(0.57735));
  vec2 side = vec2((d.x - d.z) * 0.70711, d.y * 0.8165 - (d.x + d.z) * 0.40825);
  float r = (length(side) - size * 0.36) / reach;
  return max(smoothstep(0.36 + 0.3 * own, 0.6 + 0.4 * own, r), 1.0 - smoothstep(-0.2, 0.3, front));
}

/** Kępy znikają też znad podłogi odsłoniętego domu. */
float vOffFloor(vec3 at, float size){
  float shown = 1.0;
  for (int i = 0; i < V_HOUSES; i++) {
    float height = at.y - vHouseLevel[i].x;
    vec2 behind = at.xz - height;
    vec4 area = vHouseArea[i];
    vec2 inside = min(behind - area.xy, area.zw - behind) + size * 0.5 + 0.2;
    if (height > 0.9 - size * 0.5 && min(inside.x, inside.y) > 0.0) { shown = min(shown, 1.0 - vHouseLevel[i].y); }
  }
  return shown;
}

/** Wielkość kępy: znika przed bohaterami, z daleka i po niewidocznej stronie korony. */
float vLeafShown(vec3 at, vec3 crown, float size){
  float own = fract(vSway.x * 7.13 + vSway.z * 3.7);
  float shown = min(vClearView(at, vHero.xyz, vHero.w, size, own), vClearView(at, vFriend + vec3(0.0, 0.45, 0.0), vHero.w * 0.62, size, own));
  shown = min(shown, vClearView(at, vGuest + vec3(0.0, 0.75, 0.0), vHero.w * 0.85, size, own));
  shown = min(shown, vOffFloor(at, size));
  shown *= 1.0 - smoothstep(vLeaves.x - 0.09, vLeaves.x + 0.002, vSway.z);
  return shown * (vCluster.w > 0.0 ? smoothstep(-0.62, -0.34, dot(crown, vec3(0.57735))) : 1.0);
}

/**
 * Ustawia kępę przodem do nieruchomej kamery. Nie widać więc kart z boku ani ich przecięć,
 * a korona wygląda jak gałązki z liśćmi. W \`light\` jest miejsce, w którym kępa bierze cień.
 */
vec3 vPlaceLeaf(vec3 baked, mat4 world, out vec3 crown, out vec3 light){
  mat3 turn = mat3(world);
  float big = length(turn[0]);
  crown = normalize(turn * vRound);
  vec3 at = (world * vec4(vCluster.xyz, 1.0)).xyz;
  float size = abs(vCluster.w) * big;
  float shown = vLeafShown(at, crown, size);
  vec3 p;
  if (vCluster.w > 0.0) {
    vec3 axis = turn * vAxis;
    vec2 lean = vec2((axis.x - axis.z) * 0.70711, axis.y * 0.8165 - (axis.x + axis.z) * 0.40825) / big;
    float along = length(lean);
    lean /= max(along, 0.001);
    vec2 q = fract(vUv * 4.0) - 0.5;
    // Gałązka zwrócona ku kamerze jest krótsza, ale nigdy nie robi się kreską.
    vec2 across = vec2(q.x * vSway.w, -q.y * mix(0.72, 1.0, along)) * size * vLeaves.y * shown;
    vec2 on = vec2(lean.y, -lean.x) * across.x + lean * across.y;
    float dome = 0.12 - 0.44 * dot(q, q);
    p = at + vec3(0.70711, 0.0, -0.70711) * on.x + vec3(-0.40825, 0.8165, -0.40825) * on.y + vec3(0.57735) * dome * size * shown;
  } else {
    p = mix(at, (world * vec4(baked, 1.0)).xyz, shown);
  }
  light = at + crown * size * 0.55;
  // Wiatr gnie całe drzewo i osobno porusza gałązkami.
  vec3 root = vec3(world[3]);
  float tall = max(0.0, p.y - root.y);
  p.xz += vWind(root.xz, fract(root.x * 0.37 + root.z * 0.71)) * tall * tall * 0.0028;
  vec2 small = vWind(at.xz * 1.7 + at.y, fract(vSway.x * 7.3));
  float beat = sin(vScene.x * (3.1 + vSway.x * 2.3) + vSway.x * 60.0 + at.y * 1.3);
  return p + vec3(small.x, beat * 0.35 * vScene.y, small.y) * vSway.y * 0.16;
}
`;

export const LEAF_DEPTH_FRAGMENT = `
precision highp float;
varying vec2 vUvs;
uniform sampler2D vLeafColour;
uniform float vSamples;
${LEAF_COVER}
#include<clipPlaneFragmentDeclaration>
void main(void){
  // Płaszczyzny cięcia włącza tylko zapis mapy.
  #include<clipPlaneFragment>
  float cover = vCoverOf(vLeafColour, vUvs, texture2D(vLeafColour, vUvs).a);
  if (cover < (vSamples > 1.5 ? 0.04 : 0.5)) { discard; }
  gl_FragColor = vec4(0.0, 0.0, 0.0, cover);
}
`;

export const LEAF_DEPTH_VERTEX = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
#include<clipPlaneVertexDeclaration>
uniform mat4 viewProjection;
varying vec2 vUvs;
${COMMON}
${LEAF_VERTEX}
void main(void){
  vec3 positionUpdated = position;
  #include<instancesVertex>
  vUvs = vUv;
  vec3 crown;
  vec3 light;
  vec4 worldPos = vec4(vPlaceLeaf(positionUpdated, finalWorld, crown, light), 1.0);
  gl_Position = viewProjection * worldPos;
  #include<clipPlaneVertex>
}
`;

export const VERTICES: Readonly<Record<VillageKind, VertexParts>> = {
  terrain: {
    attributes: ['vSplat0', 'vSplat1'],
    definitions: `
attribute vec4 vSplat0;
attribute vec4 vSplat1;
varying vec4 vSplatA;
varying vec4 vSplatB;
varying vec3 vMeadows;
varying float vClouds;
`,
    position: 'vSplatA = vSplat0; vSplatB = vSplat1;',
    // Siatka ma pół metra, a najmniejsza plama ponad trzy, więc odcienie nie muszą się liczyć w pikselach.
    world: 'vMeadows = vMeadow(worldPos.xz); vClouds = vCloud(worldPos.xyz);',
  },
  solid: {
    attributes: ['vUv', 'vTint', 'vCode'],
    definitions: SOLID_VERTEX,
    position: SOLID_POSITION,
    world: `
#ifdef V_TREE
${TREE_WORLD}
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
    attributes: ['vUv', 'vTint', 'vSway', 'vRound', 'vCluster', 'vAxis'],
    definitions: `
${LEAF_VERTEX}
attribute vec4 vTint;
varying vec2 vUvs;
varying vec4 vTints;
varying vec3 vCrown;
varying float vClouds;
vec3 vLightAt;
`,
    position: 'vUvs = vUv; vTints = vTint;',
    world: `
worldPos = vec4(vPlaceLeaf(positionUpdated, finalWorld, vCrown, vLightAt), 1.0);
vPositionW = worldPos.xyz;
vClouds = vCloud(vPositionW);
// Milimetry bliżej niż w przebiegu głębi, bo oba shadery różnie zaokrąglają. Kierunek jest
// kierunkiem patrzenia, więc obraz się nie przesuwa.
worldPos.xyz += 0.008;
{
  // Odcień każdego drzewa trochę się różni.
  float own = vHash(floor(finalWorld[3].xz * 3.0));
  vTints.rgb *= mix(vec3(0.93, 0.97, 0.9), vec3(1.06, 1.02, 0.98), own);
}
`,
  },
  flora: {
    attributes: ['vTint', 'vSway', 'vPlace', 'vLook'],
    definitions: `
attribute vec4 vTint;     // barwa i okluzja
attribute vec2 vSway;     // giętkość i strona źdźbła
attribute vec4 vPlace;    // położenie i skala
attribute vec4 vLook;     // obrót, odcień, wysokość, faza
uniform vec4 vHull;        // łódka: środek oraz cosinus i sinus obrotu
varying vec4 vTints;
varying vec3 vBlade;
varying float vClouds;
`,
    position: `
{
  float angle = vLook.x * 6.28319;
  float c = cos(angle), s = sin(angle);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  // vLook.w to kolejność kępy: z daleka te z końca listy płynnie maleją, a reszta się rozrasta.
  float kept = 1.0 - smoothstep(vDetail.y - 0.12, vDetail.y, vLook.w);
  vec3 grown = positionUpdated * vPlace.w * mix(1.0, vDetail.z, step(0.005, vLook.w)) * (vDetail.y > 0.999 ? 1.0 : kept);
  grown.y *= 0.72 + 0.56 * vLook.z;
  // Łan zboża ma z bliska jasne kłosy na ciemnej ziemi. Z daleka źdźbło węższe od piksela
  // migotałoby w ruchu, więc tam się rozszerza, a jego barwa się uspokaja.
  float isStraw = step(vTint.g, vTint.r) * step(vTint.r, vTint.g * 1.45) * step(vTint.b, vTint.g * 0.8) * step(0.3, vSway.x);
  vec2 across = normalize(normalUpdated.xz + 0.0001);
  grown.xz += vec2(across.y, -across.x) * (vSway.y * 2.0 - 1.0) * 0.011 * vDetail.x * isStraw;
  positionUpdated = turn * grown;
  normalUpdated = turn * normalUpdated;
  vec2 push = vWind(vPlace.xz, vLook.w) * 0.9;
  float bend = vSway.x * vPlace.w;
  vec2 lean = push * bend * 0.34;
  positionUpdated.xz += lean;
  positionUpdated.y -= dot(lean, lean) * 0.55 / max(0.2, bend);
  // Pix lekko rozchyla rośliny wokół nóg. Cała kępa przechyla się od korzeni w jedną stronę i nie
  // zmienia długości, a kierunek i siła są u każdej trochę inne, więc wokół Pixa nie powstaje gwiazda.
  vec2 away = vPlace.xz - vHero.xz;
  float near = 1.0 - smoothstep(0.2, 0.95, length(away));
  near *= 1.0 - smoothstep(0.6, 1.4, abs(vPlace.y - vScene.w));
  float side = atan(away.y, away.x + 0.0001) + (vLook.x - 0.5) * 1.8;
  float tilt = near * (0.3 + 0.35 * vLook.y) * clamp(0.4 + vSway.x, 0.0, 1.0);
  float stem = max(0.0, positionUpdated.y);
  positionUpdated.xz += vec2(cos(side), sin(side)) * stem * sin(tilt);
  positionUpdated.y -= stem * (1.0 - cos(tilt));
  // Rośliny, które zasłaniałyby podłogę otwartego domu, znikają całymi kępami.
  float shown = vHouseVisible(vPlace.xyz + vec3(0.0, 1.0, 0.0));
  positionUpdated *= shown > 0.999 || shown > vBlock(vPlace.xyz) ? 1.0 : 0.0;
  positionUpdated += vPlace.xyz;
  // Kadłub łódki rozgarnia grzążele i trzciny, zamiast przez nie przechodzić.
  vec2 fromHull = vPlace.xz - vHull.xy;
  vec2 deck = vec2(fromHull.x * vHull.z - fromHull.y * vHull.w, fromHull.x * vHull.w + fromHull.y * vHull.z);
  float inHull = length(deck / vec2(1.55, 3.3));
  if (inHull < 1.25 && vPlace.y < V_WATER + 0.3) {
    vec2 aside = deck / max(inHull, 0.02) * (1.0 + 0.2 * inHull) - deck;
    positionUpdated.xz += vec2(aside.x * vHull.z + aside.y * vHull.w, aside.y * vHull.z - aside.x * vHull.w);
  }
  vClouds = vCloud(vPlace.xyz);
  // Ten sam odcień co na podłożu, więc źdźbła wyrastają z łąki, a nie leżą na niej.
  vec3 meadow = vMeadow(vPlace.xz);
  float isGreen = step(vTint.r, vTint.g * 1.02) * step(vTint.b, vTint.g * 0.9);
  vec3 own = vTint.rgb * vTint.rgb;
  own = mix(vNatural(own, 0.9), vNatural(own, 0.82) * meadow, isGreen) * (0.84 + 0.32 * vLook.y);
  // Z daleka źdźbło przejmuje barwę łąki, a kwiaty tylko trochę łagodnieją.
  own = mix(own, V_GROUND * meadow, vDetail.x * mix(0.34, 0.8, isGreen) * step(0.02, vTint.a));
  own = mix(own, vec3(0.225, 0.155, 0.072), vDetail.x * 0.7 * isStraw);
  vTints = vec4(sqrt(own), vTint.a);
  vBlade = vec3(vSway.y, clamp(vSway.x * 1.4, 0.0, 1.0), vPlace.y);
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
