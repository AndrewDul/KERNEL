import type { Vec2 } from '../movement.js';
import type { Random } from '../random.js';

/** Zachowanie jednostki: patrol, sprawdzanie hałasu, pościg, szukanie po tropie, powrót i ogłuszenie. */
export type MedusaMode = 'patrol' | 'investigate' | 'chase' | 'search' | 'return' | 'stunned' | 'lured';

/** Ustawienia pościgu. Metry, sekundy i radiany. Wartości robocze do strojenia. */
export const PURSUIT = {
  /** W locie jednostka widzi Pixa przed sobą w takim stożku. Skan działa dookoła jak dotąd. */
  sight: 9.5,
  sightAngle: 0.7,
  /** Raz zauważonego Pixa widzi z większej odległości, także z boku. */
  keepSight: 13,
  /** Tyle trwa upewnienie się, zanim zacznie się pościg. */
  noticeTime: 0.7,
  /** Pościg jest wolniejszy od biegu (3,3 m/s), a szybszy od marszu (1,7 m/s). */
  chaseSpeed: 2.65,
  investigateSpeed: 1.9,
  searchSpeed: 1.55,
  /** Z tej odległości jednostka strzela, zamiast podlatywać bliżej. */
  standOff: 4.6,
  /** Po takim czasie bez widoku Pixa pościg zmienia się w szukanie. */
  loseTime: 2.2,
  /** Najdłuższe szukanie i czas zawisu nad jednym miejscem. */
  searchTime: 16,
  lookTime: 2.6,
  /** Trop starszy niż tyle sekund nic już nie mówi. */
  trailTime: 9,
  /** Zasięg alarmu, liczba pomocników i chwila, w której przylatują posiłki z daleka. */
  alarmRange: 30,
  helpers: 2,
  reinforceAfter: 7,
  /** Jednostki trzymają od siebie ten odstęp, więc nie zbierają się w jednym punkcie. */
  spacing: 5,
  /** Wejścia do jaskiń zostają wolne w takim promieniu. */
  exitClear: 7,
} as const;

/** Ostatnie potwierdzone miejsce Pixa. Nigdy nie zawiera jego położenia za ścianą. */
export interface Clue extends Vec2 {
  /** Kierunek ruchu w chwili utraty widoku, w m/s. */
  vx: number;
  vz: number;
  age: number;
}

export interface Sighting extends Vec2 {
  vx: number;
  vz: number;
  distance: number;
}

export interface Senses {
  x: number;
  z: number;
  /** Widoczny Pix. Undefined, gdy coś go zasłania albo jest za daleko. */
  seen: Sighting | undefined;
  /** Jednostka doleciała do celu poprzedniego rozkazu. */
  hasArrived: boolean;
}

/** Dokąd i jak szybko lecieć. Bez rozkazu jednostka krąży po swojej trasie. */
export interface Order extends Vec2 {
  speed: number;
}

export type MedusaEvent = 'notice' | 'alarm' | 'lost' | 'calm' | 'recovered';

/** Decyzje jednej MEDUSY. Same reguły, bez sceny, więc da się je sprawdzić w testach. */
export class MedusaBrain {
  mode: MedusaMode = 'patrol';
  clue: Clue | undefined;
  /** Upewnianie się od 0 do 1, zanim zacznie się pościg. */
  notice = 0;
  /** Sekundy bieżącego pościgu. Długi pościg wzywa posiłki z daleka. */
  chaseAge = 0;
  readonly #random: Random;
  /** Skrzydłowy odlatuje od tropu w bok, więc odcina drogę zamiast lecieć za pierwszym. */
  #flank = 0;
  #unseen = 0;
  #left = 0;
  #wait = 0;
  #places: Vec2[] = [];
  #stun = 0;
  #events: MedusaEvent[] = [];

  constructor(random: Random) {
    this.#random = random;
  }

  /** Zdarzenia z ostatniej klatki. Odczyt je zabiera. */
  takeEvents(): MedusaEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }

  get isStunned(): boolean {
    return this.mode === 'stunned';
  }

  /** Sekundy do odzyskania sprawności. */
  get stunLeft(): number {
    return this.#stun;
  }

  get isHunting(): boolean {
    return this.mode === 'chase';
  }

  stun(seconds: number): void {
    this.#stun = Math.max(this.#stun, seconds);
    this.mode = 'stunned';
    this.source = undefined;
    this.notice = 0;
    this.chaseAge = 0;
    this.clue = undefined;
    this.#places = [];
  }

  /** Hałas. Ścigająca jednostka go pomija, bo ma pewniejszy trop. */
  hear(at: Vec2): boolean {
    if (this.mode === 'chase' || this.mode === 'stunned' || this.mode === 'lured') {
      return false;
    }
    this.mode = 'investigate';
    this.#left = PURSUIT.searchTime;
    this.#wait = 0;
    // Jednostka sprawdza okolicę hałasu, a nie idealny punkt, w którym powstał.
    const angle = this.#random() * 2 * Math.PI;
    this.#places = [
      { x: at.x + Math.sin(angle) * 0.8, z: at.z + Math.cos(angle) * 0.8 },
      { x: at.x - Math.sin(angle) * 3.5, z: at.z - Math.cos(angle) * 3.5 },
    ];
    return true;
  }

  /** Źródło dźwięku, do którego jednostka leci mimo pościgu. */
  source: { id: string; x: number; z: number; delay: number; speed: number } | undefined;
  #wasChasing = false;
  /** Chwila po zniszczeniu źródła, w której jednostka jeszcze nikogo nie zauważa. */
  #dazzled = 0;

  /** Głośne radio: jednostka zawraca, leci do niego i strzela, dopóki gra. */
  lure(id: string, at: Vec2, delay: number, speed: number): boolean {
    if (this.mode === 'stunned' || this.source !== undefined) {
      return false;
    }
    this.source = { id, x: at.x, z: at.z, delay, speed };
    return true;
  }

  /** Cisza. Po pościgu jednostka szuka Pixa według ostatniego tropu, a inaczej wraca na trasę. */
  unlure(id: string): void {
    if (this.source?.id !== id) {
      return;
    }
    this.source = undefined;
    if (this.mode !== 'lured') {
      return;
    }
    this.#dazzled = 2.5;
    if (this.#wasChasing && this.clue !== undefined) {
      this.#beginSearch();
    } else {
      this.mode = 'return';
      this.clue = undefined;
    }
  }

  /** Alarm od sąsiada: ostatnie potwierdzone miejsce i kierunek, nic więcej. */
  tell(clue: Clue, flank: number): boolean {
    if (this.mode === 'chase' || this.mode === 'stunned' || this.mode === 'lured') {
      return false;
    }
    this.clue = { ...clue };
    this.#flank = flank;
    this.#beginSearch();
    return true;
  }

  update(dt: number, { x, z, seen, hasArrived }: Senses): Order | undefined {
    if (this.mode === 'stunned') {
      this.#stun -= dt;
      if (this.#stun > 0) {
        return undefined;
      }
      this.#stun = 0;
      this.mode = 'return';
      this.#events.push('recovered');
    }
    if (this.clue !== undefined) {
      this.clue.age += dt;
    }
    const { source } = this;
    if (source !== undefined) {
      source.delay -= dt;
      if (this.mode !== 'lured' && source.delay <= 0) {
        this.#wasChasing = this.mode === 'chase' || (this.mode === 'search' && this.clue !== undefined);
        this.mode = 'lured';
        this.notice = 0;
      }
      if (this.mode === 'lured') {
        return this.#attack(source, { x, z });
      }
    }
    this.#dazzled -= dt;
    if (seen !== undefined && this.#dazzled <= 0) {
      this.#see(dt, seen);
    } else {
      this.notice = Math.max(0, this.notice - dt / (PURSUIT.noticeTime * 2));
    }
    switch (this.mode) {
      case 'chase':
        return this.#chase(dt, { x, z }, seen);
      case 'investigate':
      case 'search':
        return this.#lookAround(dt, hasArrived);
      default:
        return undefined;
    }
  }

  #see(dt: number, { x, z, vx, vz, distance }: Sighting): void {
    // Z bliska i podczas szukania jednostka upewnia się szybciej.
    const isSuspicious = this.mode === 'search' || this.mode === 'investigate';
    const pace = (distance < 4 ? 2 : 1) * (isSuspicious ? 1.8 : 1);
    this.notice = Math.min(1, this.notice + (dt * pace) / PURSUIT.noticeTime);
    if (this.mode === 'chase') {
      this.clue = { x, z, vx, vz, age: 0 };
      this.#unseen = 0;
      return;
    }
    if (this.notice >= 1) {
      this.clue = { x, z, vx, vz, age: 0 };
      this.mode = 'chase';
      this.chaseAge = 0;
      this.#unseen = 0;
      this.#events.push('notice');
    }
  }

  #attack(source: Vec2 & { speed: number }, self: Vec2): Order {
    const dx = self.x - source.x;
    const dz = self.z - source.z;
    const distance = Math.max(0.01, Math.hypot(dx, dz));
    if (distance <= PURSUIT.standOff) {
      return { x: self.x, z: self.z, speed: 0 };
    }
    const share = (PURSUIT.standOff - 0.6) / distance;
    return { x: source.x + dx * share, z: source.z + dz * share, speed: source.speed };
  }

  #chase(dt: number, self: Vec2, seen: Sighting | undefined): Order | undefined {
    const { clue } = this;
    this.chaseAge += dt;
    if (clue === undefined) {
      this.#beginSearch();
      return undefined;
    }
    if (seen === undefined) {
      this.#unseen += dt;
      if (this.#unseen > PURSUIT.loseTime) {
        this.#events.push('lost');
        this.#beginSearch();
        return this.#places[0] === undefined ? undefined : { ...this.#places[0], speed: PURSUIT.searchSpeed };
      }
      // Leci tam, gdzie Pix zniknął, bez wiedzy o tym, gdzie jest teraz.
      return { x: clue.x, z: clue.z, speed: PURSUIT.chaseSpeed };
    }
    const dx = self.x - clue.x;
    const dz = self.z - clue.z;
    const distance = Math.max(0.01, Math.hypot(dx, dz));
    if (distance <= PURSUIT.standOff) {
      return { x: self.x, z: self.z, speed: 0 };
    }
    const share = PURSUIT.standOff / distance;
    return { x: clue.x + dx * share, z: clue.z + dz * share, speed: PURSUIT.chaseSpeed };
  }

  /** Układa listę miejsc do sprawdzenia: dalsza droga ucieczki, boki i miejsce utraty. */
  #beginSearch(): void {
    const { clue } = this;
    this.mode = 'search';
    this.#left = PURSUIT.searchTime;
    this.#wait = 0;
    this.chaseAge = 0;
    if (clue === undefined || clue.age > PURSUIT.trailTime) {
      this.#places = [];
      return;
    }
    const speed = Math.hypot(clue.vx, clue.vz);
    const heading = speed > 0.3 ? Math.atan2(clue.vx, clue.vz) : this.#random() * 2 * Math.PI;
    const at = (turn: number, reach: number): Vec2 => ({
      x: clue.x + Math.sin(heading + turn) * reach,
      z: clue.z + Math.cos(heading + turn) * reach,
    });
    const side = this.#flank === 0 ? (this.#random() < 0.5 ? 1 : -1) : Math.sign(this.#flank);
    this.#places =
      this.#flank === 0
        ? [at(0, 4.5), at(side * 0.8, 8), at(-side * 1.2, 6), at(side * 2.4, 4)]
        : [at(this.#flank, 9), at(this.#flank * 0.5, 12), at(this.#flank * 1.6, 7)];
    this.#flank = 0;
  }

  #lookAround(dt: number, hasArrived: boolean): Order | undefined {
    this.#left -= dt;
    const [place] = this.#places;
    if (this.#left <= 0 || place === undefined) {
      this.mode = 'return';
      this.clue = undefined;
      this.#places = [];
      this.#events.push('calm');
      return undefined;
    }
    if (hasArrived) {
      this.#wait += dt;
      if (this.#wait > PURSUIT.lookTime) {
        this.#wait = 0;
        this.#places.shift();
      }
    }
    return {
      ...place,
      speed: this.mode === 'investigate' ? PURSUIT.investigateSpeed : PURSUIT.searchSpeed,
    };
  }

  /** Jednostka wróciła na swoją trasę. */
  settle(): void {
    if (this.mode === 'return') {
      this.mode = 'patrol';
    }
  }
}

/** Czy Pix jest w polu widzenia lecącej jednostki. Ścigająca widzi dalej i dookoła. */
export function isInSight(
  self: Vec2 & { yaw: number },
  target: Vec2,
  mode: MedusaMode,
  isScanning: boolean,
  scanRange: number,
): boolean {
  const dx = target.x - self.x;
  const dz = target.z - self.z;
  const distance = Math.hypot(dx, dz);
  if (mode === 'stunned' || mode === 'lured') {
    return false;
  }
  if (mode === 'chase') {
    return distance <= PURSUIT.keepSight;
  }
  if (isScanning && distance <= scanRange) {
    return true;
  }
  const angle = Math.abs(
    Math.atan2(Math.sin(Math.atan2(dx, dz) - self.yaw), Math.cos(Math.atan2(dx, dz) - self.yaw)),
  );
  return distance <= PURSUIT.sight && angle <= PURSUIT.sightAngle;
}

/** Wybiera pomocników do alarmu: najbliższe wolne jednostki, każda z własnym kierunkiem. */
export function chooseHelpers(
  units: readonly (Vec2 & { mode: MedusaMode })[],
  caller: number,
  clue: Vec2,
  isLong: boolean,
): { index: number; flank: number }[] {
  const hunters = units.filter(({ mode }) => mode === 'chase').length;
  const room = PURSUIT.helpers + (isLong ? 1 : 0) + 1 - hunters;
  return units
    .map((unit, index) => ({ index, unit, distance: Math.hypot(unit.x - clue.x, unit.z - clue.z) }))
    .filter(
      ({ index, unit, distance }) =>
        index !== caller &&
        ['patrol', 'return', 'investigate'].includes(unit.mode) &&
        (isLong || distance <= PURSUIT.alarmRange),
    )
    .sort((a, b) => a.distance - b.distance)
    .slice(0, Math.max(0, room))
    .map(({ index }, order) => ({ index, flank: order % 2 === 0 ? 0.9 : -0.9 }));
}

/** Odsuwa cel od wejść do jaskiń, żeby jednostka nie zawisła nad jedyną drogą wyjścia. */
export function keepExitsClear(target: Vec2, exits: readonly Vec2[]): Vec2 {
  for (const exit of exits) {
    const dx = target.x - exit.x;
    const dz = target.z - exit.z;
    const distance = Math.hypot(dx, dz);
    if (distance < PURSUIT.exitClear) {
      const share = PURSUIT.exitClear / Math.max(0.1, distance);
      return distance < 0.1
        ? { x: exit.x + PURSUIT.exitClear, z: exit.z }
        : { x: exit.x + dx * share, z: exit.z + dz * share };
    }
  }
  return target;
}
