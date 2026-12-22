import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import type { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Przesunięcie ku kamerze o około 20 cm, żeby światło nie ginęło w nierównym podłożu. */
const LIFT = 'gl_Position.z -= 0.0012 * gl_Position.w;';

const BEAM_VERTEX = `
precision highp float;
attribute vec3 position;    // x: od -1 do 1 w poprzek, y: od 0 do 1 wzdłuż
attribute vec4 beamStart;   // początek i promień
attribute vec4 beamEnd;     // koniec i promień
attribute vec4 beamTint;    // kolor i siła
uniform mat4 viewProjection;
varying vec4 vTint;
varying vec3 vShape;        // w poprzek, promień, wzdłuż
varying float vMetres;
void main(){
  vec3 axis = beamEnd.xyz - beamStart.xyz;
  // Płaszczyzna promienia zawsze zwrócona jest do kamery, która patrzy wzdłuż (-1, -1, -1).
  vec3 side = normalize(cross(axis, vec3(-0.57735)) + vec3(0.0007, 0.0, -0.0007));
  float radius = mix(beamStart.w, beamEnd.w, position.y);
  vec3 p = beamStart.xyz + axis * position.y + side * position.x * radius;
  vTint = beamTint;
  vShape = vec3(position.x * radius, radius, position.y);
  vMetres = position.y * length(axis);
  gl_Position = viewProjection * vec4(p, 1.0);
  ${LIFT}
}`;

const BEAM_FRAGMENT = `
precision highp float;
uniform float time;
varying vec4 vTint;
varying vec3 vShape;
varying float vMetres;
void main(){
  float across = vShape.x / vShape.y;
  float core = exp(-across * across * 9.0);
  float cone = 1.0 - across * across;
  // Cienkie warstwy światła przesuwają się od źródła do podłoża.
  float layers = 0.75 + 0.25 * sin((vMetres - time * 0.9) * 22.0);
  float light = (cone * 0.45 * layers + core * 0.55) * mix(1.0, 0.4, vShape.z);
  light *= smoothstep(0.0, 0.03, vShape.z);
  gl_FragColor = vec4(vTint.rgb * light, vTint.a);
}`;

const SPOT_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec4 spotCenter;  // środek i promień
attribute vec4 spotNormal;  // kierunek od podłoża oraz faza pulsowania
attribute vec4 spotTint;    // kolor i siła
uniform mat4 viewProjection;
varying vec2 vPoint;
varying vec4 vTint;
varying vec2 vPulse;        // faza, promień w metrach
void main(){
  vec3 normal = normalize(spotNormal.xyz);
  vec3 right = normalize(cross(normal, vec3(0.0, 0.0, 1.0)));
  vec3 up = cross(right, normal);
  vec3 p = spotCenter.xyz + (right * position.x + up * position.y) * spotCenter.w + normal * 0.03;
  vPoint = position.xy;
  vTint = spotTint;
  vPulse = vec2(spotNormal.w, spotCenter.w);
  gl_Position = viewProjection * vec4(p, 1.0);
  ${LIFT}
}`;

const SPOT_FRAGMENT = `
precision highp float;
uniform float time;
varying vec2 vPoint;
varying vec4 vTint;
varying vec2 vPulse;
void main(){
  float d = length(vPoint);
  if (d > 1.0) { discard; }
  // Ujemna faza oznacza granicę zasięgu: jeden stały okrąg zamiast rozchodzących się.
  if (vPulse.x < 0.0) {
    float line = (d - 0.98) * vPulse.y / 0.06;
    gl_FragColor = vec4(vTint.rgb * (exp(-line * line) + 0.1 * d * d), vTint.a);
    return;
  }
  // Miękka plama światła i okręgi rozchodzące się od środka.
  float glow = exp(-d * d * 4.5) * 0.5;
  float width = 0.02 / vPulse.y + 0.012;
  float rings = 0.0;
  for (int i = 0; i < 3; i++) {
    float age = fract(time * 0.42 + vPulse.x + float(i) / 3.0);
    float edge = (d - age * 0.95) / width;
    rings += exp(-edge * edge) * (1.0 - age) * smoothstep(0.0, 0.1, age);
  }
  float light = (glow + rings * 0.85) * smoothstep(1.0, 0.8, d);
  gl_FragColor = vec4(vTint.rgb * light, vTint.a);
}`;

/** Faza plamy, która rysuje samą granicę zasięgu. */
export const BORDER = -1;

/** Jedna siatka z danymi wszystkich egzemplarzy. Całość rysuje się jednym wywołaniem. */
class Batch {
  readonly #mesh: Mesh;
  readonly #material: ShaderMaterial;
  readonly #names: readonly [string, string, string];
  readonly #buffers: readonly [Float32Array, Float32Array, Float32Array];
  readonly #capacity: number;
  #count = 0;

  constructor(
    scene: Scene,
    name: string,
    capacity: number,
    quad: readonly number[],
    shader: { vertexSource: string; fragmentSource: string },
    names: readonly [string, string, string],
  ) {
    this.#capacity = capacity;
    this.#names = names;
    this.#buffers = [
      new Float32Array(capacity * 4),
      new Float32Array(capacity * 4),
      new Float32Array(capacity * 4),
    ];
    const data = new VertexData();
    data.positions = [...quad];
    data.indices = [0, 1, 2, 0, 2, 3];
    this.#mesh = new Mesh(name, scene);
    data.applyToMesh(this.#mesh);
    this.#mesh.isPickable = false;
    this.#mesh.alwaysSelectAsActiveMesh = true;
    const matrices = new Float32Array(capacity * 16);
    for (let i = 0; i < matrices.length; i++) {
      matrices[i] = i % 16 === 0 || i % 16 === 5 || i % 16 === 10 || i % 16 === 15 ? 1 : 0;
    }
    this.#mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
    for (const index of [0, 1, 2] as const) {
      this.#mesh.thinInstanceSetBuffer(names[index], this.#buffers[index], 4, false);
    }
    this.#material = new ShaderMaterial(name, scene, shader, {
      attributes: ['position', ...names],
      uniforms: ['viewProjection', 'time'],
      needAlphaBlending: true,
    });
    this.#material.backFaceCulling = false;
    this.#material.disableDepthWrite = true;
    // Dodawanie zostawia w kanale alfa głębię mapy potrzebną do okluzji otoczenia.
    this.#material.alphaMode = Constants.ALPHA_ADD;
    this.#mesh.material = this.#material;
    this.#mesh.setEnabled(false);
  }

  begin(): void {
    this.#count = 0;
  }

  add(
    first: Vector3,
    w1: number,
    second: Vector3,
    w2: number,
    tint: Color3,
    strength: number,
  ): void {
    if (this.#count >= this.#capacity || strength <= 0.004) {
      return;
    }
    const at = this.#count++ * 4;
    const [a, b, c] = this.#buffers;
    a[at] = first.x;
    a[at + 1] = first.y;
    a[at + 2] = first.z;
    a[at + 3] = w1;
    b[at] = second.x;
    b[at + 1] = second.y;
    b[at + 2] = second.z;
    b[at + 3] = w2;
    c[at] = tint.r;
    c[at + 1] = tint.g;
    c[at + 2] = tint.b;
    c[at + 3] = strength;
  }

  end(time: number): void {
    this.#mesh.setEnabled(this.#count > 0);
    if (this.#count === 0) {
      return;
    }
    this.#mesh.thinInstanceCount = this.#count;
    for (const name of this.#names) {
      this.#mesh.thinInstanceBufferUpdated(name);
    }
    this.#material.setFloat('time', time % 1000);
  }
}

/**
 * Promienie i światła na podłożu wszystkich MEDUS. Niezależnie od liczby skanujących
 * jednostek rysują się dwoma wywołaniami: jedno dla promieni, drugie dla plam na ziemi.
 */
export class ScanEffects {
  readonly #beams: Batch;
  readonly #spots: Batch;

  constructor(scene: Scene, capacity: number) {
    this.#beams = new Batch(
      scene,
      'scan beams',
      capacity,
      [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0],
      { vertexSource: BEAM_VERTEX, fragmentSource: BEAM_FRAGMENT },
      ['beamStart', 'beamEnd', 'beamTint'],
    );
    this.#spots = new Batch(
      scene,
      'scan lights',
      capacity,
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      { vertexSource: SPOT_VERTEX, fragmentSource: SPOT_FRAGMENT },
      ['spotCenter', 'spotNormal', 'spotTint'],
    );
  }

  begin(): void {
    this.#beams.begin();
    this.#spots.begin();
  }

  /** Stożek światła od punktu modelu do trafionej powierzchni. */
  beam(
    from: Vector3,
    fromRadius: number,
    to: Vector3,
    toRadius: number,
    tint: Color3,
    strength: number,
  ): void {
    this.#beams.add(from, fromRadius, to, toRadius, tint, strength);
  }

  /** Plama z pulsującymi okręgami ułożona na powierzchni. `phase` rozsuwa pulsy w czasie. */
  spot(
    at: Vector3,
    radius: number,
    normal: Vector3,
    phase: number,
    tint: Color3,
    strength: number,
  ): void {
    this.#spots.add(at, radius, normal, phase, tint, strength);
  }

  end(time: number): void {
    this.#beams.end(time);
    this.#spots.end(time);
  }
}
