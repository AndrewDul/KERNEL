/** Laser MEDUSY. Odległości są w metrach po podłodze, a czasy w sekundach. */
export interface LaserConfig {
  /** Skanująca jednostka wykrywa Pixa bliżej niż w tej odległości. */
  detectRange: number;
  /** Dalej Pix jest już bezpieczny. Zapas sprawia, że na granicy nic nie miga. */
  escapeRange: number;
  /** Czas od wykrycia do pierwszego strzału, w którym Pix może uciec. */
  aimTime: number;
  /** Przerwa między kolejnymi strzałami. */
  reloadTime: number;
  /** Po takim czasie bez widoku Pixa jednostka przestaje go szukać. */
  loseTime: number;
}

/** Decyduje, kiedy jedna MEDUSA namierza Pixa i strzela. Same reguły, bez sceny. */
export class MedusaHunter {
  readonly #config: LaserConfig;
  #isLocked = false;
  #untilShot = 0;
  #wait = 1;
  #unseen = 0;

  constructor(config: LaserConfig) {
    this.#config = config;
  }

  /** Jednostka namierza Pixa. */
  get isLocked(): boolean {
    return this.#isLocked;
  }

  /** Naładowanie lasera od 0 do 1. Przy 1 pada strzał. */
  get charge(): number {
    return this.#isLocked ? 1 - Math.max(0, this.#untilShot) / this.#wait : 0;
  }

  /**
   * `distance` to odległość widocznego Pixa albo undefined, gdy coś go zasłania. Wykryć go
   * może tylko jednostka, która skanuje. `reach` powiększa zasięg namierzania w pościgu.
   * Zwraca true w chwili strzału.
   */
  update(
    dt: number,
    distance: number | undefined,
    isScanning: boolean,
    reach: number = this.#config.detectRange,
  ): boolean {
    const { escapeRange, aimTime, reloadTime, loseTime } = this.#config;
    if (!this.#isLocked) {
      if (isScanning && distance !== undefined && distance <= reach) {
        this.#isLocked = true;
        this.#unseen = 0;
        this.#load(aimTime);
      }
      return false;
    }
    if (distance === undefined || distance > escapeRange) {
      this.#unseen += dt;
      // Poza zasięgiem Pix jest bezpieczny od razu, a za osłoną po krótkiej chwili.
      this.#isLocked = distance === undefined && this.#unseen < loseTime;
      return false;
    }
    this.#unseen = 0;
    this.#untilShot -= dt;
    if (this.#untilShot > 0) {
      return false;
    }
    this.#load(reloadTime);
    return true;
  }

  /** Ogłuszenie gasi celownik razem z rozpoczętym ładowaniem. */
  reset(): void {
    this.#isLocked = false;
    this.#untilShot = 0;
    this.#unseen = 0;
  }

  #load(seconds: number): void {
    this.#untilShot = seconds;
    this.#wait = seconds;
  }
}
