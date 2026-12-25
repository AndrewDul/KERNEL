import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import type { Effect } from '@babylonjs/core/Materials/effect.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { CAVE_AREAS, FOG_COLOR, type Atmosphere } from './atmosphere.js';
import { HOME_AREA, HOME_LIGHTS } from './home/homeLights.js';
import { CUTS } from './office/wing.js';

export type SurfaceKind = 'map' | 'wet-floor' | 'character' | 'scrap';

/** Siła poświaty neonów przy ziemi. */
const SPILL: Readonly<Record<SurfaceKind, string>> = {
  map: '2.2',
  'wet-floor': '2.2',
  character: '0.9',
  scrap: '1.6',
};

/**
 * Podłoga w pomieszczeniach jaskiń, w tym w domu Patcha. Na zewnątrz wszystko zostaje mokre.
 * `reflection` to część siły odbić z zewnątrz (0,3 znaczy o 70% słabiej), `roughness` dodaje
 * matowości, a `diffuse` decyduje, ile własnej tekstury podłogi widać.
 */
export const INDOOR_FLOOR = { reflection: 0.3, roughness: 0.3, diffuse: 0.62, top: 1 } as const;

const DEFINITIONS = `
uniform vec4 kScene;      // czas, deszcz, szerokość kadru w metrach, promień odsłonięcia Pixa
uniform vec3 kFocus;
uniform vec3 kLook;       // kierunek patrzenia kamery
uniform vec3 kHero;
uniform vec4 kCaveAreas[KERNEL_CAVES];
uniform vec4 kCaveOpen[2];
uniform vec4 kHomeLights[KERNEL_HOME_LIGHTS];
uniform vec4 kHomeColours[KERNEL_HOME_LIGHTS];
uniform sampler2D kSpillMap;
uniform sampler2D kSurfaceMap;
#ifdef KERNEL_WET
uniform sampler2D kMirrorLow;
uniform sampler2D kMirrorHigh;
uniform mat4 kMirrorLowMatrix;
uniform mat4 kMirrorHighMatrix;
#endif

float kHash(vec2 p){ return fract(sin(dot(p, vec2(37.7, 16.3))) * 14337.93); }

float kNoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1.0, 0.0)), f.x),
             mix(kHash(i + vec2(0.0, 1.0)), kHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec3 kSpillAt(vec2 xz){ return pow(texture2D(kSpillMap, xz / 128.0 + 0.5).rgb, vec3(0.72)) * 1.35; }

float kWalkable(vec2 xz){ return texture2D(kSurfaceMap, (xz + 64.0) / 128.0).g; }

bool kInside(vec2 p, vec4 area, float margin){
  return all(greaterThan(p, area.xy - margin)) && all(lessThan(p, area.zw + margin));
}

/** Rozproszone światło lamp domu Patcha. Poza jego pokojami zawsze zero. */
vec3 kHomeLight(vec3 p, vec3 normal){
  vec3 sum = vec3(0.0);
#ifdef KERNEL_DAY
  // We wsi te same miejsca w tablicy zajmują lampy najbliższe Pixa.
  if (kHomeLights[0].w > 0.0) {
#else
  if (p.y < 4.0 && kInside(p.xz, KERNEL_HOME_AREA, 0.0)) {
#endif
    for (int i = 0; i < KERNEL_HOME_LIGHTS; i++) {
      vec3 to = kHomeLights[i].xyz - p;
      float d2 = dot(to, to);
      float range = kHomeLights[i].w;
#ifdef KERNEL_DAY
      if (range <= 0.0) { break; }
#endif
      float edge = clamp(1.0 - d2 / (range * range), 0.0, 1.0);
      // Światło trochę zawija się za krawędź, bo w małym pokoju odbija się od ścian.
      float facing = clamp((dot(normal, to) * inversesqrt(d2 + 0.0001) + 0.25) / 1.25, 0.0, 1.0);
      sum += kHomeColours[i].rgb * (facing * edge * edge / (d2 + 0.35));
    }
  }
  return sum;
}

/** Jaka część powierzchni zostaje widoczna: 1 cała, 0 nic. */
float kVisible(vec3 p){
  float visible = visibility;
#ifdef KERNEL_MAP
#ifndef KERNEL_DAY
  // Hałda i ściana mapy ustępują miejsca korytarzowi i gabinetowi, także gdy są zamknięte.
  if (KERNEL_CUT) { return 0.0; }
#endif
  // Miejsce podłogi zasłonięte przez ten punkt, bo kamera patrzy wzdłuż (-1, -1, -1).
  vec2 behind = p.xz - p.y;
  // W zbliżeniach przy konsoli kamera patrzy z innej strony niż w zwykłym widoku.
  vec2 seen = p.xz - p.y * kLook.xz / min(kLook.y, -0.2);
  if (p.y > 1.0) {
    // Zostają ściany w głębi pokoju, a przy krawędziach bliższych kamerze znika wszystko.
    for (int i = 0; i < KERNEL_CAVES; i++) {
      float open = i < 4 ? kCaveOpen[0][i] : kCaveOpen[1][i - 4];
      vec4 area = kCaveAreas[i];
      // Korytarz i gabinet mają własne ściany w głębi, więc znika wszystko, co stoi przed nimi.
      bool covers = i < 6
        ? kInside(behind, area, 0.2) && !(p.y < 3.8 && kInside(p.xz + 0.25, area, 0.2))
        : all(greaterThan(seen, area.xy - 3.3)) && all(lessThan(seen, area.zw + 0.2))
          && all(greaterThan(p.xz, area.xy - 0.1));
      if (open > 0.0 && covers) {
        visible = min(visible, 1.0 - open);
      }
    }
    // Wysokie ściany kosza po stronie kamery rozstępują się wokół Pixa.
    if (max(p.x, p.z) > 61.8) {
      vec2 offset = behind - (kHero.xz - kHero.y);
      vec2 onScreen = vec2(offset.x - offset.y, (offset.x + offset.y) * 0.57735) * 0.70711;
      float wall = smoothstep(kScene.w, kScene.w * 1.6, length(onScreen));
      // Ściana znika tylko tam, gdzie widać za nią podłogę: posadzkę albo platformę 2,4 m.
      // Pod hałdami podłogi nie ma, więc bez tego warunku widać by było pustkę.
      float floorBehind = max(kWalkable(behind), kWalkable(behind + 2.4));
      visible = min(visible, max(wall, 1.0 - floorBehind));
    }
  }
#endif
  return visible;
}

#ifdef KERNEL_WET
/**
 * Czy punkt podłogi leży w pomieszczeniu jaskini: 1 w środku, 0 na zewnątrz, z łagodnym
 * przejściem w wejściu. Zależy tylko od miejsca, a nie od tego, gdzie stoi Pix.
 */
float kIndoor(vec2 p){
  float inside = 0.0;
  for (int i = 0; i < KERNEL_CAVES; i++) {
    vec4 area = kCaveAreas[i];
    vec2 depth = min(p - area.xy, area.zw - p);
    inside = max(inside, smoothstep(-0.3, 0.6, min(depth.x, depth.y)));
  }
  return inside;
}

vec2 kRipple(vec2 p){
  vec2 cell = floor(p);
  float seed = kHash(cell);
  float age = fract(0.86 * kScene.x + seed * 146.0);
  vec2 delta = fract(p) - 0.5 + 0.28 * (vec2(seed, kHash(cell.yx + 19.0)) - 0.5);
  float d = length(delta);
  float edge = d - age * 0.33;
  return delta / (d + 0.001) * sin(edge * 113.0) * exp(-33.0 * abs(edge)) * (1.0 - age);
}
#endif
`;

const DISCARD = `
float kShown = kVisible(vPositionW);
if (kShown < 0.999) {
  float kDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (kShown <= kDither) { discard; }
}
`;

/** Krople na mokrej podłodze marszczą normalną, więc zniekształcają odbicia neonów. */
const RIPPLES = `
#ifdef KERNEL_WET
// Pod dachem jest sucho: mapa wysokości widzi tam coś powyżej podłogi.
float kInRoom = vPositionW.y < KERNEL_ROOM_TOP ? kIndoor(vPositionW.xz) : 0.0;
float kExposed = step(texture2D(kSurfaceMap, (vPositionW.xz + 64.0) / 128.0).r, vPositionW.y + 0.7)
  * (1.0 - kInRoom);
// Z daleka kręgi byłyby mniejsze od piksela i tylko by migotały.
float kDrizzle = kScene.y * kExposed * clamp(1.5 - kScene.z / 30.0, 0.0, 1.0);
vec2 kRing = vec2(0.0);
if (kDrizzle > 0.0) {
  kRing = (kRipple(vPositionW.xz * 1.52) + kRipple(vPositionW.zx * 2.32 + 18.16) * 0.68) * kDrizzle;
}
vec2 kSlope = normalW.xz * 0.075 + kRing * 0.012;
normalW = normalize(normalW + vec3(kRing.x, 0.0, kRing.y) * 0.1);
#endif
`;

const LIGHT = `
vec3 kSpill = kSpillAt(vPositionW.xz);
#ifdef KERNEL_WET
  vec4 kAt = vPositionW.y > 1.2
    ? kMirrorHighMatrix * vec4(vPositionW.x, 2.418, vPositionW.z, 1.0)
    : kMirrorLowMatrix * vec4(vPositionW.x, 0.018, vPositionW.z, 1.0);
  vec2 kUv = kAt.xy / kAt.w * 0.5 + 0.5 + kSlope * vec2(1.0, 1.96) * clamp(15.0 / kScene.z, 0.24, 1.6);
  // W pomieszczeniach podłoga jest bardziej matowa: odbicia są rozmyte i słabsze.
  float kRough = min(1.0, roughness + KERNEL_ROOM_ROUGHNESS * kInRoom);
  vec2 kBlur = vec2(0.0009, 0.003 + kRough * 0.009);
  float kLod = kRough * 2.2;
  vec3 kMirror;
  if (vPositionW.y > 1.2) {
    kMirror = textureLod(kMirrorHigh, kUv, kLod).rgb * 0.36
      + (textureLod(kMirrorHigh, kUv + kBlur, kLod).rgb + textureLod(kMirrorHigh, kUv - kBlur, kLod).rgb) * 0.22
      + (textureLod(kMirrorHigh, kUv + 2.0 * kBlur, kLod).rgb + textureLod(kMirrorHigh, kUv - 2.0 * kBlur, kLod).rgb) * 0.1;
  } else {
    kMirror = textureLod(kMirrorLow, kUv, kLod).rgb * 0.36
      + (textureLod(kMirrorLow, kUv + kBlur, kLod).rgb + textureLod(kMirrorLow, kUv - kBlur, kLod).rgb) * 0.22
      + (textureLod(kMirrorLow, kUv + 2.0 * kBlur, kLod).rgb + textureLod(kMirrorLow, kUv - 2.0 * kBlur, kLod).rgb) * 0.1;
  }
  float kOcclusion = aoOut.ambientOcclusionColor.r;
  float kWet = clamp(1.17 - roughness * 1.75, 0.06, 0.97) * kOcclusion * mix(0.6, 1.0, kExposed)
    * mix(1.0, KERNEL_ROOM_REFLECTION, kInRoom);
  // Cień ma tylko jedno światło, a aggShadow jest średnią ze wszystkich.
  float kLit = clamp(aggShadow * numLights - numLights + 1.0, 0.0, 1.0);
  vec3 kPlate = pow(max(albedoOpacityOut.surfaceAlbedo, vec3(0.0)), vec3(0.4545));
  float kMist = 0.2 + 1.0 * kNoise(vPositionW.xz * 0.11) + 0.5 * kNoise(vPositionW.zx * 0.31 + 7.0);
  finalIrradiance = kPlate * vec3(0.088, 0.118, 0.172) * kMist * (0.78 + 0.26 * kOcclusion) * mix(0.42, 1.0, kLit);
  // Sucha podłoga w pomieszczeniach pokazuje więcej własnej tekstury.
  finalDiffuse *= mix(0.35, KERNEL_ROOM_DIFFUSE, kInRoom);
  finalRadianceScaled = kWet * vec3(0.73, 0.72, 0.82) * kMirror * 1.5;
  finalRadianceScaled += vec3(0.28, 0.45, 0.66) * max(0.0, kRing.x + kRing.y) * 0.4 * kWet;
  finalEmissive = kSpill * (0.55 + 0.6 * kPlate) * 0.95;
  // Podłoga pokazuje pod lampami własną fakturę, przyciemnioną w fugach i pod meblami.
  finalEmissive += kHomeLight(vPositionW, normalW) * kPlate * 0.3 * kOcclusion;
#else
  // Poświata neonów przy ziemi oświetla stojące obok przedmioty i postacie.
  float kNear = exp(-max(vPositionW.y - 0.3, 0.0) * 0.22);
  finalEmissive += (surfaceAlbedo + colorSpecularEnvironmentReflectance) * kSpill * kNear * KERNEL_SPILL;
  finalEmissive += surfaceAlbedo * kHomeLight(vPositionW, normalW);
#endif
`;

const FINISH = `
#ifndef KERNEL_DAY
float kRim = max(abs(vPositionW.x), abs(vPositionW.z));
float kDrift = kNoise(vPositionW.xz * 0.07 + vec2(kScene.x * 0.05, -kScene.x * 0.03));
float kFog = 1.0 - exp(-max(2.6 - vPositionW.y, 0.0) * 0.03 * (0.4 + 1.2 * kDrift));
// Za murami mgła gęstnieje, żeby zabudowa łagodnie ginęła w oddali.
kFog = mix(kFog, 0.82, smoothstep(66.0, 112.0, kRim));
finalColor.rgb = mix(finalColor.rgb, KERNEL_FOG + kSpillAt(vPositionW.xz) * 0.12 * step(kRim, 62.0), kFog);
#endif
// Głębia względem punktu obserwacji, potrzebna do okluzji otoczenia.
#ifndef KERNEL_BLEND
finalColor.a = dot(vPositionW - kFocus, kLook);
#endif
`;

/** Stan otoczenia, który program karty dostał ostatnio, i klatka, w której to było. */
const SENT = new WeakMap<Effect, { frame: number; state: Atmosphere }>();

/** Dodaje do materiału PBR z paczki mokrą podłogę, odsłanianie, poświatę neonów i mgłę. */
export class SurfacePlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly kind: SurfaceKind,
    private readonly atmosphere: () => Atmosphere | undefined,
  ) {
    super(
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      material,
      'KernelSurface',
      200,
      { KERNEL_WET: false, KERNEL_MAP: false, KERNEL_BLEND: false, KERNEL_DAY: false },
      true,
      true,
    );
  }

  override getClassName(): string {
    return 'SurfacePlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    defines['KERNEL_WET'] = this.kind === 'wet-floor';
    defines['KERNEL_DAY'] = this.atmosphere()?.isDay === true;
    // Szkło miesza się z tłem, więc jego alfa nie może przenosić głębi.
    defines['KERNEL_BLEND'] = this._material.needAlphaBlendingForMesh(mesh);
    defines['KERNEL_MAP'] = this.kind === 'map' || this.kind === 'wet-floor';
  }

  override isReadyForSubMesh(): boolean {
    const state = this.atmosphere();
    return state !== undefined && state.spill.isReady() && state.surface.isReady();
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('kSpillMap', 'kSurfaceMap');
    if (this.kind === 'wet-floor') {
      samplers.push('kMirrorLow', 'kMirrorHigh');
    }
  }

  override getUniforms(): { externalUniforms: string[] } {
    return {
      externalUniforms: [
        'kScene',
        'kFocus',
        'kLook',
        'kHero',
        'kCaveAreas',
        'kCaveOpen',
        'kHomeLights',
        'kHomeColours',
        'kMirrorLowMatrix',
        'kMirrorHighMatrix',
      ],
    };
  }

  override bindForSubMesh(
    _buffer: UniformBuffer,
    scene: Scene,
    _engine: AbstractEngine,
    subMesh: SubMesh,
  ): void {
    const effect = subMesh.effect;
    const state = this.atmosphere();
    if (effect === null || state === undefined) {
      return;
    }
    effect.setTexture('kSpillMap', state.spill);
    effect.setTexture('kSurfaceMap', state.surface);
    if (this.kind === 'wet-floor') {
      effect.setTexture('kMirrorLow', state.mirrors[0]);
      effect.setTexture('kMirrorHigh', state.mirrors[1]);
    }
    // Program karty pamięta te wartości, więc w jednej klatce wystarczy je wysłać raz. Postacie
    // stojące daleko od Pixa mają własny stan z najbliższymi sobie lampami.
    const frame = scene.getFrameId();
    const sent = SENT.get(effect);
    if (sent?.frame === frame && sent.state === state) {
      return;
    }
    SENT.set(effect, { frame, state });
    effect.setFloat4('kScene', state.time, state.rain, state.viewWidth, state.heroRadius);
    effect.setVector3('kFocus', state.focus);
    effect.setVector3('kLook', state.look);
    effect.setVector3('kHero', state.hero);
    effect.setFloatArray4('kCaveAreas', state.caveAreas);
    effect.setFloatArray4('kCaveOpen', state.caveOpen);
    effect.setFloatArray4('kHomeLights', state.homeLights);
    effect.setFloatArray4('kHomeColours', state.homeColours);
    if (this.kind === 'wet-floor') {
      effect.setMatrix('kMirrorLowMatrix', state.mirrorMatrices[0]);
      effect.setMatrix('kMirrorHighMatrix', state.mirrorMatrices[1]);
    }
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') {
      return null;
    }
    const constants = `
#define KERNEL_FOG vec3(${FOG_COLOR.join(', ')})
#define KERNEL_CAVES ${String(CAVE_AREAS)}
#define KERNEL_CUT (${CUTS.map(({ minX, maxX, minZ, maxZ, top, bottom = -9 }) => `(p.y > ${bottom.toFixed(2)} && p.y < ${top.toFixed(2)} && kInside(p.xz, vec4(${[minX, minZ, maxX, maxZ].map((value) => value.toFixed(2)).join(', ')}), 0.0))`).join(' || ')})
#define KERNEL_HOME_LIGHTS ${String(HOME_LIGHTS)}
#define KERNEL_HOME_AREA vec4(${[HOME_AREA.minX, HOME_AREA.minZ, HOME_AREA.maxX, HOME_AREA.maxZ].map((value) => value.toFixed(2)).join(', ')})
#define KERNEL_SPILL ${SPILL[this.kind]}
#define KERNEL_ROOM_REFLECTION ${INDOOR_FLOOR.reflection.toFixed(3)}
#define KERNEL_ROOM_ROUGHNESS ${INDOOR_FLOOR.roughness.toFixed(3)}
#define KERNEL_ROOM_DIFFUSE ${INDOOR_FLOOR.diffuse.toFixed(3)}
#define KERNEL_ROOM_TOP ${INDOOR_FLOOR.top.toFixed(3)}
`;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: constants + DEFINITIONS,
      CUSTOM_FRAGMENT_MAIN_BEGIN: DISCARD,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: RIPPLES,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: LIGHT,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: FINISH,
    };
  }
}
