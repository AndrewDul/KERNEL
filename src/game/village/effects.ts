import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { WATER_LEVEL, type Climate } from './climate.js';
import { bindClimate, CLIMATE_UNIFORMS } from './climateUniforms.js';
import { COMMON } from './villageShader.js';
import type { VillageWorld } from './world.js';

/**
 * Każdy efekt to jedna siatka z wieloma prostokątami. Ich ruch liczy karta graficzna z czasu,
 * więc procesor nie zmienia żadnych buforów.
 */
type EffectKind =
  'SPRAY' | 'POLLEN' | 'LEAF' | 'FALL' | 'FOAM' | 'RINGS' | 'SHAFT' | 'BITS' | 'FIREFLY';

Effect.ShadersStore['kernelDriftVertexShader'] = `
precision highp float;
attribute vec2 position;
attribute vec4 aSeed;
attribute vec4 aMove;
uniform mat4 viewProjection;
varying vec2 vAt;
varying vec4 vSeed;
varying float vFade;
varying vec3 vPositionW;
varying float vLight;
${COMMON}
const vec3 RIGHT = vec3(0.70711, 0.0, -0.70711);
const vec3 UP = vec3(-0.40825, 0.8165, -0.40825);

void main(){
  vAt = position;
  vSeed = aSeed;
  vFade = 1.0;
  vLight = 1.0;
  float t = vScene.x;
  vec3 p;
#ifdef SPRAY
  float life = aMove.w;
  float age = fract(t / life + aSeed.w) * life;
  p = aSeed.xyz + aMove.xyz * age + vec3(0.0, -4.6, 0.0) * age * age;
  float size = 0.016 + 0.022 * fract(aSeed.w * 7.7);
  vFade = step(V_WATER, p.y) * smoothstep(0.0, 0.08, age);
  // Kropla wydłuża się wzdłuż lotu.
  vec3 fly = aMove.xyz + vec3(0.0, -9.2, 0.0) * age;
  vec2 along = vec2(dot(fly, RIGHT), dot(fly, UP));
  along /= max(0.4, length(along));
  p += RIGHT * (position.x * size * along.y + position.y * size * 2.2 * along.x)
     + UP * (-position.x * size * along.x + position.y * size * 2.2 * along.y);
#endif
#ifdef POLLEN
  vec3 box = vec3(34.0, 7.0, 34.0);
  vec2 push = vWind(aSeed.xz * box.xz, aSeed.w);
  vec3 free = aSeed.xyz * box + vec3(t * 0.42, sin(t * 0.5 + aSeed.w * 40.0) * 0.5, t * 0.17) + vec3(push.x, 0.0, push.y) * 0.5;
  p = vFocus + mod(free - vFocus, box) - box * 0.5 + vec3(0.0, 2.6, 0.0);
  float size = 0.013 + 0.016 * fract(aSeed.w * 13.0);
  float edge = max(abs(p.x - vFocus.x), abs(p.z - vFocus.z));
  vFade = (1.0 - smoothstep(13.0, 17.0, edge)) * (0.35 + 0.65 * sin(t * 1.3 + aSeed.w * 90.0) * sin(t * 1.3 + aSeed.w * 90.0));
  vFade *= 1.0 - smoothstep(26.0, 44.0, vScene.z);
  // Pyłki widać w słońcu, najlepiej nisko nad ziemią o poranku i wieczorem.
  vFade *= clamp(dot(vSunshine.rgb, vec3(0.4)), 0.0, 1.0) * (1.0 - vSun.a) * (1.0 + vSkyTop.a);
  p += (RIGHT * position.x + UP * position.y) * size;
#endif
#ifdef FIREFLY
  // Każdy świetlik krąży nad swoim miejscem w trawie i błyska we własnym rytmie.
  vec3 box = vec3(44.0, 1.0, 44.0);
  vec2 home = vFocus.xz + mod(aSeed.xz * box.xz - vFocus.xz, box.xz) - box.xz * 0.5;
  float own = aSeed.w * 80.0;
  vec2 roam = vec2(sin(t * 0.31 + own) + 0.6 * sin(t * 0.83 + own * 1.7), cos(t * 0.27 + own * 1.3) + 0.6 * cos(t * 0.71 + own * 0.7));
  vec2 at = home + roam * 0.95;
  vec2 ground = textureLod(vGroundMap, (at + 96.0) / 192.0, 0.0).rg;
  // Trzymają się wody, skraju lasu i kęp zarośli.
  float grove = smoothstep(-58.0, -72.0, at.y);
  float bush = smoothstep(0.58, 0.74, vNoise(home * 0.12 + 21.0));
  float place = max(max(smoothstep(0.05, 0.3, ground.g) * 0.8, grove * 0.7), bush * 0.55);
  p = vec3(at.x, ground.r + 0.35 + aSeed.y * 1.25 + 0.22 * sin(t * 0.9 + own * 2.1), at.y);
  float beat = fract(t * (0.13 + 0.1 * fract(own)) + fract(own * 3.3));
  float blink = smoothstep(0.0, 0.09, beat) * (1.0 - smoothstep(0.2, 0.52, beat));
  vFade = blink * vMist.a * step(fract(own * 5.1), place) * (1.0 - smoothstep(17.0, 21.5, max(abs(home.x - vFocus.x), abs(home.y - vFocus.z))));
  float size = 0.11 * clamp(vScene.z / 22.0, 0.8, 2.2);
  p += (RIGHT * position.x + UP * position.y) * size + vec3(0.2);
#endif
#ifdef LEAF
  vec3 box = vec3(48.0, 9.0, 48.0);
  float spin = t * (1.1 + aSeed.w) + aSeed.w * 50.0;
  vec3 free = aSeed.xyz * box + vec3(t * 0.75 + sin(spin * 0.7) * 0.5, -t * 0.62, t * 0.3 + cos(spin * 0.6) * 0.4);
  p = vFocus + mod(free - vFocus, box) - box * 0.5 + vec3(0.0, 3.6, 0.0);
  float edge = max(abs(p.x - vFocus.x), abs(p.z - vFocus.z));
  vFade = (1.0 - smoothstep(19.0, 24.0, edge)) * step(fract(aSeed.w * 17.0), 0.7);
  vec3 a = vec3(cos(spin), 0.3 * sin(spin * 1.3), sin(spin));
  vec3 b = normalize(vec3(-sin(spin) * 0.4, 1.0, cos(spin) * 0.6));
  p += (a * position.x * 0.045 + b * position.y * 0.07);
  vLight = 0.55 + 0.45 * abs(a.x);
#endif
#ifdef FALL
  // Strumień spływa z łopatki. aMove: szerokość, wysokość, kierunek osi koła.
  vec3 axis = vec3(cos(aMove.z), 0.0, -sin(aMove.z));
  vec3 out3 = vec3(axis.z, 0.0, -axis.x);
  float down = position.y * 0.5 + 0.5;
  p = aSeed.xyz + axis * position.x * aMove.x * (0.94 + 0.1 * down) - vec3(0.0, aMove.y * down, 0.0)
    + out3 * (sqrt(down) * 0.2 - 0.02) * aMove.w;
#endif
#if defined(FOAM) || defined(RINGS)
  float c = cos(aMove.z), s = sin(aMove.z);
  vec2 q = position * aMove.xy;
  p = aSeed.xyz + vec3(q.x * c + q.y * s, 0.0, -q.x * s + q.y * c);
#endif
#ifdef BITS
  // Cyfry ulatują z kominów i ze studni. aMove: wysokość lotu, rozrzut, tempo i wielkość.
  float life = fract(t * aMove.z + aSeed.w);
  float turn = aSeed.w * 90.0 + life * 5.0;
  vec2 push = vWind(aSeed.xz, aSeed.w) * life * life * aMove.y;
  p = aSeed.xyz + vec3(cos(turn) * aMove.y * (0.3 + life), life * aMove.x, sin(turn) * aMove.y * (0.3 + life)) + vec3(push.x, 0.0, push.y);
  p += (RIGHT * position.x * 0.72 + UP * position.y) * aMove.w * (0.8 + 0.5 * life);
  vFade = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.55, 1.0, life));
  vLight = floor(aSeed.w * 40.0 + floor(t * aMove.z + aSeed.w));
#endif
#ifdef SHAFT
  vec3 sun = -vSun.xyz;
  vec3 across = normalize(cross(sun, vec3(0.57735)));
  float high = position.y * 0.5 + 0.5;
  p = aSeed.xyz + sun * high * aMove.x + across * position.x * aMove.y * (1.0 - 0.25 * high);
  vFade = 1.0 - smoothstep(24.0, 60.0, vScene.z) * 0.5;
  // Smugi są najmocniejsze w niskim słońcu i wilgotnym powietrzu, a przy księżycu ledwo widoczne.
  vFade *= clamp(vSunshine.r, 0.0, 1.0) * (0.55 + 1.5 * vHorizon.a + 0.75 * (1.0 - smoothstep(0.3, 0.8, sun.y)));
#endif
  vPositionW = p;
  gl_Position = viewProjection * vec4(p, 1.0);
}`;

Effect.ShadersStore['kernelDriftFragmentShader'] = `
precision highp float;
varying vec2 vAt;
varying vec4 vSeed;
varying float vFade;
varying vec3 vPositionW;
varying float vLight;
${COMMON}
void main(){
  float t = vScene.x;
  vec3 colour = vec3(1.0);
  float alpha = 0.0;
  float glow = 0.0;
  float r = length(vAt);
#ifdef SPRAY
  alpha = (1.0 - smoothstep(0.4, 1.0, r)) * 0.75;
  colour = vec3(0.9, 0.97, 1.0) * 1.25 * vLevel.rgb;
#endif
#ifdef POLLEN
  alpha = 1.0 - smoothstep(0.1, 1.0, r);
  colour = vec3(1.5, 1.35, 0.85) * (0.35 + 0.65 * vSunshine.rgb);
  glow = 0.6;
#endif
#ifdef FIREFLY
  float core = 1.0 - smoothstep(0.06, 0.2, r);
  alpha = core + 0.3 * exp(-r * r * 9.0) * (1.0 - smoothstep(0.7, 1.0, r));
  colour = mix(vec3(0.45, 0.95, 0.12), vec3(1.0, 1.0, 0.35), core) * 1.7;
  glow = 1.0;
#endif
#ifdef LEAF
  float half1 = (1.0 - vAt.y * vAt.y) * (0.75 + 0.25 * vAt.y);
  alpha = step(abs(vAt.x), half1);
  colour = mix(vec3(0.22, 0.34, 0.05), vec3(0.62, 0.46, 0.07), fract(vSeed.w * 5.0)) * vLight * vLevel.rgb * (abs(vAt.x) < 0.09 ? 1.35 : 1.0);
#endif
#ifdef FALL
  float down = vAt.y * 0.5 + 0.5;
  float drop = down * 2.6;
  float strips = vNoise(vec2(vAt.x * 7.0 + vSeed.w * 30.0, drop * 0.7 - t * 3.6));
  strips = strips * 0.6 + 0.4 * vNoise(vec2(vAt.x * 19.0, drop * 1.6 - t * 5.2));
  alpha = smoothstep(0.4 + 0.12 * down, 0.8, strips) * (1.0 - smoothstep(0.86, 1.0, abs(vAt.x))) * smoothstep(0.0, 0.06, down) * 0.78;
  colour = mix(vec3(0.5, 0.72, 0.78), vec3(1.05), strips) * vLevel.rgb;
#endif
#ifdef FOAM
  vec2 p = vPositionW.xz;
  float body = 1.0 - smoothstep(0.35, 1.0, r);
  float n = vNoise(p * 3.7 + vec2(0.0, -t * 1.5)) * 0.6 + vNoise(p * 9.1 + vec2(t * 0.8, -t * 2.1)) * 0.4;
  alpha = smoothstep(0.72 - 0.5 * body, 0.95 - 0.35 * body, n) * body * 0.9;
  colour = vec3(0.92, 0.97, 0.97) * vLevel.rgb;
#endif
#ifdef RINGS
  float wave = sin(r * 26.0 - t * 2.3 + vNoise(vPositionW.xz * 1.6 + t * 0.2) * 3.0);
  alpha = smoothstep(0.72, 1.0, wave) * (1.0 - smoothstep(0.6, 1.0, r)) * smoothstep(0.42, 0.56, r) * 0.26;
  colour = vec3(0.86, 0.94, 0.98) * vLevel.rgb;
#endif
#ifdef BITS
  alpha = vDigit(vAt * 0.5 + 0.5, step(0.5, vHash(vec2(vLight, 7.0))), 0.12) * 0.95;
  colour = mix(vec3(0.12, 0.95, 1.0), vec3(0.75, 1.0, 0.95), step(0.8, vHash(vec2(vLight, 2.0)))) * mix(1.25, 0.6, vSun.a);
  glow = 0.35;
#endif
#ifdef SHAFT
  float high = vAt.y * 0.5 + 0.5;
  float side = 1.0 - vAt.x * vAt.x;
  float leaves = vNoise(vec2(vAt.x * 2.4 + vSeed.x, t * 0.16 + vSeed.z));
  alpha = side * side * smoothstep(0.0, 0.2, high) * (1.0 - smoothstep(0.55, 1.0, high)) * (0.25 + 0.75 * leaves) * 0.15;
  colour = vec3(1.0, 0.86, 0.55) * vSunshine.rgb;
  glow = 1.0;
#endif
  alpha *= vFade;
  if (alpha < 0.004) { discard; }
  // Kolor pomnożony przez krycie. Efekty świecące tylko dodają światło.
#ifdef RINGS
  gl_FragColor = vec4(colour, alpha);
#else
  gl_FragColor = vec4(colour * alpha, alpha * (1.0 - glow));
#endif
}`;

interface EffectMesh {
  kind: EffectKind;
  mesh: Mesh;
  /** Środek i promień do sprawdzania kadru. Bez nich efekt towarzyszy kamerze. */
  area: { x: number; y: number; z: number; radius: number } | undefined;
}

/** Woda koła młyńskiego, piana, kręgi przy łódce, pyłki, spadające liście i smugi światła. */
export class Effects {
  readonly #scene: Scene;
  readonly #climate: Climate;
  readonly #meshes: EffectMesh[] = [];

  constructor(scene: Scene, climate: Climate, world: VillageWorld, particles: number) {
    this.#scene = scene;
    this.#climate = climate;
    const random = createRandom(2412);
    const { kolo, lodka, promienie } = world;
    const axis = (kolo.yaw * Math.PI) / 180;
    // Oś koła to +Z młyna, a łopatki poruszają się w stronę −X młyna, z biegiem strumienia.
    const along = { x: Math.sin(axis), z: Math.cos(axis) };
    const down = { x: -Math.cos(axis), z: Math.sin(axis) };
    const wheelArea = { x: kolo.x, y: kolo.y, z: kolo.z, radius: kolo.radius + 2 };
    const at = (forward: number, side: number, y: number): [number, number, number] => [
      kolo.x + down.x * forward + along.x * side,
      y,
      kolo.z + down.z * forward + along.z * side,
    ];

    const falls: number[] = [];
    for (const [index, degrees] of [-38, -16, 6, 28, 50, 70].entries()) {
      const angle = (degrees * Math.PI) / 180;
      const y = kolo.y + Math.sin(angle) * (kolo.radius - 0.12);
      const height = Math.min(y - WATER_LEVEL, 2.6 - index * 0.16);
      if (height > 0.1) {
        falls.push(...at(Math.cos(angle) * (kolo.radius - 0.1), 0, y), random());
        falls.push(kolo.width / 2 - 0.08, height, axis + Math.PI / 2 + Math.PI, 1);
      }
    }
    this.#add('FALL', falls, wheelArea);

    const spray: number[] = [];
    for (let i = 0; i < Math.round(420 * particles); i++) {
      const side = (random() - 0.5) * kolo.width;
      const isRim = random() < 0.45;
      const angle = ((-30 + random() * 105) * Math.PI) / 180;
      const spot = isRim
        ? at(Math.cos(angle) * kolo.radius, side, kolo.y + Math.sin(angle) * kolo.radius)
        : at(1.2 + random() * 1.8, side * 1.2, WATER_LEVEL + 0.02);
      const push = isRim ? 0.2 + random() * 0.5 : 0.2 + random() * 1.1;
      const lift = isRim ? 0.3 * random() : 1.1 + random() * 1.7;
      spray.push(...spot, random());
      spray.push(
        down.x * push + along.x * (random() - 0.5) * 0.9,
        lift,
        down.z * push + along.z * (random() - 0.5) * 0.9,
        isRim ? 0.9 + random() * 0.3 : 0.5 + random() * 0.4,
      );
    }
    this.#add('SPRAY', spray, wheelArea);

    const foam: number[] = [];
    for (const [forward, side, width, length] of [
      [1.7, 0, 1.15, 1.7],
      [3.4, 0.1, 1.3, 2.2],
      [5.6, -0.1, 1.2, 2.4],
      [-1.4, 0, 0.9, 0.9],
    ] as const) {
      foam.push(...at(forward, side, WATER_LEVEL + 0.025), random(), width, length, axis + Math.PI / 2, 0);
    }
    this.#add('FOAM', foam, wheelArea);

    this.#add(
      'RINGS',
      [lodka.x, WATER_LEVEL + 0.02, lodka.z, 0, 2.7, 5.4, (lodka.yaw * Math.PI) / 180, 0],
      { x: lodka.x, y: WATER_LEVEL, z: lodka.z, radius: 6 },
    );
    const bits: number[] = [];
    const rise = (
      x: number,
      y: number,
      z: number,
      count: number,
      move: readonly number[],
    ): void => {
      for (let i = 0; i < count; i++) {
        bits.push(x, y, z, (i + random() * 0.6) / count, ...move);
      }
    };
    for (const { points } of world.budynki) {
      for (const point of points) {
        if (point.kind === 'smoke') {
          rise(...point.at, 13, [3.4, 0.34, 0.16, 0.13]);
        }
      }
    }
    const well = world.miejsca.find((place) => place.id === 'miejsce-dane');
    if (well !== undefined) {
      rise(well.x, well.y - 0.1, well.z, 40, [1.7, 0.44, 0.26, 0.12]);
    }
    this.#add('BITS', bits);
    this.#add(
      'SHAFT',
      promienie.flatMap(([x, y, z, length, width]) => [
        x,
        y,
        z,
        random(),
        length,
        width,
        0,
        0,
      ]),
    );

    const loose = (count: number): number[] =>
      Array.from({ length: Math.round(count * particles) }, () => [
        random(),
        random(),
        random(),
        random(),
        0,
        0,
        0,
        0,
      ]).flat();
    this.#add('POLLEN', loose(420));
    this.#add('LEAF', loose(34));
    this.#add('FIREFLY', loose(260));
  }

  #add(kind: EffectKind, data: readonly number[], area?: EffectMesh['area']): void {
    if (data.length === 0) {
      return;
    }
    const engine = this.#scene.getEngine();
    const mesh = new Mesh(`efekt ${kind}`, this.#scene);
    const corners = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]);
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, corners, VertexBuffer.PositionKind, false, false, 2, false, 0, 2),
    );
    const items = new Float32Array(data);
    for (const [name, offset] of [
      ['aSeed', 0],
      ['aMove', 4],
    ] as const) {
      mesh.setVerticesBuffer(
        new VertexBuffer(engine, items, name, false, false, 8, true, offset, 4),
      );
    }
    mesh.setIndices([0, 1, 2, 0, 2, 3], 4);
    mesh.forcedInstanceCount = data.length / 8;
    mesh.material = this.#createMaterial(kind);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    // Woda ma numer 0, więc piana i krople rysują się na niej.
    mesh.alphaIndex = 10;
    mesh.freezeWorldMatrix();
    this.#meshes.push({ kind, mesh, area });
  }

  #createMaterial(kind: EffectKind): ShaderMaterial {
    const material = new ShaderMaterial(
      `efekt ${kind}`,
      this.#scene,
      { vertex: 'kernelDrift', fragment: 'kernelDrift' },
      {
        attributes: ['position', 'aSeed', 'aMove'],
        uniforms: ['viewProjection', ...CLIMATE_UNIFORMS],
        samplers: ['vGroundMap'],
        defines: [`#define ${kind}`],
        needAlphaBlending: true,
      },
    );
    // Kręgi tylko rozjaśniają wodę i nie zmieniają głębokości zapisanej w kanale alfa.
    material.alphaMode =
      kind === 'RINGS' ? Constants.ALPHA_ADD : Constants.ALPHA_PREMULTIPLIED;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    const climate = this.#climate;
    material.onBindObservable.add(() => {
      const effect = material.getEffect();
      bindClimate(effect, climate);
      if (kind === 'FIREFLY' && climate.maps !== undefined) {
        effect.setTexture('vGroundMap', climate.maps.ground);
      }
    });
    return material;
  }

  update(view: ViewArea): void {
    const { sky } = this.#climate;
    for (const { mesh, area, kind } of this.#meshes) {
      // To, czego o tej porze nie widać, nie kosztuje nawet jednego polecenia.
      const isInSeason =
        kind === 'FIREFLY'
          ? sky.fireflyFactor > 0.01
          : kind !== 'POLLEN' || sky.nightFactor < 0.99;
      mesh.setEnabled(
        isInSeason && (area === undefined || isNearFrame(view, area, area.radius)),
      );
    }
  }
}

/** Stały ciąg liczb losowych, dzięki czemu efekty wyglądają zawsze tak samo. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

