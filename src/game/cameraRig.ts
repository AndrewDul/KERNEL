import { Camera } from '@babylonjs/core/Cameras/camera.js';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { RUN_SPEED, WALK_SPEED, type Vec2 } from './movement.js';
import { ELEVATION_SIN, type ViewArea } from './view.js';

/**
 * Wysokość kadru w metrach. Na starcie Pix (około 1,8 m) zajmuje mniej więcej 14% wysokości
 * ekranu. Najbliżej widać go z bliska przy biurku, najdalej pół mapy.
 */
export const ZOOM = { closest: 4, start: 12.5, farthest: 34 } as const;
/** Największa szerokość kadru w metrach według wytycznych paczki mapy. */
const WIDEST = 62;

/** Zasięg geometrii świata, poza który kadr nie może wyjść. */
export interface WorldBounds {
  /** Połowa boku całej geometrii, pomniejszona o margines bezpieczeństwa. */
  limit: number;
  /** Najniższa powierzchnia świata. Na niej kadr sięga najdalej. */
  floor: number;
}

const BIN_BOUNDS: WorldBounds = { limit: 124.5 - 1, floor: -3 };

const DISTANCE = 170;
/** Głębokość widzenia kamery w metrach. */
export const DEPTH_RANGE = DISTANCE * 2 - 1;
const FOLLOW_RATE = 7;
const ZOOM_RATE = 9;
const FRAME_RATE = 3;
/** O jaką część kadru ujęcie unosi się nad okno rozmowy w poziomie i w pionie. */
const SHOT_LIFT = { wide: 0.17, tall: 0.27 };

/**
 * Wyprzedzanie ruchu: o jaką część szerokości i wysokości ekranu kadr przesuwa się w stronę,
 * w którą idzie Pix. Przy marszu 10%, przy biegu 15%.
 */
export const LOOK_AHEAD = { walk: 0.1, run: 0.15 } as const;
/** Tempo wygładzania: ruszanie jest trochę szybsze od powrotu do środka po zatrzymaniu. */
const LEAD_RATE = { start: 1.2, settle: 1.0 } as const;
/** Poniżej tej prędkości w m/s kadr nie wyprzedza Pixa, więc drobne poprawki nic nie zmieniają. */
const LEAD_MIN_SPEED = 0.15;

/**
 * Docelowe wyprzedzenie kadru przy danej prędkości Pixa, jako część szerokości (`x`, w prawo)
 * i wysokości ekranu (`y`, w górę). Ruch rzutuje się na ekran tak jak widzi go kamera.
 */
export function leadFor(velocity: Vec2): Vec2 {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < LEAD_MIN_SPEED) {
    return { x: 0, z: 0 };
  }
  // Kierunek na ekranie: w prawo i w górę. Droga w głąb ekranu jest skrócona przez pochylenie.
  const right = (velocity.x - velocity.z) * Math.SQRT1_2;
  const up = -(velocity.x + velocity.z) * Math.SQRT1_2 * ELEVATION_SIN;
  const length = Math.hypot(right, up);
  const walk = Math.min(1, (speed - LEAD_MIN_SPEED) / (WALK_SPEED - LEAD_MIN_SPEED));
  const run = Math.max(0, Math.min(1, (speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
  const share = walk * (LOOK_AHEAD.walk + (LOOK_AHEAD.run - LOOK_AHEAD.walk) * run);
  return { x: (right / length) * share, z: (up / length) * share };
}

/** Największe przesunięcie kadru podczas wstrząsu jako część jego wysokości. */
const SHAKE_REACH = 0.028;

/** Przesunięcie kadru od −1 do 1. Suma nierównych fal wygląda jak drżenie, a nie jak huśtanie. */
export function shakeAt(time: number): { x: number; y: number } {
  return {
    x: 0.6 * Math.sin(time * 47) + 0.4 * Math.sin(time * 83 + 1.3),
    y: 0.55 * Math.sin(time * 59 + 2.1) + 0.45 * Math.sin(time * 97 + 0.4),
  };
}

/** Ujęcie scenki: środek i najmniejszy wymiar kadru w metrach. */
export interface Shot {
  center: Vector3;
  size: number;
}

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
export function clampToWorld(
  point: Vector3,
  height: number,
  aspect: number,
  bounds: WorldBounds = BIN_BOUNDS,
): Vector3 {
  const halfWidth = (height * aspect) / 2;
  const halfDepth = height / 2 / ELEVATION_SIN;
  const reach = (halfWidth + halfDepth) * Math.SQRT1_2;
  const room = Math.max(0, bounds.limit - reach);
  // Promień przez środek kadru dociera do najniższej powierzchni przesunięty o tę wartość.
  const drop = point.y - bounds.floor;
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
  readonly #bounds: WorldBounds;
  readonly #offset = new Vector3(1, 1, 1).normalize().scale(DISTANCE);
  #height: number;
  #wantedHeight: number = ZOOM.start;
  /** Ujęcie narzucone przez scenkę. Zoom gracza wraca po jej zakończeniu. */
  #shot: Shot | undefined;
  /** Bieżące, wygładzone wyprzedzenie ruchu jako część szerokości (x) i wysokości (z) kadru. */
  readonly lead = { x: 0, z: 0 };
  /** Wstrząs od 0 do 1. Rusza samą kamerą, więc cienie i odbicia zostają na miejscu. */
  shake = 0;
  #shakeTime = 0;

  constructor(scene: Scene, start: Vector3, aspect: number, bounds = BIN_BOUNDS) {
    this.#bounds = bounds;
    this.#height = clampZoom(ZOOM.start, aspect);
    this.focus = clampToWorld(start, this.#height, aspect, bounds);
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

  /** Płynnie wraca do odległości, z którą zaczyna się gra. */
  resetZoom(): void {
    this.#wantedHeight = ZOOM.start;
  }

  /** Na czas scenki przejmuje kadr. Undefined oddaje go graczowi. */
  frame(shot: Shot | undefined): void {
    this.#shot = shot;
  }

  /** `velocity` to prędkość Pixa w m/s, z której kadr wyprzedza ruch. */
  update(target: Vector3, dt: number, aspect: number, velocity: Vec2 = { x: 0, z: 0 }): void {
    const shot = this.#shot;
    // W pionie obiekt ma się zmieścić na szerokość, dlatego kadr jest wtedy wyższy.
    const wanted =
      shot === undefined
        ? clampZoom(this.#wantedHeight, aspect)
        : shot.size / Math.min(1, aspect);
    const rate = shot === undefined ? ZOOM_RATE : FRAME_RATE;
    this.#height += (wanted - this.#height) * (1 - Math.exp(-rate * dt));
    // Po obrocie telefonu dotychczasowa wysokość kadru może przekraczać nowy limit.
    this.#height = Math.min(farthestZoom(aspect), this.#height);
    this.#follow(shot === undefined ? leadFor(velocity) : { x: 0, z: 0 }, dt);
    // Dół ekranu zajmuje okno rozmowy, więc obiekt ujęcia staje powyżej środka.
    const goal =
      shot === undefined
        ? this.#ahead(target, aspect)
        : shot.center.subtractFromFloats(
            0,
            this.#height * (aspect < 1 ? SHOT_LIFT.tall : SHOT_LIFT.wide),
            0,
          );
    // Cel kamery zatrzymuje się na granicy, a kamera dochodzi do niego płynnie.
    Vector3.LerpToRef(
      this.focus,
      clampToWorld(goal, this.#height, aspect, this.#bounds),
      1 - Math.exp(-FOLLOW_RATE * dt),
      this.focus,
    );
    // Oddalanie zmniejsza dozwolony obszar, dlatego granica obowiązuje też po wygładzeniu.
    this.focus.copyFrom(clampToWorld(this.focus, this.#height, aspect, this.#bounds));
    this.#shakeTime += dt;
    this.#apply(aspect);
  }

  /**
   * Wygładza wyprzedzenie niezależnie od liczby klatek. Wygładza się cały wektor, więc zmiana
   * kierunku przesuwa kadr łukiem, bez skoku, a krótkie zakręty trasy prawie go nie ruszają.
   */
  #follow(wanted: Vec2, dt: number): void {
    const isMoving = wanted.x !== 0 || wanted.z !== 0;
    const share = 1 - Math.exp(-(isMoving ? LEAD_RATE.start : LEAD_RATE.settle) * dt);
    this.lead.x += (wanted.x - this.lead.x) * share;
    this.lead.z += (wanted.z - this.lead.z) * share;
  }

  /** Punkt, który ma być w środku kadru: przed Pixem w stronę ruchu. */
  #ahead(target: Vector3, aspect: number): Vector3 {
    const right = this.lead.x * this.#height * aspect;
    // Przesunięcie w górę ekranu odpowiada dłuższej drodze po podłodze.
    const up = (this.lead.z * this.#height) / ELEVATION_SIN;
    return target.add(
      new Vector3((right - up) * Math.SQRT1_2, 0, (-right - up) * Math.SQRT1_2),
    );
  }

  #apply(aspect: number): void {
    this.focus.addToRef(this.#offset, this.camera.position);
    if (this.shake > 0) {
      const { x, y } = shakeAt(this.#shakeTime);
      const right = x * this.shake * this.#height * SHAKE_REACH * Math.SQRT1_2;
      this.camera.position.addInPlaceFromFloats(
        right,
        y * this.shake * this.#height * SHAKE_REACH,
        -right,
      );
    }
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
