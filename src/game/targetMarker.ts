import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { GroundHit } from './groundPick.js';

const VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vPoint;
void main(){
  vPoint = uv * 2.0 - 1.0;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vPoint;
uniform vec3 tint;
uniform vec4 state;   // wiek, krycie, czy niedostępne, czas
float ring(float d, float radius, float width){ return exp(-pow((d - radius) / width, 2.0)); }
void main(){
  float d = length(vPoint);
  float age = state.x;
  float light;
  if (state.z > 0.5) {
    // Niedostępne miejsce: pierścień z ukośnym krzyżem.
    vec2 q = abs(vec2(vPoint.x + vPoint.y, vPoint.x - vPoint.y)) * 0.7071;
    float slash = exp(-pow(min(q.x, q.y) / 0.055, 2.0)) * step(d, 0.42);
    light = ring(d, 0.6, 0.06) + slash;
  } else {
    // Krótki impuls przy wskazaniu, potem spokojny pierścień z obracającymi się przerwami.
    float pulse = exp(-age * 5.0);
    float angle = atan(vPoint.y, vPoint.x);
    float gaps = smoothstep(0.25, 0.5, abs(sin(angle * 1.5 + state.w * 1.4)));
    light = ring(d, 0.52, 0.045) * (0.45 + 0.55 * gaps) + ring(d, 0.3, 0.03) * 0.35
      + ring(d, 0.3 + age * 1.9, 0.07) * pulse + exp(-d * d * 5.0) * 0.1 * (1.0 + pulse);
  }
  float halo = exp(-pow((d - 0.54) / 0.2, 2.0)) * 0.22;
  gl_FragColor = vec4(tint * (light * 1.5 + halo), state.y * smoothstep(1.0, 0.85, d));
}`;

/** Czas widoczności czerwonego znaku i zanikania pierścieni, w sekundach. */
const REJECTED_TIME = 0.9;
const FADE_TIME = 0.22;
const SIZE = 1.15;

/** Holograficzny pierścień ułożony na podłodze zgodnie z jej nachyleniem. */
class Ring {
  readonly #mesh: Mesh;
  readonly #material: ShaderMaterial;
  readonly #isRejected: boolean;
  #age = 0;
  #opacity = 0;
  #isShown = false;

  constructor(scene: Scene, name: string, tint: Color3, isRejected: boolean) {
    this.#isRejected = isRejected;
    this.#mesh = CreateGround(name, { width: SIZE, height: SIZE }, scene);
    this.#mesh.isPickable = false;
    this.#mesh.setEnabled(false);
    this.#material = new ShaderMaterial(
      name,
      scene,
      { vertexSource: VERTEX, fragmentSource: FRAGMENT },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'tint', 'state'],
        needAlphaBlending: true,
      },
    );
    this.#material.backFaceCulling = false;
    this.#material.disableDepthWrite = true;
    // Znacznik widać także za zwałem, więc nie przecina się z nierównym podłożem.
    this.#material.depthFunction = Constants.ALWAYS;
    this.#material.alphaMode = Constants.ALPHA_ADD;
    this.#material.setColor3('tint', tint);
    this.#mesh.material = this.#material;
  }

  show(point: GroundHit, normal: Vector3, restart: boolean): void {
    this.#mesh.position.set(point.x, point.y + 0.03, point.z);
    const tilt = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), normal, tilt);
    this.#mesh.rotationQuaternion = tilt;
    if (restart || !this.#isShown) {
      this.#age = 0;
    }
    this.#isShown = true;
    this.#opacity = 1;
    this.#mesh.setEnabled(true);
  }

  hide(): void {
    this.#isShown = false;
  }

  update(elapsed: number, time: number): void {
    if (!this.#mesh.isEnabled()) {
      return;
    }
    this.#age += elapsed;
    if (this.#isRejected && this.#age > REJECTED_TIME) {
      this.#isShown = false;
    }
    if (!this.#isShown) {
      this.#opacity -= elapsed / FADE_TIME;
      if (this.#opacity <= 0) {
        this.#mesh.setEnabled(false);
        return;
      }
    }
    this.#material.setVector4('state', {
      x: this.#age,
      y: this.#opacity,
      z: this.#isRejected ? 1 : 0,
      w: time % 1000,
    });
  }
}

/** Znaczniki celu: turkusowy w miejscu docelowym i czerwony w miejscu niedostępnym. */
export class TargetMarker {
  readonly #goal: Ring;
  readonly #rejected: Ring;

  constructor(scene: Scene) {
    this.#goal = new Ring(scene, 'target', new Color3(0.05, 0.95, 0.85), false);
    this.#rejected = new Ring(scene, 'target rejected', new Color3(1.4, 0.07, 0.09), true);
  }

  showGoal(point: GroundHit, normal: Vector3, restart: boolean): void {
    this.#goal.show(point, normal, restart);
  }

  showRejected(point: GroundHit, restart: boolean): void {
    this.#rejected.show(point, Vector3.Up(), restart);
  }

  hideGoal(): void {
    this.#goal.hide();
  }

  hideRejected(): void {
    this.#rejected.hide();
  }

  update(elapsed: number, time: number): void {
    this.#goal.update(elapsed, time);
    this.#rejected.update(elapsed, time);
  }
}
