import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { CAVE_AREAS, type Atmosphere } from './atmosphere.js';
import type { Quality } from './quality.js';
import { floorHalfDepth, type ViewArea } from './view.js';

/** Wysokość w metrach, z której spadają krople nad najwyższą powierzchnią pod nimi. */
const FALL = 9;

const VERTEX = `
precision highp float;
attribute vec3 position;   // x: lewa lub prawa krawędź, y: dół lub góra, z: 0 kropla, 1 rozbryzg
attribute vec4 color;      // cztery liczby losowe
uniform mat4 viewProjection;
uniform vec3 focus;
uniform vec4 extent;       // połowa szerokości i głębokości obszaru, rozmiar piksela, czas
uniform vec4 caveAreas[${String(CAVE_AREAS)}];
uniform vec4 caveOpen[2];
uniform sampler2D surfaceMap;
varying vec2 vPoint;
varying float vFade;
varying float vKind;

float hash(float n){ return fract(sin(n * 91.17) * 4373.11); }

/** Układa punkty wokół kamery tak, żeby ich położenie w świecie się nie ślizgało. */
vec2 wrapped(vec2 seed){
  vec2 size = extent.xy * 2.0;
  vec2 center = vec2(focus.x - focus.z, focus.x + focus.z) * 0.70711;
  vec2 p = mod(seed * size - center + extent.xy, size) - extent.xy + center;
  return vec2(p.x + p.y, p.y - p.x) * 0.70711;
}

bool overOpenCave(vec2 p){
  for (int i = 0; i < ${String(CAVE_AREAS)}; i++) {
    float open = i < 4 ? caveOpen[0][i] : caveOpen[1][i - 4];
    vec4 area = caveAreas[i];
    if (open > 0.01 && all(greaterThan(p, area.xy - 0.2)) && all(lessThan(p, area.zw + 0.2))) {
      return true;
    }
  }
  return false;
}

bool inCave(vec2 p){
  for (int i = 0; i < ${String(CAVE_AREAS)}; i++) {
    vec4 area = caveAreas[i];
    if (all(greaterThan(p, area.xy - 0.2)) && all(lessThan(p, area.zw + 0.2))) {
      return true;
    }
  }
  return false;
}

void main(){
  float time = extent.w;
  bool splash = position.z > 0.5;
  float speed = splash ? 2.4 + color.w : (9.0 + 3.0 * color.w) / ${FALL.toFixed(1)};
  float life = time * speed + color.z * 17.0;
  float turn = floor(life);
  float age = life - turn;
  // Każdy przelot zaczyna się w nowym miejscu.
  vec2 xz = wrapped(fract(color.xy + vec2(hash(turn + color.x), hash(turn * 1.7 + color.y))));
  vec4 surface = textureLod(surfaceMap, (xz + 64.0) / 128.0, 0.0);
  float ground = surface.r;
  vec3 right = vec3(0.70711, 0.0, -0.70711);
  vec3 p;
  if (splash) {
    float size = max(0.09, extent.z * 5.0);
    p = vec3(xz.x, ground + 0.015 + position.y * size, xz.y) + right * position.x * size * 0.8;
    vFade = 1.0 - age;
  } else {
    float y = ground + (1.0 - age) * ${FALL.toFixed(1)};
    float width = max(0.0035, extent.z * 0.55);
    p = vec3(xz.x, y, xz.y) + right * position.x * width
      + normalize(vec3(-0.05, 1.0, 0.03)) * position.y * (0.28 + color.w * 0.3);
    vFade = smoothstep(0.0, 0.12, age) * (0.55 + 0.45 * color.x);
  }
  vPoint = vec2(position.x, position.y);
  vKind = splash ? 1.0 + age : 0.0;
  // Nad odsłoniętym wnętrzem nie pada, choć dachu chwilowo nie widać. W pomieszczeniach
  // nie pada nigdy: kropla, która spadłaby tam na podłogę, a nie na dach, znika.
  if (overOpenCave(xz) || overOpenCave(p.xz - p.y) || (ground < 1.0 && inCave(xz))) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = viewProjection * vec4(p, 1.0);
}`;

const FRAGMENT = `
precision highp float;
uniform float strength;
varying vec2 vPoint;
varying float vFade;
varying float vKind;
void main(){
  float light;
  if (vKind < 0.5) {
    light = (1.0 - abs(vPoint.x)) * vPoint.y * 0.5;
  } else {
    // Dwie krople odskakują łukiem na boki.
    float age = vKind - 1.0;
    vec2 drop = vec2(0.15 + age * 0.65, age * (1.0 - age) * 3.0);
    light = smoothstep(0.2, 0.02, length(vec2(abs(vPoint.x), vPoint.y) - drop)) * 0.7;
  }
  gl_FragColor = vec4(vec3(0.6, 0.81, 1.0), light * vFade * strength);
}`;

/** Drobny deszcz liczony w całości na karcie graficznej. */
export class Rain {
  readonly #mesh: Mesh;
  readonly #material: ShaderMaterial;

  constructor(scene: Scene, quality: Quality, atmosphere: Atmosphere) {
    this.#mesh = createQuads(scene, quality.drops, quality.splashes);
    this.#material = new ShaderMaterial(
      'rain',
      scene,
      { vertexSource: VERTEX, fragmentSource: FRAGMENT },
      {
        attributes: ['position', 'color'],
        uniforms: ['viewProjection', 'focus', 'extent', 'caveAreas', 'caveOpen', 'strength'],
        samplers: ['surfaceMap'],
        needAlphaBlending: true,
      },
    );
    this.#material.backFaceCulling = false;
    this.#material.disableDepthWrite = true;
    // Dodawanie zostawia w kanale alfa głębię mapy potrzebną do okluzji.
    this.#material.alphaMode = Constants.ALPHA_ADD;
    this.#material.setTexture('surfaceMap', atmosphere.surface);
    this.#mesh.material = this.#material;
  }

  update(view: ViewArea, atmosphere: Atmosphere, pixelsHigh: number): void {
    // Z daleka krople są cieńsze od piksela, więc deszcz słabnie razem z oddaleniem.
    const height = view.halfHeight * 2;
    const strength = atmosphere.rain * Math.max(0.12, Math.min(1, 1.25 - height / 34)) * 0.5;
    this.#mesh.setEnabled(strength > 0.01);
    this.#material.setVector3('focus', atmosphere.focus);
    this.#material.setVector4('extent', {
      x: view.halfWidth + 1,
      y: floorHalfDepth(view) + FALL,
      z: height / pixelsHigh,
      w: atmosphere.time % 1000,
    });
    this.#material.setArray4('caveAreas', Array.from(atmosphere.caveAreas));
    this.#material.setArray4('caveOpen', Array.from(atmosphere.caveOpen));
    this.#material.setFloat('strength', strength);
  }
}

function createQuads(scene: Scene, drops: number, splashes: number): Mesh {
  const positions: number[] = [];
  const seeds: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < drops + splashes; i++) {
    const kind = i < drops ? 0 : 1;
    const seed = [Math.random(), Math.random(), Math.random(), Math.random()];
    for (const [x, y] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(x, y, kind);
      seeds.push(...seed);
    }
    const first = i * 4;
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.colors = seeds;
  data.indices = indices;
  const mesh = new Mesh('rain', scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.hasVertexAlpha = false;
  return mesh;
}
