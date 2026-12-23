import { Constants } from '@babylonjs/core/Engines/constants.js';
import type { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper.js';
import '@babylonjs/core/Engines/Extensions/engine.renderTargetCube.js';
import {
  EffectRenderer,
  EffectWrapper,
} from '@babylonjs/core/Materials/effectRenderer.js';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CubeMapToSphericalPolynomialTools } from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { bindSky, skyAt } from './skyColour.js';
import { SKY, SKY_UNIFORMS } from './skyShader.js';
import { hourBetween } from './worldClock.js';
import type { Rgb, SkyState } from './skyState.js';

Effect.ShadersStore['kernelSkyVertexShader'] = `
precision highp float;
attribute vec2 position;
varying vec2 vAt;
void main(){
  vAt = position;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

Effect.ShadersStore['kernelSkyFragmentShader'] = `
precision highp float;
varying vec2 vAt;
uniform vec3 up;
uniform vec3 right;
uniform vec3 front;
uniform float soft;
${SKY}
void main(){
  gl_FragColor = vec4(vSkyAt(normalize(front + right * vAt.x + up * vAt.y), soft), 1.0);
}`;

const SIZE = 64;
const LEVELS = Math.log2(SIZE) + 1;
/** Przelicznik mipmapy na chropowatość, taki sam jak w filtrze map otoczenia silnika. */
const LOD_SCALE = 0.8;
/** O tyle godzin musi przesunąć się czas świata, żeby odbicia policzyły się od nowa. */
const REFRESH = 0.012;
const SAMPLES = 8;

/** Osie ścian sześcianu w kolejności silnika: góra obrazu, prawo i środek. */
const FACES = [
  [new Vector3(0, -1, 0), new Vector3(0, 0, -1), new Vector3(1, 0, 0)],
  [new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)],
  [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)],
  [new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(0, -1, 0)],
  [new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)],
  [new Vector3(0, -1, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, -1)],
] as const;

/**
 * Otoczenie do odbić i światła rozproszonego, które płynnie zmienia się z porą dnia. Karta
 * rysuje jedną małą ścianę sześcianu na klatkę, a rozmycie dla chropowatych powierzchni
 * wynika wprost ze wzoru nieba, więc nie trzeba filtrować gotowego obrazu.
 */
export class SkyEnvironment {
  readonly texture: BaseTexture;
  readonly #scene: Scene;
  readonly #target: RenderTargetWrapper;
  readonly #renderer: EffectRenderer;
  readonly #wrapper: EffectWrapper;
  readonly #faces = Array.from({ length: 6 }, () =>
    new Float32Array(SAMPLES * SAMPLES * 4).fill(1),
  );
  #hour = NaN;
  #next = 6;

  private constructor(scene: Scene) {
    this.#scene = scene;
    const engine = scene.getEngine();
    this.#target = engine.createRenderTargetCubeTexture(SIZE, {
      format: Constants.TEXTUREFORMAT_RGBA,
      type: Constants.TEXTURETYPE_HALF_FLOAT,
      createMipMaps: true,
      generateMipMaps: false,
      generateDepthBuffer: false,
      generateStencilBuffer: false,
      samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
    });
    const { texture } = this.#target;
    if (texture === null) {
      throw new Error('Nie udało się utworzyć tekstury nieba.');
    }
    engine.updateTextureWrappingMode(texture, 0, 0, 0);
    engine.updateTextureSamplingMode(
      Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
      texture,
      true,
    );
    this.texture = new BaseTexture(scene, texture);
    this.texture.name = 'niebo';
    this.texture.gammaSpace = false;
    this.texture.coordinatesMode = Constants.TEXTURE_CUBIC_MODE;
    this.texture.lodGenerationOffset = 0;
    this.texture.lodGenerationScale = LOD_SCALE;
    this.#renderer = new EffectRenderer(engine);
    this.#wrapper = new EffectWrapper({
      engine,
      name: 'niebo',
      vertexShader: 'kernelSky',
      fragmentShader: 'kernelSky',
      useShaderStore: true,
      attributeNames: ['position'],
      uniformNames: ['up', 'right', 'front', 'soft', ...SKY_UNIFORMS],
      samplerNames: [],
    });
    scene.onDisposeObservable.addOnce(() => {
      this.#wrapper.dispose();
      this.#renderer.dispose();
      this.texture.dispose();
      this.#target.dispose();
    });
  }

  static async create(scene: Scene, sky: SkyState): Promise<SkyEnvironment> {
    const environment = new SkyEnvironment(scene);
    await environment.#wrapper.effect.whenCompiledAsync();
    environment.refresh(sky);
    return environment;
  }

  /** Od razu przelicza całe otoczenie. */
  refresh(sky: SkyState): void {
    this.#start(sky);
    while (this.#next < 6) {
      this.#draw(sky, this.#next++);
    }
  }

  /** Wywoływać raz na klatkę, przed rysowaniem sceny. */
  update(sky: SkyState): void {
    const change = Math.abs(hourBetween(this.#hour, sky.localTime));
    if (change > 0.5) {
      this.refresh(sky);
      return;
    }
    if (this.#next >= 6 && change > REFRESH) {
      this.#start(sky);
    }
    if (this.#next < 6) {
      this.#draw(sky, this.#next++);
    }
  }

  #start(sky: SkyState): void {
    this.#hour = sky.localTime;
    this.#next = 0;
    const colour: Rgb = [0, 0, 0];
    for (const [index, [up, right, front]] of FACES.entries()) {
      const data = this.#faces[index];
      for (let i = 0; data !== undefined && i < SAMPLES * SAMPLES; i++) {
        const s = (((i % SAMPLES) + 0.5) / SAMPLES) * 2 - 1;
        const t = ((Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * 2 - 1;
        const x = front.x + right.x * s + up.x * t;
        const y = front.y + right.y * s + up.y * t;
        const z = front.z + right.z * s + up.z * t;
        const length = Math.hypot(x, y, z);
        data.set(skyAt(sky, x / length, y / length, z / length, colour), i * 4);
      }
    }
    const [right, left, up, down, front, back] = this.#faces;
    this.texture.sphericalPolynomial =
      CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
        size: SAMPLES,
        right: right ?? null,
        left: left ?? null,
        up: up ?? null,
        down: down ?? null,
        front: front ?? null,
        back: back ?? null,
        format: Constants.TEXTUREFORMAT_RGBA,
        type: Constants.TEXTURETYPE_FLOAT,
        gammaSpace: false,
      });
  }

  #draw(sky: SkyState, face: number): void {
    const axes = FACES[face];
    const { effect } = this.#wrapper;
    if (axes === undefined || !effect.isReady()) {
      return;
    }
    const engine = this.#scene.getEngine();
    this.#renderer.saveStates();
    this.#renderer.setViewport();
    for (let level = 0; level < LEVELS; level++) {
      engine.bindFramebuffer(this.#target, face, undefined, undefined, true, level);
      this.#renderer.applyEffectWrapper(this.#wrapper);
      effect.setVector3('up', axes[0]);
      effect.setVector3('right', axes[1]);
      effect.setVector3('front', axes[2]);
      effect.setFloat(
        'soft',
        level === 0 ? 0 : Math.min(1, 2 ** (level / LOD_SCALE) / SIZE),
      );
      bindSky(effect, sky);
      this.#renderer.draw();
    }
    this.#renderer.restoreStates();
    engine.restoreDefaultFramebuffer();
  }
}
