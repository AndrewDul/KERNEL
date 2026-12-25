import type { SoundCue } from '../audioEvents.js';
import { createRandom } from '../random.js';
import { DIFFICULTIES, GAME_IDS, INK, STEP, type ArcadeGame, type CreateGame, type Difficulty, type GameId } from './arcadeGame.js';
import { createByteJumper } from './byteJumper.js';
import { createCacheRunner } from './cacheRunner.js';
import { createCosmicShip } from './cosmicShip.js';
import type { Pad } from './pad.js';
import { sprite, WIDTH, type Raster } from './raster.js';
import type { RecordStore } from './records.js';

const CREATE: Readonly<Record<GameId, CreateGame>> = {
  byteJumper: createByteJumper,
  cacheRunner: createCacheRunner,
  cosmicShip: createCosmicShip,
};
const NAMES: Readonly<Record<GameId, string>> = {
  byteJumper: 'BYTE JUMPER',
  cacheRunner: 'CACHE RUNNER',
  cosmicShip: 'COSMIC SHIP',
};
const TINTS: Readonly<Record<GameId, string>> = { byteJumper: INK.cyan, cacheRunner: INK.amber, cosmicShip: INK.pink };
const ICONS = {
  byteJumper: sprite('..wwwwww..', '.wwwwwwww.', '.wkkwwkkw.', '.wkkwwkkw.', '.wwwwwwww.', '.wwkkkkww.', '.wwwwwwww.', '..ww..ww..', '..ww..ww..', '.www..www.'),
  cacheRunner: sprite('wwwwwwwwww', 'w........w', 'w.wwww.w.w', 'w.w....w.w', 'w.w.ww.w.w', 'w.w..w.w.w', 'w.wwww.w.w', 'w........w', 'www.wwwwww', '...w......'),
  cosmicShip: sprite('....ww....', '....ww....', '...wwww...', '...wkkw...', '..wwkkww..', '..wwwwww..', '.wwwwwwww.', 'wwwwwwwwww', 'ww.wwww.ww', 'w...ww...w'),
} as const;

/** Napisy na kineskopie. Gra podaje je w bieżącym języku. */
export type ArcadeTextKey =
  | 'choose' | 'record' | 'none' | 'easy' | 'normal' | 'hard' | 'help.byteJumper' | 'help.cacheRunner' | 'help.cosmicShip'
  | 'start' | 'back' | 'leave' | 'pause' | 'resume' | 'restart' | 'menu' | 'won' | 'lost' | 'score' | 'newRecord' | 'again';

export interface MachineOptions {
  text: (key: ArcadeTextKey) => string;
  records: RecordStore;
  sound: (name: SoundCue) => void;
  seed: () => number;
  /** Gracz odchodzi od automatu z głównego menu. */
  onLeave: () => void;
}

export type MachineScreen = 'boot' | 'menu' | 'setup' | 'play' | 'pause' | 'over';

/** Program automatu: menu, wybór trudności z instrukcją, gra, pauza i wynik. */
export class ArcadeMachine {
  screen: MachineScreen = 'boot';
  game: ArcadeGame | undefined;
  chosen: GameId = 'byteJumper';
  difficulty: Difficulty = 'normal';
  readonly #options: MachineOptions;
  #cursor = 0;
  #time = 0;
  #sinceScreen = 0;
  #rest = 0;
  #isRecord = false;

  constructor(options: MachineOptions) {
    this.#options = options;
  }

  #show(screen: MachineScreen): void {
    this.screen = screen;
    this.#sinceScreen = 0;
    this.#cursor = 0;
  }

  /** Czas idzie stałymi krokami. Długa przerwa, na przykład zmiana karty, niczego nie przyspiesza. */
  update(dt: number, pad: Pad): void {
    this.#rest = Math.min(0.1, this.#rest + dt);
    while (this.#rest >= STEP) {
      this.#rest -= STEP;
      this.#step(pad);
      pad.settle();
    }
  }

  /** Pauza z zewnątrz: utrata fokusu albo obrót telefonu. */
  pause(): void {
    if (this.screen === 'play') {
      this.#show('pause');
    }
  }

  /** Escape albo przycisk wyjścia: krok wstecz, a z menu głównego odejście od automatu. */
  back(): void {
    if (this.screen === 'play') {
      this.#show('pause');
    } else if (this.screen === 'pause') {
      this.#show('play');
    } else if (this.screen === 'setup' || this.screen === 'over') {
      this.game = undefined;
      this.#show('menu');
      this.#cursor = GAME_IDS.indexOf(this.chosen);
    } else {
      this.#options.onLeave();
    }
  }

  #step(pad: Pad): void {
    this.#time += STEP;
    this.#sinceScreen += STEP;
    const isConfirm = pad.wasPressed('a') || pad.wasPressed('start');
    switch (this.screen) {
      case 'boot':
        if (this.#sinceScreen > 1.7 || (isConfirm && this.#sinceScreen > 0.4)) {
          this.#show('menu');
        }
        return;
      case 'menu': {
        this.#move(pad, GAME_IDS.length + 1);
        if (isConfirm) {
          const game = GAME_IDS[this.#cursor];
          if (game === undefined) {
            this.#options.onLeave();
            return;
          }
          this.chosen = game;
          this.#show('setup');
          this.#cursor = DIFFICULTIES.indexOf(this.difficulty);
        }
        return;
      }
      case 'setup':
        this.#move(pad, DIFFICULTIES.length, 'x');
        this.difficulty = DIFFICULTIES[this.#cursor] ?? 'normal';
        if (pad.wasPressed('b')) {
          this.back();
        } else if (isConfirm) {
          this.#begin();
        }
        return;
      case 'play':
        this.#play(pad);
        return;
      case 'pause':
        this.#move(pad, 3);
        if (isConfirm) {
          if (this.#cursor === 0) {
            this.#show('play');
          } else if (this.#cursor === 1) {
            this.#begin();
          } else {
            this.#toMenu();
          }
        }
        return;
      case 'over':
        this.#move(pad, 2);
        // Chwila przerwy, żeby strzał z końca gry nie wybrał niczego przypadkiem.
        if (isConfirm && this.#sinceScreen > 0.7) {
          if (this.#cursor === 0) {
            this.#begin();
          } else {
            this.#toMenu();
          }
        }
    }
  }

  #toMenu(): void {
    this.game = undefined;
    this.#show('menu');
    this.#cursor = GAME_IDS.indexOf(this.chosen);
  }

  #move(pad: Pad, count: number, axis: 'x' | 'y' = 'y'): void {
    const isNext = pad.wasPressed(axis === 'x' ? 'right' : 'down') || (axis === 'x' && pad.wasPressed('down'));
    const isBefore = pad.wasPressed(axis === 'x' ? 'left' : 'up') || (axis === 'x' && pad.wasPressed('up'));
    if (isNext !== isBefore) {
      this.#cursor = (this.#cursor + (isNext ? 1 : count - 1)) % count;
      this.#options.sound('arcade.jump');
    }
  }

  #begin(): void {
    const { sound, seed } = this.#options;
    this.game = CREATE[this.chosen]({ difficulty: this.difficulty, random: createRandom(seed()), sound });
    this.#show('play');
    sound('arcade.start');
  }

  #play(pad: Pad): void {
    const { game } = this;
    if (game === undefined || pad.wasPressed('start')) {
      this.#show(game === undefined ? 'menu' : 'pause');
      return;
    }
    game.step(pad);
    if (game.outcome !== 'playing') {
      const { records, sound } = this.#options;
      this.#isRecord = records.submit(this.chosen, this.difficulty, game.score);
      sound(game.outcome === 'won' ? 'arcade.win' : 'arcade.lose');
      this.#show('over');
    }
  }

  draw(raster: Raster): void {
    switch (this.screen) {
      case 'boot':
        this.#drawBoot(raster);
        return;
      case 'menu':
        this.#drawMenu(raster);
        return;
      case 'setup':
        this.#drawSetup(raster);
        return;
      default:
        this.game?.draw(raster);
        if (this.screen !== 'play') {
          this.#drawWindow(raster);
        }
    }
  }

  #backdrop(raster: Raster): void {
    raster.clear(INK.night);
    // Siatka płynie w dół, a nad nią świeci pas horyzontu.
    raster.rect(0, 0, WIDTH, 26, '#0d1230');
    for (let i = 0; i < 8; i++) {
      const y = 26 + ((i * 22 + this.#time * 11) % 170);
      raster.rect(0, y, WIDTH, 1, '#121a44');
    }
    for (let x = 0; x < WIDTH; x += 32) {
      raster.rect(x, 26, 1, 166, '#121a44');
    }
  }

  #drawBoot(raster: Raster): void {
    raster.clear('#02040a');
    const share = Math.min(1, this.#sinceScreen / 1.2);
    raster.centred('KERNEL ARCADE', WIDTH / 2, 74, INK.cyan, 3);
    raster.frame(58, 112, 140, 10, INK.line);
    raster.rect(60, 114, 136 * share, 6, INK.amber);
  }

  #drawMenu(raster: Raster): void {
    const { text, records } = this.#options;
    this.#backdrop(raster);
    raster.centred('KERNEL ARCADE', WIDTH / 2, 8, INK.white, 2);
    raster.centred(text('choose'), WIDTH / 2, 33, INK.grey);
    for (const [index, id] of GAME_IDS.entries()) {
      const y = 47 + index * 37;
      const isChosen = this.#cursor === index;
      raster.rect(14, y, 228, 33, isChosen ? '#1b2a66' : INK.deep);
      if (isChosen) {
        raster.frame(14, y, 228, 33, TINTS[id]);
      }
      raster.sprite(ICONS[id], 21, y + 6, { w: TINTS[id], k: INK.night }, false, 2);
      raster.text(NAMES[id], 50, y + 6, isChosen ? INK.white : INK.grey, 2);
      const best = Math.max(...DIFFICULTIES.map((difficulty) => records.get(id, difficulty)));
      raster.text(`${text('record')} ${best === 0 ? text('none') : String(best)}`, 50, y + 23, isChosen ? TINTS[id] : INK.shade);
    }
    const isLeaving = this.#cursor === GAME_IDS.length;
    raster.rect(74, 163, 108, 16, isLeaving ? '#1b2a66' : INK.deep);
    raster.centred(text('leave'), WIDTH / 2, 168, isLeaving ? INK.white : INK.grey, 1, 104);
  }

  #drawSetup(raster: Raster): void {
    const { text, records } = this.#options;
    const id = this.chosen;
    this.#backdrop(raster);
    raster.centred(NAMES[id], WIDTH / 2, 8, TINTS[id], 2);
    raster.paragraph(text(`help.${id}`), 14, 36, 230, INK.white);
    for (const [index, difficulty] of DIFFICULTIES.entries()) {
      const x = 12 + index * 79;
      const isChosen = this.#cursor === index;
      raster.rect(x, 112, 74, 40, isChosen ? '#1b2a66' : INK.deep);
      if (isChosen) {
        raster.frame(x, 112, 74, 40, TINTS[id]);
      }
      raster.centred(text(difficulty), x + 37, 119, isChosen ? INK.white : INK.grey, 1, 70);
      const best = records.get(id, difficulty);
      raster.centred(best === 0 ? text('none') : String(best), x + 37, 136, isChosen ? TINTS[id] : INK.shade, 1, 70);
    }
    if (this.#time % 1 < 0.7) {
      raster.centred(text('start'), WIDTH / 2, 164, INK.amber);
    }
    raster.centred(text('back'), WIDTH / 2, 179, INK.shade);
  }

  #drawWindow(raster: Raster): void {
    const { text } = this.#options;
    const isOver = this.screen === 'over';
    const hasWon = this.game?.outcome === 'won';
    raster.rect(0, 0, WIDTH, 192, '#02040a', 0.55);
    raster.rect(38, 36, 180, 124, INK.night);
    raster.frame(38, 36, 180, 124, isOver ? (hasWon ? INK.green : INK.red) : INK.cyan);
    raster.centred(
      isOver ? text(hasWon ? 'won' : 'lost') : text('pause'),
      WIDTH / 2, 46, isOver ? (hasWon ? INK.green : INK.red) : INK.cyan, 2, 170,
    );
    let y = 72;
    if (isOver) {
      raster.centred(`${text('score')} ${String(this.game?.score ?? 0)}`, WIDTH / 2, 72, INK.white, 1);
      if (this.#isRecord) {
        raster.centred(text('newRecord'), WIDTH / 2, 88, this.#time % 0.5 < 0.3 ? INK.amber : INK.white);
      }
      y = 108;
    }
    const rows: ArcadeTextKey[] = isOver ? ['again', 'menu'] : ['resume', 'restart', 'menu'];
    for (const [index, key] of rows.entries()) {
      const isChosen = this.#cursor === index;
      if (isChosen) {
        raster.rect(50, y + index * 22 - 5, 156, 17, '#1b2a66');
      }
      raster.centred(text(key), WIDTH / 2, y + index * 22, isChosen ? INK.white : INK.grey, 1, 150);
    }
  }
}
