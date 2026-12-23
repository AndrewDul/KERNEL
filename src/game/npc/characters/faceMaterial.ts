import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { FaceShape } from './expressions.js';

/**
 * Twarz rysowana wzorem, a nie obrazkiem: jest ostra przy każdym zbliżeniu, płynnie zmienia
 * minę i nie zajmuje pamięci na klatki animacji. Każda funkcja zwraca odległość ze znakiem,
 * ujemną wewnątrz kształtu. Odpowiednikiem w Pythonie jest tools/characters/faces.py.
 */
const DEFINITIONS = `
varying vec2 kFaceUv;
uniform vec4 kEyeSize;    // odległość od środka, wysokość, połowa szerokości, połowa wysokości
uniform vec4 kEyeLid;     // pochylenie, powieka, nachylenie powieki, uśmiech oka
uniform vec4 kEyeMore;    // pigułka, uniesienie rzęs, otwarcie lewego i prawego
uniform vec4 kMouth;      // x, y, połowa szerokości, uśmiech
uniform vec4 kFaceMove;   // otwarcie ust, wzrok x i y, jasność
uniform vec3 kFaceColour;

vec2 kTurn(vec2 p, float a){ float c = cos(a); float s = sin(a); return vec2(p.x * c + p.y * s, -p.x * s + p.y * c); }

float kEye(vec2 p, float side, float open){
  p.x = (p.x - side * kEyeSize.x) * side;
  p.y -= kEyeSize.y;
  vec2 q = kTurn(p, -kEyeLid.x);
  float w = kEyeSize.z * (1.0 + 0.16 * (1.0 - open));
  float h = max(kEyeSize.w * open, 0.014);
  float r = min(w, h);
  vec2 b = abs(q) - vec2(w - r, h - r);
  float pill = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - r;
  float k = length(q / vec2(w, h));
  // Podział przez gradient daje równą krawędź także w wąskiej elipsie.
  float oval = k * (k - 1.0) / max(length(q / vec2(w * w, h * h)), 0.0001);
  float d = mix(oval, pill, kEyeMore.x);
  if (kEyeLid.y < 1.3) {
    d = max(d, kTurn(q - vec2(0.0, h * kEyeLid.y), kEyeLid.z).y);
  }
  if (kEyeLid.w > 0.01 && open > 0.5) {
    float bend = h * (1.9 - 1.75 * kEyeLid.w);
    d = max(d, w * 1.35 - length(vec2(q.x, (q.y + bend) * w * 1.35 / (h * 0.95))));
  }
  return d;
}

#ifdef KERNEL_LASHES
float kLash(vec2 p, float side, float open){
  p.x = (p.x - side * kEyeSize.x) * side;
  p.y -= kEyeSize.y + kEyeSize.w * 1.12 + kEyeMore.y - 0.045 * (1.0 - open);
  float d = 1.0;
  if (p.x > -0.2 && p.x < 0.32) {
    float s = clamp((p.x + 0.2) / 0.52, 0.0, 1.0);
    float arc = 0.055 - 1.25 * (p.x - 0.02) * (p.x - 0.02) + 0.75 * pow(max(p.x - 0.12, 0.0), 1.3);
    d = abs(p.y - arc) - 0.021 * pow(max(sin(3.14159 * pow(s, 0.8)), 0.0), 0.7);
    if (p.x > 0.06 && p.x < 0.26) {
      float s2 = clamp((p.x - 0.06) / 0.2, 0.0, 1.0);
      d = min(d, abs(p.y - (arc - 0.055 + 0.2 * (p.x - 0.06))) - 0.015 * pow(max(sin(3.14159 * s2), 0.0), 0.8));
    }
  }
  return d;
}
#endif

float kLips(vec2 p){
  p -= kMouth.xy;
  float w = max(kMouth.z, 0.001);
  if (abs(p.x) > w) { return 1.0; }
  float s = p.x / w;
  float curve = kMouth.w * w * 0.75 * (s + 0.12) * (s + 0.12);
  float full = sqrt(max(1.0 - s * s, 0.0));
  float thick = 0.017 * full * (1.0 + 0.5 * s) + kFaceMove.x * full;
  return abs(p.y - curve + kFaceMove.x * 0.5) - thick;
}
`;

const DRAW = `
{
  vec2 kAt = vec2(kFaceUv.x * 2.0 - 1.0, 1.0 - kFaceUv.y * 2.0);
  float kSoft = max(length(vec2(dFdx(kAt.x), dFdy(kAt.x))), length(vec2(dFdx(kAt.y), dFdy(kAt.y))));
  vec2 kLooked = kAt - kFaceMove.yz;
  float kShape = min(kEye(kLooked, -1.0, kEyeMore.z), kEye(kLooked, 1.0, kEyeMore.w));
#ifdef KERNEL_LASHES
  vec2 kHalf = kAt - kFaceMove.yz * 0.6;
  kShape = min(kShape, min(kLash(kHalf, -1.0, kEyeMore.z), kLash(kHalf, 1.0, kEyeMore.w)));
#endif
  if (kMouth.z > 0.002) { kShape = min(kShape, kLips(kAt - kFaceMove.yz * 0.35)); }
  // Z daleka krawędź się rozmywa, zamiast migotać.
  float kLit = clamp(0.5 - kShape / max(kSoft * 1.4, 0.0001), 0.0, 1.0);
  float kHalo = exp(-max(kShape, 0.0) * 26.0) * 0.045;
  finalEmissive += kFaceColour * kFaceMove.w * (kLit + kHalo);
}
`;

const RADIANS = Math.PI / 180;

export class FacePlugin extends MaterialPluginBase {
  /** Otwarcie oczu od mrugania, wspólne dla obu. */
  blink = 1;

  constructor(
    material: PBRMaterial,
    readonly shape: FaceShape,
    private readonly colour: readonly [number, number, number],
    private readonly hasLashes: boolean,
  ) {
    super(
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      material,
      'KernelFace',
      190,
      { KERNEL_FACE: false, KERNEL_LASHES: false },
      true,
      true,
    );
  }

  override getClassName(): string {
    return 'FacePlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefinesBeforeAttributes(defines: MaterialDefines): void {
    // Ekran nie ma tekstury, więc współrzędne trzeba zamówić samemu.
    defines['_needUVs'] = true;
    defines['KERNEL_FACE'] = true;
    defines['KERNEL_LASHES'] = this.hasLashes;
  }

  override getUniforms(): { externalUniforms: string[] } {
    return {
      externalUniforms: [
        'kEyeSize',
        'kEyeLid',
        'kEyeMore',
        'kMouth',
        'kFaceMove',
        'kFaceColour',
      ],
    };
  }

  override bindForSubMesh(
    _buffer: UniformBuffer,
    _scene: Scene,
    _engine: AbstractEngine,
    { effect }: SubMesh,
  ): void {
    if (effect === null) {
      return;
    }
    const f = this.shape;
    effect.setFloat4('kEyeSize', f.eyeX, f.eyeY, f.eyeWidth, f.eyeHeight);
    effect.setFloat4('kEyeLid', f.tilt * RADIANS, f.lid, f.slant * RADIANS, f.squint);
    effect.setFloat4(
      'kEyeMore',
      f.round,
      f.raise,
      f.openLeft * this.blink,
      f.openRight * this.blink,
    );
    effect.setFloat4('kMouth', f.mouthX, f.mouthY, f.mouthWidth, f.smile);
    effect.setFloat4('kFaceMove', f.mouthOpen, f.gazeX, f.gazeY, f.glow);
    effect.setFloat3('kFaceColour', ...this.colour);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec2 kFaceUv;',
        CUSTOM_VERTEX_MAIN_END: 'kFaceUv = uv;',
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: DEFINITIONS,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: DRAW,
    };
  }
}
