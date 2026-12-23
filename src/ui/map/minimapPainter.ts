import { ELEVATION_SIN } from '../../game/view.js';
import { mapFile, type MapPoint } from './mapState.js';
import { MAP_HEIGHTS, RISE, toMap, type MapSheet } from './projection.js';

/** Promień wycinka mapy na dysku, w metrach. */
export const DISC_RADIUS = 24;

const VERTEX = `#version 300 es
in vec2 corner;
void main(){ gl_Position = vec4(corner, 0.0, 1.0); }`;

/**
 * Wycina z obrazu mapy walec wokół Pixa. Z zapisanej wysokości odtwarza miejsce piksela
 * w świecie, więc zwały i ściany wystają nad dysk tak jak prawdziwe modele.
 */
const fragmentFor = ({ width, height, cutShade }: MapSheet): string => `#version 300 es
precision highp float;
uniform sampler2D picture, floorPicture, heights;
uniform vec4 frame;      // środek dysku w pikselach od lewego dolnego rogu, piksele na metr, wysokość podłogi
uniform vec2 middle;     // środek dysku na obrazie mapy
out vec4 color;
const vec2 SIZE = vec2(${width.toFixed(1)}, ${height.toFixed(1)});
const float RADIUS = ${DISC_RADIUS.toFixed(1)};
void main(){
  vec2 at = vec2(gl_FragCoord.x - frame.x, frame.y - gl_FragCoord.y) / frame.z;
  vec2 uv = middle + at / SIZE;
  float pixel = 1.0 / frame.z;
  // Punkt podłogi dysku pod tym pikselem i jego odległość od krawędzi.
  float base = RADIUS - length(vec2(at.x, at.y / ${ELEVATION_SIN.toFixed(5)}));
  bool isMap = all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)));
  float code = isMap ? texture(heights, uv).r * 255.0 : 0.0;
  float up = ${MAP_HEIGHTS.lowest.toFixed(1)} + (code - 1.0) / 254.0 * ${MAP_HEIGHTS.span.toFixed(1)} - frame.w;
  float inside = RADIUS - length(vec2(at.x, (at.y + up * ${RISE.toFixed(5)}) / ${ELEVATION_SIN.toFixed(5)}));
  vec4 model = vec4(0.0);
  // Przed przednią krawędzią dysku nic już nie może wystawać.
  if (code > 0.5 && (base > 0.0 || at.y < 0.0)) {
    model = texture(picture, uv) * smoothstep(0.0, pixel * 1.5, inside);
  }
  // W Koszu po wyciętym bliższym zwale zostaje ciemny przekrój. Jasna podłoga udawałaby przejście.
  vec4 ground = isMap ? texture(floorPicture, uv) : vec4(0.0);
  ground *= code > 0.5 ? ${cutShade.toFixed(2)} : 1.0;
  vec2 grid = smoothstep(0.93, 1.0, abs(fract(vec2(at.x, at.y / ${ELEVATION_SIN.toFixed(5)}) / 4.0) * 2.0 - 1.0));
  vec3 earth = vec3(0.045, 0.036, 0.085) + vec3(0.12, 0.08, 0.24) * max(grid.x, grid.y) * 0.45;
  vec4 disc = vec4(ground.rgb + earth * (1.0 - ground.a), 1.0) * smoothstep(0.0, pixel * 1.5, base);
  color = model + disc * (1.0 - model.a);
  color.rgb = min(color.rgb * 1.12, color.aaa);
}`;

interface Images {
  picture: ImageBitmap;
  floorPicture: ImageBitmap;
  heights: ImageBitmap;
}

/** Piksele na metr głównego obrazu na telefonach. */
const LIGHT_DENSITY = 8.5;

/** Jeden wspólny zestaw obrazów. `isLight` zmniejsza główny obraz dla telefonów. */
async function loadImages(
  { folder, width, height }: MapSheet,
  isLight: boolean,
): Promise<Images> {
  const load = async (
    name: string,
    options: ImageBitmapOptions = {},
  ): Promise<ImageBitmap> => {
    const response = await fetch(mapFile(folder + name));
    if (!response.ok) {
      throw new Error(`Nie można wczytać ${name} (HTTP ${String(response.status)}).`);
    }
    return createImageBitmap(await response.blob(), options);
  };
  const [picture, floorPicture, heights] = await Promise.all([
    load('map.webp', {
      premultiplyAlpha: 'premultiply',
      ...(isLight
        ? {
            resizeWidth: Math.round(width * LIGHT_DENSITY),
            resizeHeight: Math.round(height * LIGHT_DENSITY),
            resizeQuality: 'high',
          }
        : {}),
    }),
    load('map-floor.webp', { premultiplyAlpha: 'premultiply' }),
    load('map-heights.png', { colorSpaceConversion: 'none' }),
  ]);
  return { picture, floorPicture, heights };
}

/** Rysuje wycinek mapy na małym, osobnym płótnie, więc nie zależy od rozdzielczości gry. */
export class MinimapPainter {
  readonly canvas = document.createElement('canvas');
  readonly #gl: WebGL2RenderingContext;
  readonly #sheet: MapSheet;
  #frame: WebGLUniformLocation | null = null;
  #middle: WebGLUniformLocation | null = null;
  #isReady = false;
  /** Wartości z ostatniego rysowania. Bez zmian nie ma po co rysować drugi raz. */
  #drawn = '';

  constructor(sheet: MapSheet) {
    this.#sheet = sheet;
    const gl = this.canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
    });
    if (gl === null) {
      throw new Error('Przeglądarka nie udostępnia WebGL 2 dla mini mapki.');
    }
    this.#gl = gl;
  }

  async load(isLight: boolean): Promise<void> {
    this.#prepare(await loadImages(this.#sheet, isLight));
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.#isReady = false;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      loadImages(this.#sheet, isLight)
        .then((images) => {
          this.#prepare(images);
        })
        .catch((error: unknown) => {
          console.error('Nie udało się odtworzyć mini mapki.', error);
        });
    });
  }

  /** `scale` to piksele płótna na metr, a `x` i `y` to środek dysku w pikselach od góry. */
  draw(center: MapPoint, x: number, y: number, scale: number): void {
    const { width, height } = this.canvas;
    if (!this.#isReady || width === 0 || height === 0) {
      return;
    }
    const middle = toMap(this.#sheet, center.x, center.y, center.z);
    const key = [
      middle.x.toFixed(5),
      middle.y.toFixed(5),
      x,
      y,
      scale,
      width,
      height,
    ].join();
    if (key === this.#drawn) {
      return;
    }
    this.#drawn = key;
    const gl = this.#gl;
    gl.viewport(0, 0, width, height);
    gl.uniform4f(this.#frame, x, height - y, scale, center.y);
    gl.uniform2f(this.#middle, middle.x, middle.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #prepare(images: Images): void {
    const gl = this.#gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragmentFor(this.#sheet)],
    ] as const) {
      const shader = gl.createShader(type);
      if (shader === null) {
        throw new Error('Nie udało się utworzyć shadera mini mapki.');
      }
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'corner');
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
      throw new Error(`Shader mini mapki: ${gl.getProgramInfoLog(program) ?? ''}`);
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    // Jeden trójkąt większy od płótna.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    for (const [unit, name] of (['picture', 'floorPicture', 'heights'] as const).entries()) {
      const image = images[name];
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      image.close();
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (name === 'heights') {
        // Uśrednianie wysokości tworzyłoby na krawędziach miejsca, których nie ma.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      } else {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
    }
    this.#frame = gl.getUniformLocation(program, 'frame');
    this.#middle = gl.getUniformLocation(program, 'middle');
    this.#drawn = '';
    this.#isReady = true;
  }
}
