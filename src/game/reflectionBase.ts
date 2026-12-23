import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Matrix, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { ViewArea } from './view.js';

/** Zapas ponad największą głębię świata. Tak oznaczone jest puste miejsce w odbiciu. */
export const EMPTY_DEPTH = 1000;

Effect.ShadersStore['kernelReflectionBaseVertexShader'] = `
precision highp float;
attribute vec3 position;
varying vec2 vPlace;
void main(){
  vPlace = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Kanał alfa odbicia mapy przechowuje odległość prawdziwego punktu od kadru wzdłuż wzroku.
 * Razem z miejscem na ekranie wyznacza ona głębię punktu po drugiej stronie lustra.
 */
Effect.ShadersStore['kernelReflectionBaseFragmentShader'] = `
precision highp float;
varying vec2 vPlace;
uniform sampler2D map;
uniform vec4 shift;
uniform vec4 frame;
uniform vec3 range;
void main(){
  vec2 uv = (vPlace * shift.xy + shift.zw) * 0.5 + 0.5;
  vec3 colour = textureLod(map, uv, 0.0).rgb;
  float real = texelFetch(map, ivec2(clamp(uv, 0.0, 0.9999) * vec2(textureSize(map, 0))), 0).a;
  float up = vPlace.y * frame.x;
  float height = 2.449490 * up - 1.732051 * (real + frame.z) - 2.0 * frame.y;
  float depth = -(3.0 * height - 2.449490 * up) / 1.732051;
  gl_FragColor = vec4(colour, real + frame.z);
  gl_FragDepthEXT = real > ${(EMPTY_DEPTH / 2).toFixed(1)} ? 1.0 : clamp((range.x + depth - range.y) / (range.z - range.y), 0.0, 1.0);
}`;

/**
 * Podkład odbicia: obraz nieruchomej mapy sprzed klatki lub dwóch, przesunięty do bieżącego
 * kadru razem z głębią. Na nim rysują się postacie, więc ich odbicia są zawsze aktualne.
 */
export class ReflectionBase {
  readonly mesh: Mesh;
  readonly #material: ShaderMaterial;
  readonly #height: number;
  /** Kadr z chwili rysowania mapy. */
  readonly #drawn = Matrix.Identity();
  readonly #drawnFocus = new Vector3();

  constructor(scene: Scene, map: BaseTexture, height: number) {
    this.#height = height;
    this.mesh = new Mesh(`reflection base ${String(height)}`, scene);
    const quad = new VertexData();
    quad.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    quad.indices = [0, 1, 2, 0, 2, 3];
    quad.applyToMesh(this.mesh);
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    // Podkład należy tylko do odbicia, a główny kadr go pomija.
    this.mesh.layerMask = 0;
    this.#material = new ShaderMaterial(
      `reflection base ${String(height)}`,
      scene,
      { vertex: 'kernelReflectionBase', fragment: 'kernelReflectionBase' },
      {
        attributes: ['position'],
        uniforms: ['shift', 'frame', 'range'],
        samplers: ['map'],
      },
    );
    this.#material.backFaceCulling = false;
    this.#material.depthFunction = Constants.ALWAYS;
    this.#material.setTexture('map', map);
    this.mesh.material = this.#material;
  }

  /** Zapamiętuje kadr, w którym mapa rysuje się na nowo. */
  remember(view: ViewArea, transform: Matrix): void {
    this.#drawn.copyFrom(transform);
    this.#drawnFocus.set(view.x, view.y, view.z);
  }

  /** Dopasowuje podkład do bieżącego kadru. Rzut równoległy przesuwa cały obraz jednakowo. */
  align(
    view: ViewArea,
    transform: Matrix,
    range: { eye: number; near: number; far: number },
  ): void {
    const at = new Vector3(view.x, this.#height, view.z);
    const beside = new Vector3(view.x + 1, this.#height, view.z - 2);
    const [now, old] = [transform, this.#drawn].map((matrix) => ({
      at: Vector3.TransformCoordinates(at, matrix),
      beside: Vector3.TransformCoordinates(beside, matrix),
    }));
    if (now === undefined || old === undefined) {
      return;
    }
    const scaleX = (old.beside.x - old.at.x) / (now.beside.x - now.at.x);
    const scaleY = (old.beside.y - old.at.y) / (now.beside.y - now.at.y);
    this.#material.setVector4(
      'shift',
      new Vector4(
        scaleX,
        scaleY,
        old.at.x - now.at.x * scaleX,
        old.at.y - now.at.y * scaleY,
      ),
    );
    const { x, y, z } = this.#drawnFocus;
    const moved = -(x - view.x + y - view.y + z - view.z) / Math.sqrt(3);
    this.#material.setVector4(
      'frame',
      new Vector4(view.halfHeight, this.#height + 0.018 - view.y, moved, 0),
    );
    this.#material.setVector3('range', new Vector3(range.eye, range.near, range.far));
  }
}
