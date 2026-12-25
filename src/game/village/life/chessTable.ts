import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { say } from '../../../ui/villagePanel.js';
import { during, ease, type Script } from '../../animation/script.js';
import { facing, holdItem, reach, release, type Actor, type Grip, type ItemPose } from '../../home/gestures.js';
import type { Companion } from '../companion.js';
import { endingOf, fromFen, isCheck, keyOf, kingOf, legalMoves, newPosition, play as playMove, rookMove, takenAt, Thinker, toFen, type Move, type Position } from '../games/chess.js';
import { openGame, settle, STAKES, type Outcome } from '../games/stake.js';
import type { InteriorPlan } from '../interiors.js';
import type { Inn } from './inn.js';
import { Glow, onPlane } from './plane.js';
import type { Prop } from './props.js';
import { sitDown, standUp, type Chair } from './sitting.js';
import { look, type LifeWorld } from './world.js';

const SQUARE = 0.092;
/** Najwięcej milisekund na klatkę, które może zająć rywal. */
const THINK = 5;
const DEPTH = 3;

/** Szachy o Bits z Patchem. Bierki przestawiają dłonie, a partia leży w zapisie aż do rozliczenia. */
export class ChessTable {
  readonly #world: LifeWorld;
  readonly #plan: InteriorPlan;
  readonly #inn: Inn;
  readonly #mol: Companion;
  readonly #chair: Chair;
  readonly #lights: Glow[];
  #position: Position | undefined;
  #pieces = new Map<number, Prop>();
  #taken: Prop[] = [];
  #picked: number | undefined;
  #promotion: Move[] | undefined;
  #thinker: Thinker | undefined;
  #isMoving = false;
  #isOn = false;
  #asks = false;
  #cursor = 12;
  #result = '';

  /** Figury znikają razem z wnętrzem gospody. */
  readonly #set: TransformNode;

  constructor(world: LifeWorld, inn: Inn, mol: Companion) {
    this.#set = new TransformNode('figury', world.scene);
    this.#world = world;
    this.#inn = inn;
    this.#mol = mol;
    this.#plan = inn.interior.plan;
    const chair = inn.chairs.find(({ id }) => id === 'szachy/0');
    if (chair === undefined) {
      throw new Error('Przy szachownicy nie ma krzesła.');
    }
    this.#chair = chair;
    this.#lights = Array.from({ length: 30 }, (_, k) => new Glow(world.scene, k === 0 ? [1, 0.8, 0.25] : k === 1 ? [1, 0.2, 0.1] : [0.25, 0.9, 0.8], 0.5));
    const spot = chair.point(1.32);
    const at = this.#plan.find('table', 'szachy').at;
    const { x, y, z } = this.#plan.place(at);
    world.interactions.add({
      id: 'szachy zagraj', kind: 'other', subject: { id: 'szachy', name: 'object.chess' }, x, y, z, pickRadius: 0.8, reach: 2.4, approach: { x: spot.x, z: spot.z, yaw: chair.yaw },
      label: () => (world.stage.isBusy || !inn.interior.isShown ? undefined : world.life.chess === undefined ? 'prompt.playGame' : 'chess.resume'),
      perform: () => {
        void this.#sit();
      },
    });
    this.#setUp(world.life.chess === undefined ? undefined : fromFen(world.life.chess.fen));
  }

  /** Środek pola w świecie. Pix gra białymi, więc rząd 1 leży przy jego krześle. */
  #at(square: number, up = 0): Vector3 {
    return this.#spot((square % 8) - 3.5, Math.floor(square / 8) - 3.5, up);
  }

  #spot(file: number, rank: number, up = 0): Vector3 {
    const { yaw } = this.#chair;
    const { x, y, z } = this.#plan.place(this.#plan.find('table', 'szachy').at);
    const ahead = rank * SQUARE;
    // Kolumna „a” jest po lewej ręce Pixa.
    const left = -file * SQUARE;
    return new Vector3(x + Math.sin(yaw) * ahead + Math.cos(yaw) * left, y + up, z + Math.cos(yaw) * ahead - Math.sin(yaw) * left);
  }

  #setUp(position: Position = newPosition()): void {
    const { props } = this.#world.stage;
    for (const prop of [...this.#pieces.values(), ...this.#taken]) {
      props.drop(prop);
    }
    this.#pieces.clear();
    this.#taken = [];
    this.#position = position;
    for (const [square, piece] of position.board.entries()) {
      if (piece !== undefined) {
        const prop = props.make(`szach_${piece.colour}${piece.kind}`);
        prop.node.parent = this.#set;
        prop.at(this.#at(square), this.#chair.yaw + (piece.colour === 'b' ? 0 : Math.PI));
        this.#pieces.set(square, prop);
      }
    }
  }

  async #sit(): Promise<void> {
    const { stage, ui, life } = this.#world;
    if (!this.#mol.isNear(this.#chair.point(0), 9)) {
      ui.toast('chess.noRival');
      return;
    }
    if (!stage.begin('szachy', () => {
      this.#update();
    })) {
      return;
    }
    stage.pix.hasSilhouette = false;
    const rival = this.#plan.use('szachy-przeciwnik');
    this.#mol.hold(rival);
    this.#frame();
    await stage.play(sitDown(stage.actor, this.#chair));
    this.#isOn = true;
    this.#inn.seat = this.#chair;
    if (life.chess === undefined) {
      this.#offer(5);
    } else {
      this.#start();
    }
  }

  #frame(): void {
    const { ui } = this.#world;
    const area = ui.pad.isOpen ? ui.pad.area : ui.panelArea();
    look(this.#world, [this.#spot(-4.4, -4.6), this.#spot(4.4, 4.6), this.#spot(-4.4, 4.6), this.#spot(4.4, -4.6)], this.#view, area, 1.2, 0.04);
  }

  /** Z góry i z boku stołu: obaj gracze siedzą po bokach kadru, a wszystkie pola są widoczne. */
  get #view(): { yaw: number; pitch: number } {
    return { yaw: this.#plan.origin.yaw - 0.12, pitch: 1.0 };
  }

  #offer(stake: number): void {
    const { ui, state, life, save } = this.#world;
    ui.showPanel(
      {
        title: say('object.chess'),
        status: say('inn.bits', { n: state.bits }),
        cards: STAKES.map((n) => ({
          id: String(n),
          title: n === 0 ? say('chess.none') : say('chess.stakeOf', { n, pot: n * 2 }),
          isOn: n === stake,
          ...(state.bits < n ? { off: say('shop.noBits') } : {}),
        })),
        note: say('chess.explain', { n: stake, pot: stake * 2 }),
        buttons: [
          { id: 'start', label: say('chess.start'), tone: 'main', off: state.bits < stake ? say('shop.noBits') : undefined },
          { id: 'close', label: say('hud.close') },
        ],
      },
      {
        pick: (id) => {
          this.#offer(Number(id));
        },
        press: (id) => {
          if (id === 'start' && openGame(life, state, stake, 'mol')) {
            save();
            ui.refresh();
            ui.hidePanel();
            this.#setUp();
            this.#start();
          } else if (id === 'close') {
            ui.hidePanel();
            void this.#leave();
          }
        },
      },
    );
    this.#frame();
  }

  #start(): void {
    const { ui } = this.#world;
    this.#result = '';
    ui.openPad({
      pointer: (type, x, y) => {
        if (type === 'down') {
          const at = onPlane(this.#world.stage.rig, this.#view, x, y, this.#at(0).y);
          const square = Array.from({ length: 64 }, (_, k) => k).find((k) => {
            const middle = this.#at(k);
            return Math.max(Math.abs(at.x - middle.x), Math.abs(at.z - middle.z)) < SQUARE / 2;
          });
          this.#choose(square);
        }
      },
      key: (code, isDown) => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 8, ArrowDown: -8 }[code];
        if (step !== undefined) {
          if (isDown && this.#cursor + step >= 0 && this.#cursor + step < 64) {
            this.#cursor += step;
          }
          return true;
        }
        if (code === 'Enter' || code === 'Space') {
          if (isDown) {
            this.#choose(this.#cursor);
          }
          return true;
        }
        return false;
      },
      press: (id) => {
        this.#press(id);
      },
    });
    this.#frame();
    this.#refresh();
  }

  #press(id: string): void {
    const { state, life, save, ui } = this.#world;
    if (this.#promotion !== undefined) {
      const move = this.#promotion.find(({ promote }) => promote === id);
      this.#promotion = undefined;
      if (move !== undefined) {
        void this.#move(move);
      }
      this.#refresh();
    } else if (id === 'resign') {
      this.#asks = true;
      this.#refresh();
    } else if (id === 'no') {
      this.#asks = false;
      this.#refresh();
    } else if (id === 'yes') {
      this.#asks = false;
      settle(life, state, 'lost');
      this.#result = say('chess.resigned');
      save();
      this.#refresh();
    } else if (id === 'again') {
      ui.closePad();
      this.#setUp();
      this.#offer(5);
    } else if (id === 'exit' && !this.#isMoving) {
      ui.closePad();
      void this.#leave();
    }
  }

  async #leave(): Promise<void> {
    const { stage, save } = this.#world;
    this.#isOn = false;
    this.#picked = undefined;
    this.#thinker = undefined;
    for (const light of this.#lights) {
      light.hide();
    }
    this.#mol.release();
    save();
    await stage.play(standUp(stage.actor, this.#chair));
    this.#inn.seat = undefined;
    stage.end();
    save();
  }

  #choose(square: number | undefined): void {
    const position = this.#position;
    if (square === undefined || position === undefined || this.#isMoving || this.#promotion !== undefined || this.#asks || position.turn !== 'b' || this.#world.life.chess === undefined) {
      return;
    }
    this.#cursor = square;
    if (position.board[square]?.colour === 'b') {
      this.#picked = square === this.#picked ? undefined : square;
      return;
    }
    const moves = legalMoves(position).filter(({ from, to }) => from === this.#picked && to === square);
    if (moves.length > 1) {
      this.#promotion = moves;
      this.#refresh();
    } else if (moves[0] !== undefined) {
      void this.#move(moves[0]);
    }
  }

  /** Najpierw prawdziwy ruch dłoni, a dopiero po postawieniu bierki nowa pozycja trafia do zapisu. */
  async #move(move: Move): Promise<void> {
    const position = this.#position;
    const { life, stage, save, state, ui } = this.#world;
    const { chess } = life;
    const isLegal = position !== undefined && legalMoves(position).some(({ from, to, promote }) => from === move.from && to === move.to && promote === move.promote);
    if (position === undefined || chess === undefined || this.#isMoving || !isLegal) {
      return;
    }
    this.#isMoving = true;
    this.#picked = undefined;
    this.#refresh();
    const isPix = position.turn === 'b';
    const actor = isPix ? stage.actor : this.#mol.actor;
    await (isPix ? stage.play(this.#hand(actor, position, move)) : this.#mol.play(this.#hand(actor, position, move)));
    const next = playMove(position, move);
    this.#position = next;
    chess.fen = toFen(next);
    chess.history.push(keyOf(next));
    const ending = endingOf(next, chess.history);
    if (ending !== undefined) {
      const outcome: Outcome = ending === 'mate' ? (isPix ? 'won' : 'lost') : 'draw';
      const { stake } = chess;
      settle(life, state, outcome);
      this.#result = outcome === 'won' ? say('chess.won', { n: stake * 2 }) : outcome === 'lost' ? say('chess.lost', { x: say('chess.mol') }) : say('chess.draw', { why: say(`chess.${ending as 'stalemate'}`) });
      ui.refresh();
    } else if (next.turn === 'c') {
      this.#thinker = new Thinker(next, DEPTH);
    }
    save();
    this.#isMoving = false;
    this.#refresh();
  }

  *#hand(actor: Actor, position: Position, move: Move): Script {
    const taken = takenAt(position, move);
    if (taken >= 0) {
      // Zbita bierka najpierw zjeżdża z planszy w dłoni, dopiero potem wchodzi nowa.
      const side = position.turn === 'b' ? 1 : -1;
      const count = this.#taken.length;
      const prop = this.#pieces.get(taken);
      if (prop !== undefined) {
        const row = Math.floor(count / 2);
        yield* this.#carry(actor, prop, this.#spot(5.1 * side, side * (-3.4 + (row % 8) * 0.95), -0.02));
        this.#pieces.delete(taken);
        this.#taken.push(prop);
      }
    }
    const prop = this.#pieces.get(move.from);
    if (prop !== undefined) {
      yield* this.#carry(actor, prop, this.#at(move.to));
      this.#pieces.delete(move.from);
      this.#pieces.set(move.to, prop);
      if (move.promote !== undefined) {
        const { props } = this.#world.stage;
        const crowned = props.make(`szach_${position.turn}${move.promote}`);
        crowned.node.parent = this.#set;
        crowned.put(prop.pose);
        props.drop(prop);
        this.#pieces.set(move.to, crowned);
      }
    }
    const rook = rookMove(position, move);
    const tower = rook === undefined ? undefined : this.#pieces.get(rook.from);
    if (rook !== undefined && tower !== undefined) {
      yield* this.#carry(actor, tower, this.#at(rook.to));
      this.#pieces.delete(rook.from);
      this.#pieces.set(rook.to, tower);
    }
    yield* release(actor, 0.4);
  }

  *#carry(actor: Actor, prop: Prop, to: Vector3): Script {
    const { puppet } = actor;
    const grip = ({ position }: ItemPose): Grip => ({
      point: position.add(new Vector3(0, 0.075, 0)),
      fingers: facing(puppet, 0.25, -0.8, 0.55),
      thumb: facing(puppet, 0.9, -0.2, 0.2),
      curl: 0.7,
    });
    yield* reach(actor, 'right', 0.5, () => grip(prop.pose));
    const from = prop.pose;
    const span = Vector3.Distance(from.position, to);
    yield* during(0.45 + span * 0.7, (share, dt) => {
      const position = Vector3.Lerp(from.position, to, ease(share));
      position.y += Math.sin(Math.PI * share) * 0.15;
      prop.put({ position, rotation: from.rotation });
      holdItem(actor, prop.pose, { right: grip }, dt);
    });
    prop.put({ position: to, rotation: from.rotation });
    yield* during(0.12);
  }

  #update(): void {
    if (!this.#isOn) {
      return;
    }
    const position = this.#position;
    const { chess } = this.#world.life;
    if (position !== undefined && chess !== undefined && position.turn === 'c' && !this.#isMoving) {
      this.#thinker ??= new Thinker(position, DEPTH);
      this.#thinker.update(THINK);
      if (this.#thinker.isDone) {
        const { best } = this.#thinker;
        this.#thinker = undefined;
        if (best !== undefined) {
          void this.#move(best);
        }
      }
    }
    this.#light();
  }

  /** Wybrana bierka, dostępne pola, szachowany król i kursor klawiatury. */
  #light(): void {
    const position = this.#position;
    const [picked, danger, ...spots] = this.#lights;
    const isMine = position?.turn === 'b' && !this.#isMoving && this.#world.life.chess !== undefined;
    const { yaw } = this.#chair;
    const mark = this.#picked ?? this.#cursor;
    if (isMine) {
      picked?.square(this.#at(mark, 0.004), SQUARE * 0.94, yaw);
    } else {
      picked?.hide();
    }
    if (position !== undefined && isCheck(position)) {
      danger?.square(this.#at(kingOf(position.board, position.turn), 0.005), SQUARE, yaw);
    } else {
      danger?.hide();
    }
    const goals = isMine && this.#picked !== undefined ? [...new Set(legalMoves(position).filter(({ from }) => from === this.#picked).map(({ to }) => to))] : [];
    for (const [k, light] of spots.entries()) {
      const goal = goals[k];
      if (goal === undefined) {
        light.hide();
      } else {
        light.square(this.#at(goal, 0.004), SQUARE * 0.6, yaw);
      }
    }
  }

  #refresh(): void {
    const { ui, life } = this.#world;
    const { chess } = life;
    if (!ui.pad.isOpen) {
      return;
    }
    const position = this.#position;
    const isOver = chess === undefined;
    const hint = isOver
      ? this.#result
      : this.#promotion !== undefined
        ? say('chess.promote')
        : this.#asks
          ? say('chess.resignSure', { n: chess.stake })
          : position?.turn === 'c'
            ? say('chess.think', { x: say('chess.mol') })
            : `${position !== undefined && isCheck(position) ? `${say('chess.check')} ` : ''}${say(chess.history.length === 0 ? 'chess.rules' : 'chess.turn')}`;
    ui.pad.show({
      title: say('object.chess'),
      score: isOver || chess.stake === 0 ? '' : say('chess.stakeOf', { n: chess.stake, pot: chess.stake * 2 }),
      hint,
      buttons: isOver
        ? [{ id: 'again', label: say('game.again') }, { id: 'exit', label: say('game.exit'), tone: 'main' }]
        : this.#promotion !== undefined
          ? (['q', 'r', 'b', 'n'] as const).map((id) => ({ id, label: say(`chess.${id}`) }))
          : this.#asks
            ? [{ id: 'yes', label: say('chess.yes') }, { id: 'no', label: say('chess.no'), tone: 'main' }]
            : [{ id: 'resign', label: say('chess.resign') }, { id: 'exit', label: say('chess.pause'), tone: 'main' }],
    });
  }

  /** Ruch z zewnątrz, do przejść testowych w przeglądarce. */
  get debug(): { position: Position | undefined; move: (move: Move) => Promise<void>; sit: () => Promise<void> } {
    return { position: this.#position, move: (move) => this.#move(move), sit: () => this.#sit() };
  }

  set isOpen(isOpen: boolean) {
    if (isOpen !== this.#set.isEnabled()) {
      this.#set.setEnabled(isOpen);
    }
  }

  dispose(): void {
    for (const light of this.#lights) {
      light.dispose();
    }
  }
}
