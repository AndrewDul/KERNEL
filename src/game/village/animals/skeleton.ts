/** Drzewo części jednego gatunku z zwierzeta.json. Rodzic zawsze stoi na liście przed dzieckiem. */
export type Tree = Readonly<Record<string, { parent: string | null; pivot: readonly [number, number, number] }>>;

/** Kąty jednej części: pochylenie (dodatnie w dół od przodu), skręt i przechył. */
export interface Turn {
  x: number;
  y: number;
  z: number;
  /** Mnożnik wielkości części. Świetlik tak rozświetla odwłok. */
  size: number;
}

/** Macierz 4 na 4 w zapisie wierszowym silnika. */
const CELL = 16;

/** Szkielet bez silnika graficznego: liczy macierze części z kątów i położenia zwierzęcia. */
export class Skeleton {
  readonly names: readonly string[];
  readonly #parents: Int16Array;
  readonly #pivots: Float32Array;
  readonly #index: ReadonlyMap<string, number>;

  constructor(tree: Tree) {
    this.names = Object.keys(tree);
    this.#index = new Map(this.names.map((name, index) => [name, index]));
    this.#parents = Int16Array.from(this.names, (name) => this.#index.get(tree[name]?.parent ?? '') ?? -1);
    this.#pivots = Float32Array.from(this.names.flatMap((name) => [...(tree[name]?.pivot ?? [0, 0, 0])]));
    this.#parents.forEach((parent, index) => {
      if (parent >= index) {
        throw new Error(`Część ${String(this.names[index])} stoi przed swoim rodzicem.`);
      }
    });
  }

  indexOf(name: string): number {
    const index = this.#index.get(name);
    if (index === undefined) {
      throw new Error(`Zwierzę nie ma części ${name}.`);
    }
    return index;
  }

  pivot(name: string): readonly [number, number, number] {
    const from = this.indexOf(name) * 3;
    return [this.#pivots[from] ?? 0, this.#pivots[from + 1] ?? 0, this.#pivots[from + 2] ?? 0];
  }

  has(name: string): boolean {
    return this.#index.has(name);
  }

  newPose(): Turn[] {
    return this.names.map(() => ({ x: 0, y: 0, z: 0, size: 1 }));
  }

  /** Wypełnia `out` macierzami wszystkich części po kolei. */
  solve(pose: readonly Turn[], root: Root, out: Float32Array): void {
    const base = ROOT;
    turnTo(base, 0, root.pitch, root.yaw, root.roll, root.size);
    base[12] = root.x;
    base[13] = root.y;
    base[14] = root.z;
    for (let i = 0; i < this.names.length; i++) {
      const parent = this.#parents[i] ?? -1;
      const turn = pose[i];
      if (turn === undefined) {
        continue;
      }
      const at = i * CELL;
      const from = parent < 0 ? base : out;
      const up = parent < 0 ? 0 : parent * CELL;
      const px = (this.#pivots[i * 3] ?? 0) - (parent < 0 ? 0 : (this.#pivots[parent * 3] ?? 0));
      const py = (this.#pivots[i * 3 + 1] ?? 0) - (parent < 0 ? 0 : (this.#pivots[parent * 3 + 1] ?? 0));
      const pz = (this.#pivots[i * 3 + 2] ?? 0) - (parent < 0 ? 0 : (this.#pivots[parent * 3 + 2] ?? 0));
      turnTo(LOCAL, 0, turn.x, turn.y, turn.z, turn.size);
      for (let row = 0; row < 3; row++) {
        const [a = 0, b = 0, c = 0] = [LOCAL[row * 4], LOCAL[row * 4 + 1], LOCAL[row * 4 + 2]];
        for (let k = 0; k < 3; k++) {
          out[at + row * 4 + k] = a * (from[up + k] ?? 0) + b * (from[up + 4 + k] ?? 0) + c * (from[up + 8 + k] ?? 0);
        }
        out[at + row * 4 + 3] = 0;
      }
      for (let k = 0; k < 3; k++) {
        out[at + 12 + k] = px * (from[up + k] ?? 0) + py * (from[up + 4 + k] ?? 0) + pz * (from[up + 8 + k] ?? 0) + (from[up + 12 + k] ?? 0);
      }
      out[at + 15] = 1;
    }
  }
}

export interface Root {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  size: number;
}

const ROOT = new Float32Array(CELL);
const LOCAL = new Float32Array(CELL);

/** Obrót: najpierw przechył, potem pochylenie, na końcu skręt. Ta sama kolejność co w silniku. */
function turnTo(out: Float32Array, at: number, pitch: number, yaw: number, roll: number, size: number): void {
  const [cx, sx] = [Math.cos(pitch), Math.sin(pitch)];
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const [cz, sz] = [Math.cos(roll), Math.sin(roll)];
  const put = (row: number, x: number, y: number, z: number): void => {
    // Pochylenie wokół X, a potem skręt wokół Y.
    const py = y * cx - z * sx;
    const pz = y * sx + z * cx;
    out[at + row * 4] = (x * cy + pz * sy) * size;
    out[at + row * 4 + 1] = py * size;
    out[at + row * 4 + 2] = (-x * sy + pz * cy) * size;
  };
  put(0, cz, sz, 0);
  put(1, -sz, cz, 0);
  put(2, 0, 0, 1);
}

/** Noga z trzech członów: udo, goleń i stopa. Kąty liczą się z miejsca, w którym ma stać staw stopy. */
export class Leg {
  readonly #parts: readonly [number, number, number];
  readonly #hip: readonly [number, number];
  readonly #upper: number;
  readonly #lower: number;
  /** Spoczynkowe kierunki członów i strona, w którą zgina się kolano. */
  readonly #bind: readonly [number, number, number];
  /** Spoczynkowe miejsce kostki względem środka zwierzęcia: wysokość i przód. */
  readonly ankle: readonly [number, number];
  readonly side: number;
  readonly #centre: readonly [number, number];

  constructor(skeleton: Skeleton, tag: string) {
    this.#parts = [skeleton.indexOf(`udo_${tag}`), skeleton.indexOf(`golen_${tag}`), skeleton.indexOf(`stopa_${tag}`)];
    const [x, hy, hz] = skeleton.pivot(`udo_${tag}`);
    const [, ky, kz] = skeleton.pivot(`golen_${tag}`);
    const [, ay, az] = skeleton.pivot(`stopa_${tag}`);
    this.side = Math.sign(x);
    const [, cy, cz] = skeleton.pivot(skeleton.names[0] ?? '');
    this.#centre = [cy, cz];
    this.#hip = [hy, hz];
    this.ankle = [ay, az];
    this.#upper = Math.hypot(ky - hy, kz - hz);
    this.#lower = Math.hypot(ay - ky, az - kz);
    const first = Math.atan2(kz - hz, ky - hy);
    const second = Math.atan2(az - kz, ay - ky);
    const line = Math.atan2(az - hz, ay - hy);
    this.#bind = [first, second, Math.sign(wrap(first - line)) || 1];
  }

  /** Najdalszy zasięg nogi. */
  get length(): number {
    return this.#upper + this.#lower;
  }

  /**
   * Stawia kostkę w miejscu przesuniętym o `up` i `ahead` od spoczynkowego. `tilt` to nachylenie stopy,
   * a `lean` pochylenie tułowia, które noga wyrównuje, żeby stopa została na ziemi.
   */
  reach(pose: Turn[], up: number, ahead: number, tilt = 0, lean = 0): void {
    const [cy, cz] = this.#centre;
    const dy = this.ankle[0] + up - cy;
    const dz = this.ankle[1] + ahead - cz;
    const y = cy + dy * Math.cos(lean) + dz * Math.sin(lean) - this.#hip[0];
    const z = cz - dy * Math.sin(lean) + dz * Math.cos(lean) - this.#hip[1];
    const far = Math.min(this.length * 0.9995, Math.max(Math.abs(this.#upper - this.#lower) * 1.05 + 1e-4, Math.hypot(y, z)));
    const line = Math.atan2(z, y);
    const cos = (this.#upper ** 2 + far ** 2 - this.#lower ** 2) / (2 * this.#upper * far);
    const [first0, second0, bend] = this.#bind;
    const first = line + bend * Math.acos(Math.max(-1, Math.min(1, cos)));
    const ky = Math.cos(first) * this.#upper;
    const kz = Math.sin(first) * this.#upper;
    const second = Math.atan2(Math.sin(line) * far - kz, Math.cos(line) * far - ky);
    const upper = wrap(first - first0);
    const lower = wrap(second - second0) - upper;
    const [a, b, c] = this.#parts;
    set(pose[a], upper);
    set(pose[b], lower);
    set(pose[c], tilt - upper - lower - lean);
  }

  get hip(): readonly [number, number] {
    return this.#hip;
  }
}

const set = (turn: Turn | undefined, x: number): void => {
  if (turn !== undefined) {
    turn.x = x;
  }
};

export const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Rytm nóg: przesunięcia faz oraz część kroku, w której stopa stoi. */
export interface Rhythm {
  phases: readonly number[];
  duty: number;
}

export const WALK4: Rhythm = { phases: [0.25, 0.75, 0, 0.5], duty: 0.66 };
export const TROT: Rhythm = { phases: [0, 0.5, 0.5, 0], duty: 0.5 };
/** Galop: tylna, para po przekątnej, przednia i chwila lotu. */
export const GALLOP: Rhythm = { phases: [0.62, 0.45, 0, 0.14], duty: 0.3 };
export const BIPED: Rhythm = { phases: [0, 0.5], duty: 0.62 };

/**
 * Miejsce stopy w danej chwili kroku. W podporze cofa się dokładnie tak szybko, jak ciało idzie do
 * przodu, więc stopa nie ślizga się po ziemi.
 */
export function footAt(phase: number, duty: number, stride: number, lift: number): { up: number; ahead: number; isDown: boolean } {
  const p = phase - Math.floor(phase);
  const stance = stride * duty;
  if (p < duty) {
    return { up: 0, ahead: stance * (0.5 - p / duty), isDown: true };
  }
  const q = (p - duty) / (1 - duty);
  const swing = q * q * (3 - 2 * q);
  return { up: lift * Math.sin(Math.PI * q), ahead: stance * (swing - 0.5), isDown: false };
}
