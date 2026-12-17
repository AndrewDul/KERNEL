import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ELEVATION_SIN, type ViewArea } from './view.js';

/** Wysokość kadru w metrach. */
export const ZOOM = { closest: 2.6, start: 8, farthest: 34 } as const;
/** Największa szerokość kadru w metrach według wytycznych paczki mapy. */
const WIDEST = 62;

/** Połowa boku całej geometrii świata, pomniejszona o margines bezpieczeństwa. */
const WORLD_LIMIT = 124.5 - 1;
/** Najniższa powierzchnia świata. Na niej kadr sięga najdalej. */
const WORLD_FLOOR = -3;

const DISTANCE = 170;
const FOLLOW_RATE = 7;
const ZOOM_RATE = 9;

/** Największa dozwolona wysokość kadru przy danych proporcjach obrazu. */
export function farthestZoom(aspect: number): number {
  return Math.max(ZOOM.closest, Math.min(ZOOM.farthest, WIDEST / aspect));
}

export function clampZoom(height: number, aspect: number): number {
  return Math.max(ZOOM.closest, Math.min(farthestZoom(aspect), height));
}

/**
 * Przesuwa środek kadru tak, żeby wszystkie cztery rogi obrazu trafiały w geometrię świata.
 *
 * Rogi rzutuje wzdłuż kierunku kamery na najniższą powierzchnię. Kadr jest tam obróconym
 * o 45° prostokątem, który sięga tak samo daleko wzdłuż osi X i Z.
 */
export function clampToWorld(point: Vector3, height: number, aspect: number): Vector3 {
  const halfWidth = (height * aspect) / 2;
  const halfDepth = height / 2 / ELEVATION_SIN;
  const reach = (halfWidth + halfDepth) * Math.SQRT1_2;
  const room = Math.max(0, WORLD_LIMIT - reach);
  // Promień przez środek kadru dociera do najniższej powierzchni przesunięty o tę wartość.
  const drop = point.y - WORLD_FLOOR;
  const clamp = (value: number): number => Math.max(-room, Math.min(room, value - drop)) + drop;
  return new Vector3(clamp(point.x), point.y, clamp(point.z));
}

/**
 * Prawdziwa kamera izometryczna: rzut ortogonalny, azymut 45°, pochylenie 35,26°.
 * Stoi po stronie +X i +Z, bo paczka mapy odsłania południowe i wschodnie ściany jaskiń.
 */
export class CameraRig {
  readonly camera: TargetCamera;
  readonly view: ViewArea;
  readonly focus: Vector3;
  readonly #offset = new Vector3(1, 1, 1).normalize().scale(DISTANCE);
  #height: number;
  #wantedHeight: number = ZOOM.start;

  constructor(scene: Scene, start: Vector3, aspect: number) {
    this.#height = clampZoom(ZOOM.start, aspect);
    this.focus = clampToWorld(start, this.#height, aspect);
    this.camera = new TargetCamera('isometric', this.focus.add(this.#offset), scene);
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.minZ = 1;
    this.camera.maxZ = DISTANCE * 2;
    this.camera.setTarget(this.focus);
    this.view = { x: 0, y: 0, z: 0, halfWidth: 1, halfHeight: 1 };
    this.#apply(aspect);
  }

  /** Wartość poniżej 1 przybliża, powyżej 1 oddala. */
  zoomBy(factor: number, aspect: number): void {
    this.#wantedHeight = clampZoom(this.#wantedHeight * factor, aspect);
  }

  update(target: Vector3, dt: number, aspect: number): void {
    const wanted = clampZoom(this.#wantedHeight, aspect);
    this.#height += (wanted - this.#height) * (1 - Math.exp(-ZOOM_RATE * dt));
    // Po obrocie telefonu dotychczasowa wysokość kadru może przekraczać nowy limit.
    this.#height = clampZoom(this.#height, aspect);
    // Cel kamery zatrzymuje się na granicy, a kamera dochodzi do niego płynnie.
    Vector3.LerpToRef(
      this.focus,
      clampToWorld(target, this.#height, aspect),
      1 - Math.exp(-FOLLOW_RATE * dt),
      this.focus,
    );
    // Oddalanie zmniejsza dozwolony obszar, dlatego granica obowiązuje też po wygładzeniu.
    this.focus.copyFrom(clampToWorld(this.focus, this.#height, aspect));
    this.#apply(aspect);
  }

  #apply(aspect: number): void {
    this.focus.addToRef(this.#offset, this.camera.position);
    const half = this.#height / 2;
    this.camera.orthoTop = half;
    this.camera.orthoBottom = -half;
    this.camera.orthoRight = half * aspect;
    this.camera.orthoLeft = -half * aspect;
    this.view.x = this.focus.x;
    this.view.y = this.focus.y;
    this.view.z = this.focus.z;
    this.view.halfWidth = half * aspect;
    this.view.halfHeight = half;
  }
}
