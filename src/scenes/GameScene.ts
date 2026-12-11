import Phaser from 'phaser';
import { MAP_N, MAX_ENERGY, PLAYER_RADIUS, PLAYER_SPEED, WALL_H, HALF_W, HALF_H } from '../config';
import { ORIGINS, HEIGHTS } from '../art/canvas';
import { blockDepth, groundDepth, screenDirToMap, toMap, toScreen } from '../iso';
import { buildMap, caveAt, inCave, POI, type BinMap } from '../world/map';
import { Scanner } from '../world/Scanner';
import { state, flag, setFlag, saveGame, codeDigit, restartLevel } from '../systems/state';
import { controls, consumeDash, consumeUse } from '../systems/controls';
import { ask, say, toast, type Line } from '../systems/dialogue';
import { bus } from '../systems/bus';
import { sfx } from '../systems/audio';
import { currentHint, currentObjective } from '../systems/quest';
import { t } from '../i18n';

interface Interactable {
  id: string;
  i: number;
  j: number;
  r: number;
  priority?: number | (() => number);
  prompt: () => string | null;
  action: () => void | Promise<void>;
  /** The picture of the object: taps on it select the object. */
  sprite?: Phaser.GameObjects.Image;
}

export class GameScene extends Phaser.Scene {
  private map!: BinMap;
  private pi = 0;
  private pj = 0;
  private player!: Phaser.GameObjects.Image;
  private outline!: Phaser.GameObjects.Image;
  private carried!: Phaser.GameObjects.Image;
  private mol!: Phaser.GameObjects.Image;
  private warden!: Phaser.GameObjects.Image;
  private container!: Phaser.GameObjects.Image;
  private panel!: Phaser.GameObjects.Image;
  private note?: Phaser.GameObjects.Image;
  private scanners: Scanner[] = [];
  private propImages = new Map<string, Phaser.GameObjects.Image>();
  private pokes = new Map<string, number>();
  private path: { i: number; j: number }[] = [];
  private pathTarget: Interactable | null = null;
  private stuckT = 0;
  private marker!: Phaser.GameObjects.Image;
  private beams = new Map<string, Phaser.GameObjects.Image>();
  private bolts: { i: number; j: number; di: number; dj: number; left: number; im: Phaser.GameObjects.Image }[] = [];
  private invulnT = 0;
  private dead = false;
  private wasInCave = false;
  private caveImages = new Map<string, Phaser.GameObjects.Image[]>();
  private caveAlpha = new Map<string, number>();
  private sprites = new Map<string, Phaser.GameObjects.Image>();
  private selected: Interactable | null = null;
  private selRing!: Phaser.GameObjects.Image;
  private selArrow!: Phaser.GameObjects.Image;
  private molPos = { i: 10.5, j: 2.4 };
  private molWp = 0;
  private molWait = 2;
  private molIt: Interactable | null = null;
  private motes?: Phaser.GameObjects.Particles.ParticleEmitter;
  private bitImages = new Map<string, Phaser.GameObjects.Image>();
  private blockImages = new Map<string, Phaser.GameObjects.Image>();
  private interactables: Interactable[] = [];
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private walkT = 0;
  private frame = 0;
  private blinkT = 2;
  private face: '' | '_blink' | '_happy' = '';
  private happyT = 0;
  private dashT = 0;
  private dashCd = 0;
  private busy = false;
  private facingLeft = false;
  private currentPrompt: string | null = null;
  private lastSave = 0;

  constructor() {
    super('Game');
  }

  create(): void {
    this.caveImages.clear();
    this.caveAlpha.clear();
    for (const c of POI.caves) {
      this.caveImages.set(c.id, []);
      this.caveAlpha.set(c.id, 1);
    }
    this.sprites.clear();
    this.selected = null;
    this.molPos = { ...POI.mol };
    this.molWp = 0;
    this.molWait = 2;
    this.bitImages.clear();
    this.blockImages.clear();
    this.interactables = [];
    this.scanners = [];
    this.propImages.clear();
    this.pokes.clear();
    this.path = [];
    this.pathTarget = null;
    this.beams.clear();
    this.bolts = [];
    this.invulnT = 0;
    this.dead = false;
    this.wasInCave = true;
    this.busy = false;
    this.cameras.main.setBackgroundColor('#07040f');
    this.map = buildMap();
    this.pi = state.pos.i;
    this.pj = state.pos.j;

    this.buildWorld();
    this.buildActors();
    this.buildInteractables();
    this.buildAmbience();
    this.registry.set('binmap', this.map);

    const cam = this.cameras.main;
    const minX = -MAP_N * HALF_W - 40;
    cam.setBounds(minX, -WALL_H - 60, MAP_N * 2 * HALF_W + 80, MAP_N * 2 * HALF_H + WALL_H + 200);
    cam.startFollow(this.player, true, 0.12, 0.12, 0, 40);
    cam.setDeadzone(70, 110);
    cam.fadeIn(600, 0, 0, 0);

    const kb = this.input.keyboard!;
    this.cursors = kb.createCursorKeys();
    this.keys = kb.addKeys('W,A,S,D,E,ENTER,SPACE,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;

    this.scene.launch('UI');
    this.scene.bringToTop('UI');

    bus.on('lock:result', this.onLockResult, this);
    bus.on('settings:changed', this.refreshUI, this);
    bus.on('worldTap', this.onWorldTap, this);
    bus.on('selectAction', this.onSelectAction, this);
    bus.on('selectCancel', this.deselect, this);
    this.events.once('shutdown', () => {
      bus.off('lock:result', this.onLockResult, this);
      bus.off('settings:changed', this.refreshUI, this);
      bus.off('worldTap', this.onWorldTap, this);
      bus.off('selectAction', this.onSelectAction, this);
      bus.off('selectCancel', this.deselect, this);
    });

    if (!state.introSeen) {
      this.busy = true;
      // The UI scene plays the intro as soon as it starts.
      bus.once('intro:done', () => {
        state.introSeen = true;
        saveGame();
        this.busy = false;
        toast(currentObjective(), '#ffb347');
      });
    }
    this.refreshUI();
  }

  // ---------------------------------------------------------------- world

  private img(tex: string, x: number, y: number, depth: number): Phaser.GameObjects.Image {
    const o = ORIGINS[tex] ?? [0.5, 0.5];
    return this.add.image(x, y, tex).setOrigin(o[0], o[1]).setDepth(depth);
  }

  private buildWorld(): void {
    const { tiles } = this.map;
    const N = MAP_N;
    // Ground layer.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const tile = tiles[i][j];
        const c = toScreen(i + 0.5, j + 0.5);
        if (tile.block === 'cliff') {
          this.img('cliff', c.x, c.y, -1000000 + 1);
          continue;
        }
        if (tile.block === 'wall' && !tile.cave) continue;
        const fl = this.img(tile.floor, c.x, c.y, -1000000);
        if (tile.zone === 'cables') fl.setTint(0xa8dcff);
        else if (tile.zone === 'shards') fl.setTint(0xffb8ec);
      }
    }
    // Decorations.
    for (const d of this.map.decor) {
      const p = toScreen(d.i, d.j);
      if (d.tex === 'shelf') {
        // Shelf hangs on the cave's back wall.
        this.img('shelf', p.x, p.y - 40, blockDepth(Math.floor(d.i), 0) + 1);
        continue;
      }
      if (d.tex.startsWith('wallcable')) {
        // Hangs on the face of the wall block right behind this ground point.
        const depth = d.j === 5 ? blockDepth(Math.floor(d.i), 4) + 1 : blockDepth(4, Math.floor(d.j)) + 1;
        this.img(d.tex, p.x, p.y - 8, depth);
        continue;
      }
      const im = this.img(d.tex, p.x, p.y, d.flat ? -900000 : groundDepth(d.i, d.j));
      if (d.tex.startsWith('dust')) im.setAlpha(0.8);
      if (d.tex === 'puddle') this.tweens.add({ targets: im, alpha: 0.45, duration: 1400 + Math.random() * 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      if (d.inspect) this.sprites.set(`decor${d.i}`, im);
    }
    // Purge wave glow beyond the Edge.
    const glowPos = toScreen(MAP_N + 3, 20);
    const glow = this.add.image(glowPos.x, glowPos.y, 'cave_glow').setScale(4, 3).setTint(0xff5a8a).setDepth(-1000001).setAlpha(0.5);
    this.tweens.add({ targets: glow, alpha: 0.2, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    // Blocks.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const tile = tiles[i][j];
        if (!tile.tex || tile.block === 'cliff') continue;
        let im: Phaser.GameObjects.Image;
        if (tile.tex.startsWith('heap') || tile.tex.startsWith('tall')) {
          const c = toScreen(i + 0.5, j + 0.5);
          im = this.img(tile.tex, c.x, c.y, blockDepth(i, j));
        } else {
          const p = toScreen(i, j);
          im = this.img(tile.tex, p.x, p.y, blockDepth(i, j));
        }
        if (tile.cave && tile.caveId) this.caveImages.get(tile.caveId)!.push(im);
      }
    }
    // Cave roof slabs and the light inside each cave.
    for (const cv of POI.caves) {
      const lp = toScreen((cv.i0 + cv.i1 + 1) / 2, (cv.j0 + cv.j1 + 1) / 2);
      this.add.image(lp.x, lp.y, cv.id === 'mol' ? 'cave_glow' : 'server_glow').setDepth(-899000).setScale(1.3);
      for (let i = cv.i0; i <= cv.i1; i++) {
        for (let j = cv.j0; j <= cv.j1; j++) {
          const p = toScreen(i, j);
          this.caveImages.get(cv.id)!.push(this.img('roof', p.x, p.y, blockDepth(i, j) + 2000));
        }
      }
    }
  }

  private buildActors(): void {
    // Cave furniture.
    const bed = toScreen(POI.bed.i + 0.15, POI.bed.j + 0.05);
    this.sprites.set('bed', this.img('bed', bed.x, bed.y, blockDepth(POI.bed.i, POI.bed.j, 2, 1)));
    const desk = toScreen(POI.desk.i, POI.desk.j + 0.1);
    this.sprites.set('desk', this.img('desk', desk.x, desk.y, blockDepth(POI.desk.i, POI.desk.j)));
    const pn = toScreen(POI.panel.i + 0.1, POI.panel.j + 0.1);
    this.panel = this.img(flag('escaped') ? 'panel_on' : 'panel', pn.x, pn.y, blockDepth(POI.panel.i, POI.panel.j));
    this.sprites.set('panel', this.panel);

    const m = toScreen(this.molPos.i, this.molPos.j);
    this.mol = this.img('mol_0', m.x, m.y, groundDepth(this.molPos.i, this.molPos.j) + 2);
    this.sprites.set('mol', this.mol);

    // Old Server Room.
    POI.racks.forEach((rk, k) => {
      const p = toScreen(rk.i + 0.075, rk.j + 0.075);
      const im = this.img(`rack_${k % 2}`, p.x, p.y, blockDepth(rk.i, rk.j));
      this.sprites.set(`rack${k}`, im);
    });
    for (const it of POI.items) {
      if (state.collected.includes(it.id)) continue;
      const p = toScreen(it.i, it.j);
      const im = this.img(it.kind, p.x, p.y, groundDepth(it.i, it.j));
      this.tweens.add({ targets: im, y: p.y - 5, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.sprites.set(it.id, im);
    }
    this.time.addEvent({ delay: 380, loop: true, callback: () => this.mol.setTexture(this.mol.texture.key === 'mol_0' ? 'mol_1' : 'mol_0') });

    // Edge.
    if (!flag('frag1')) {
      const n = toScreen(POI.note.i, POI.note.j);
      this.note = this.img('note', n.x, n.y, groundDepth(POI.note.i, POI.note.j));
      this.sprites.set('note', this.note);
      this.tweens.add({ targets: this.note, y: n.y - 4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const bb = toScreen(POI.brokenBot.i + 0.5, POI.brokenBot.j + 0.5);
    this.sprites.set('brokenbot', this.img('brokenbot', bb.x, bb.y, blockDepth(POI.brokenBot.i, POI.brokenBot.j)));

    // Forgotten Corner.
    const pl = toScreen(POI.plate.i, POI.plate.j);
    this.sprites.set('plate', this.img('plate', pl.x, pl.y, -899500));
    const w = toScreen(POI.warden.i + 0.5, POI.warden.j + 0.5);
    this.warden = this.img('warden', w.x, w.y, blockDepth(POI.warden.i, POI.warden.j));
    this.sprites.set('warden', this.warden);
    for (const b of POI.blocks) {
      const im = this.img('block', 0, 0, 0);
      this.blockImages.set(b.id, im);
      this.sprites.set(b.id, im);
      const beam = this.img('beam', 0, 0, 0).setAlpha(0.8);
      this.tweens.add({ targets: beam, alpha: 0.35, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.beams.set(b.id, beam);
    }
    this.layoutBlocks();

    // Container.
    const c = toScreen(POI.container.i, POI.container.j);
    this.container = this.img(flag('containerOpen') ? 'container_open' : 'container', c.x, c.y, blockDepth(POI.container.i, POI.container.j, 2, 1));
    this.sprites.set('lock', this.container);

    // Bits.
    for (const b of this.map.bits) {
      if (state.collected.includes(b.id)) continue;
      const p = toScreen(b.i, b.j);
      const im = this.img('bit', p.x, p.y, groundDepth(b.i, b.j));
      this.tweens.add({ targets: im, y: p.y - 5, duration: 700 + Math.random() * 300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.bitImages.set(b.id, im);
    }

    // Extra interactive props.
    for (const pr of POI.props) {
      const p = toScreen(pr.i + 0.5, pr.j + 0.5);
      const im = this.img(pr.tex, p.x, p.y, blockDepth(pr.i, pr.j));
      this.propImages.set(pr.id, im);
      this.sprites.set(pr.id, im);
    }
    this.marker = this.img('move_marker', 0, 0, -890000).setVisible(false);
    this.selRing = this.img('select_ring', 0, 0, -889000).setVisible(false);
    this.selArrow = this.img('select_arrow', 0, 0, 4900000).setVisible(false);
    this.tweens.add({ targets: this.selRing, scale: 0.85, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: this.marker, scale: 0.75, alpha: 0.5, duration: 500, yoyo: true, repeat: -1 });

    // Pix.
    this.player = this.img('pix_0', 0, 0, 0);
    this.outline = this.img('pix_outline', 0, 0, 5000000).setAlpha(0.75).setVisible(false);
    this.carried = this.img('block', 0, 0, 0).setVisible(false);
    const host = {
      blocksView: (i: number, j: number) => this.blocksView(i, j),
      playerPos: () => ({ i: this.pi, j: this.pj }),
      playerHidden: () => inCave(this.pi, this.pj) || this.busy,
      onSpotted: () => {
        sfx.alarm();
        toast(t('toast.detected'), '#ff5470');
        bus.emit('alarm', true);
      },
      onLost: () => {
        if (this.scanners.some((sc) => sc.chasing)) return;
        toast(t('toast.lost'), '#9fe8ff');
        bus.emit('alarm', false);
      },
      onCaught: () => this.damage(),
      onShoot: (fi: number, fj: number, ti: number, tj: number) => this.shoot(fi, fj, ti, tj),
    };
    this.scanners = POI.scannerPaths.map((path) => new Scanner(this, host, path));
    this.setBoosted(flag('hasModule') && !flag('returned'));
    this.placePlayer();
  }

  private setBoosted(v: boolean): void {
    for (const sc of this.scanners) sc.boosted = v;
  }

  /** Put each data block where it belongs: on the ground, carried, or on the plate. */
  private layoutBlocks(): void {
    const slots = [
      { i: -0.25, j: -0.15 },
      { i: 0.2, j: -0.1 },
      { i: 0, j: 0.25 },
    ];
    for (const b of POI.blocks) {
      const im = this.blockImages.get(b.id)!;
      const placed = state.placedBlocks.indexOf(b.id);
      const onGround = state.carryingBlock !== b.id && placed < 0;
      const gp = toScreen(b.i, b.j);
      this.beams.get(b.id)?.setVisible(onGround).setPosition(gp.x, gp.y).setDepth(groundDepth(b.i, b.j) + 1);
      if (state.carryingBlock === b.id) {
        im.setVisible(false);
      } else if (placed >= 0) {
        const s = slots[placed];
        const p = toScreen(POI.plate.i + s.i, POI.plate.j + s.j);
        im.setVisible(true).setPosition(p.x, p.y).setDepth(groundDepth(POI.plate.i + s.i, POI.plate.j + s.j));
      } else {
        const p = toScreen(b.i, b.j);
        im.setVisible(true).setPosition(p.x, p.y).setDepth(groundDepth(b.i, b.j));
      }
    }
  }

  // ---------------------------------------------------------- interactions

  private buildInteractables(): void {
    const list = this.interactables;
    this.molIt = { id: 'mol', i: this.molPos.i, j: this.molPos.j, r: 1.7, priority: 2, prompt: () => t('prompt.talk'), action: () => this.talkMol() };
    list.push(this.molIt);
    list.push({
      id: 'panel', i: POI.panel.i + 0.5, j: POI.panel.j + 1.2, r: 1.3, priority: () => (flag('returned') ? 3 : 1), prompt: () => (flag('escaped') ? null : t('prompt.plug')),
      action: () => this.usePanel(),
    });
    list.push({ id: 'bed', i: 7, j: 2.1, r: 1.1, prompt: () => t('prompt.inspect'), action: () => say([{ sp: 'system', key: 'world.bed' }]) });
    list.push({ id: 'desk', i: 8.5, j: 2.0, r: 0.9, prompt: () => t('prompt.inspect'), action: () => say([{ sp: 'system', key: 'world.desk' }]) });
    list.push({
      id: 'note', i: POI.note.i, j: POI.note.j, r: 1.2, prompt: () => (flag('frag1') ? null : t('prompt.pickup')),
      action: async () => {
        setFlag('frag1');
        sfx.pickup();
        this.note?.destroy();
        this.note = undefined;
        saveGame();
        this.refreshUI();
        await say([{ sp: 'system', key: 'edge.note' }, { sp: 'pix', key: 'edge.notePix' }]);
      },
    });
    list.push({ id: 'brokenbot', i: POI.brokenBot.i + 0.5, j: POI.brokenBot.j + 0.5, r: 1.4, prompt: () => t('prompt.inspect'), action: () => say([{ sp: 'system', key: 'edge.bot' }]) });
    list.push({ id: 'warden', i: POI.warden.i + 0.5, j: POI.warden.j + 0.5, r: 1.5, prompt: () => (state.wardenBlocks >= 3 && !flag('frag2') ? t('prompt.plug') : t('prompt.inspect')), action: () => this.useWarden() });
    list.push({
      id: 'plate', i: POI.plate.i, j: POI.plate.j, r: 1.1, prompt: () => (state.carryingBlock ? t('prompt.place') : null),
      action: () => {
        if (!state.carryingBlock) return;
        state.placedBlocks.push(state.carryingBlock);
        state.carryingBlock = null;
        state.wardenBlocks = state.placedBlocks.length;
        sfx.click();
        toast(t('toast.blockPlaced', { n: state.wardenBlocks }), '#7dff6b');
        this.layoutBlocks();
        saveGame();
        this.refreshUI();
      },
    });
    for (const b of POI.blocks) {
      list.push({
        id: b.id, i: b.i, j: b.j, r: 1.0,
        prompt: () => (state.placedBlocks.includes(b.id) || state.carryingBlock === b.id ? null : t('prompt.pickup')),
        action: () => {
          if (state.carryingBlock) {
            toast(t('toast.carrying'));
            return;
          }
          state.carryingBlock = b.id;
          sfx.pickup();
          toast(t('toast.block'), '#7dff6b');
          this.layoutBlocks();
          this.refreshUI();
        },
      });
    }
    for (const pr of POI.props) {
      list.push({ id: pr.id, i: pr.i + 0.5, j: pr.j + 0.5, r: 1.35, prompt: () => t('prompt.inspect'), action: () => this.pokeProp(pr.id) });
    }
    for (const it of POI.items) {
      list.push({
        id: it.id, i: it.i, j: it.j, r: 1.0, prompt: () => (state.collected.includes(it.id) ? null : t('prompt.pickup')),
        action: () => {
          state.collected.push(it.id);
          state.items[it.kind] = (state.items[it.kind] ?? 0) + 1;
          sfx.pickup();
          this.happy();
          const im = this.sprites.get(it.id);
          if (im) this.tweens.add({ targets: im, y: im.y - 30, alpha: 0, duration: 300, onComplete: () => im.destroy() });
          this.sprites.delete(it.id);
          toast(t(`toast.got_${it.kind}`), '#7dff6b');
          saveGame();
          this.refreshUI();
        },
      });
    }
    list.push({ id: 'rack', i: POI.racks[2].i + 1.5, j: POI.racks[2].j + 0.5, r: 1.2, prompt: () => t('prompt.inspect'), action: () => say([{ sp: 'system', key: 'world.rack' }]) });
    list.push({ id: 'lock', i: POI.lock.i, j: POI.lock.j, r: 1.3, prompt: () => t('prompt.lock'), action: () => this.useLock() });
    for (const d of this.map.decor) {
      if (!d.inspect) continue;
      const key = d.inspect;
      const id = `decor${d.i}`;
      list.push({
        id, i: d.i, j: d.j, r: 1.0, prompt: () => t('prompt.inspect'),
        action: () => {
          const n = this.poke(id);
          return say([{ sp: 'system', key: n > 1 && key === 'world.monitor' ? 'world.monitor2' : key }]);
        },
      });
    }
    // Link every object to its picture so taps on the picture select it.
    for (const it of list) {
      if (it.id === 'rack') it.sprite = this.sprites.get('rack2');
      else it.sprite = this.sprites.get(it.id);
    }
  }

  /** Floating specks in the air and other ambient touches. */
  private buildAmbience(): void {
    this.motes = this.add.particles(0, 0, 'mote', {
      x: { min: -700, max: 700 },
      y: { min: -400, max: 500 },
      lifespan: 5000,
      speedY: { min: -18, max: -6 },
      speedX: { min: -6, max: 6 },
      scale: { min: 0.4, max: 1 },
      alpha: { start: 0.55, end: 0 },
      tint: [0x00f0ff, 0xff3df2, 0x7dff6b, 0xffb347, 0x9b7bff],
      frequency: 110,
      quantity: 1,
    });
    this.motes.setDepth(4000000);
  }

  private poke(id: string): number {
    const n = (this.pokes.get(id) ?? 0) + 1;
    this.pokes.set(id, n);
    return n;
  }

  /** Little reactions of the extra props. */
  private async pokeProp(id: string): Promise<void> {
    const n = this.poke(id);
    const im = this.propImages.get(id)!;
    const second = n > 1;
    switch (id) {
      case 'printer': {
        sfx.print();
        const paper = this.add.image(im.x, im.y - 40, 'paper').setDepth(im.depth + 1);
        this.tweens.add({ targets: paper, y: im.y - 90, alpha: 0, duration: 1400, onComplete: () => paper.destroy() });
        await say([{ sp: 'system', key: second ? 'world.printer2' : 'world.printer' }]);
        return;
      }
      case 'vending': {
        this.tweens.add({ targets: im, x: im.x + 4, duration: 50, yoyo: true, repeat: 3 });
        if (!flag('vending')) {
          setFlag('vending');
          state.bits += 3;
          sfx.pickup();
          this.happy();
          saveGame();
          this.refreshUI();
          await say([{ sp: 'system', key: 'world.vending' }]);
        } else {
          sfx.buzz();
          await say([{ sp: 'system', key: 'world.vending2' }]);
        }
        return;
      }
      case 'speaker':
        sfx.jingle();
        this.tweens.add({ targets: im, scaleX: 1.08, scaleY: 0.94, duration: 120, yoyo: true, repeat: 5 });
        await say([{ sp: 'system', key: second ? 'world.speaker2' : 'world.speaker' }]);
        return;
      case 'cat':
        sfx.meow();
        im.setTexture('cat_glitch');
        this.time.delayedCall(500, () => im.setTexture('cat'));
        this.tweens.add({ targets: im, y: im.y - 14, duration: 160, yoyo: true });
        this.happy();
        await say([{ sp: 'system', key: second ? 'world.cat2' : 'world.cat' }]);
        return;
      case 'calc':
        sfx.blip();
        await say([{ sp: 'system', key: 'world.calc' }, { sp: 'system', key: 'world.calc2' }]);
        return;
      case 'hourglass':
        this.tweens.add({ targets: im, angle: { from: -6, to: 6 }, duration: 120, yoyo: true, repeat: 3, onComplete: () => im.setAngle(0) });
        await say([{ sp: 'system', key: second ? 'world.hourglass2' : 'world.hourglass' }]);
        return;
      default:
        sfx.click();
        await say([{ sp: 'system', key: `world.${id}` }]);
    }
  }

  private nearestScanner(i: number, j: number): Scanner {
    let best = this.scanners[0], bd = 1e9;
    for (const sc of this.scanners) {
      const d = Math.hypot(sc.i - i, sc.j - j);
      if (d < bd) {
        bd = d;
        best = sc;
      }
    }
    return best;
  }

  // -------------------------------------------------------- tap to move

  private clearPath(): void {
    this.path = [];
    this.pathTarget = null;
    this.marker?.setVisible(false);
  }

  private walkable(ti: number, tj: number): boolean {
    return ti >= 0 && tj >= 0 && ti < MAP_N && tj < MAP_N && this.map.tiles[ti][tj].block === null;
  }

  /** Which object (if any) is under a tap? Only the object's own picture counts. */
  private pickAt(wx: number, wy: number): Interactable | null {
    let best: Interactable | null = null;
    let bestDepth = -Infinity;
    for (const it of this.interactables) {
      if (!it.prompt()) continue;
      let hit = false;
      let depth = 0;
      if (it.sprite && it.sprite.active && it.sprite.visible) {
        const b = it.sprite.getBounds();
        // Trim the transparent margins a little so near misses go to the floor.
        hit = wx > b.x + b.width * 0.12 && wx < b.right - b.width * 0.12 && wy > b.y + b.height * 0.08 && wy < b.bottom - 4;
        depth = it.sprite.depth;
      } else {
        const sp = toScreen(it.i, it.j);
        hit = Math.hypot(sp.x - wx, sp.y - 20 - wy) < 26;
        depth = groundDepth(it.i, it.j);
      }
      if (hit && depth > bestDepth) {
        best = it;
        bestDepth = depth;
      }
    }
    return best;
  }

  /**
   * A tap or click on the world. The floor means "walk there" (a double tap also dashes).
   * An object is only selected: the player then picks an action from the bar at the bottom.
   */
  private onWorldTap(wx: number, wy: number, double: boolean): void {
    if (this.busy || controls.modal) return;
    const hit = this.pickAt(wx, wy);
    if (hit) {
      this.select(hit);
      return;
    }
    this.deselect();
    const goal = toMap(wx, wy);
    const path = this.findPath(goal, 0);
    if (!path) {
      sfx.buzz();
      return;
    }
    if (this.free(goal.i, goal.j)) path[path.length - 1] = { i: goal.i, j: goal.j };
    this.path = path;
    this.pathTarget = null;
    this.stuckT = 0;
    const end = path[path.length - 1];
    const mp = toScreen(end.i, end.j);
    this.marker.setPosition(mp.x, mp.y).setVisible(true);
    if (double) controls.dash = true;
  }

  private select(it: Interactable): void {
    this.selected = it;
    sfx.click();
    this.placeSelection();
    bus.emit('select', it.prompt());
  }

  private deselect(): void {
    if (!this.selected) return;
    this.selected = null;
    this.selRing.setVisible(false);
    this.selArrow.setVisible(false);
    bus.emit('select', null);
  }

  private placeSelection(): void {
    const it = this.selected;
    if (!it) return;
    const g = toScreen(it.i, it.j);
    this.selRing.setPosition(g.x, g.y).setVisible(true);
    const top = it.sprite?.active ? it.sprite.getBounds().y : g.y - 60;
    const bob = Math.sin(this.time.now / 180) * 5;
    this.selArrow.setPosition(it.sprite?.active ? it.sprite.x : g.x, top - 4 + bob).setVisible(true);
  }

  /** The player pressed the action button for the selected object. */
  private onSelectAction(): void {
    const it = this.selected;
    if (!it || this.busy || controls.modal) return;
    this.deselect();
    if (Math.hypot(it.i - this.pi, it.j - this.pj) <= it.r) {
      this.clearPath();
      void this.run(() => it.action());
      return;
    }
    const path = this.findPath({ i: it.i, j: it.j }, Math.max(0.6, it.r - 0.3));
    if (!path) {
      sfx.buzz();
      return;
    }
    this.path = path;
    this.pathTarget = it;
    this.stuckT = 0;
    const end = path[path.length - 1];
    const mp = toScreen(end.i, end.j);
    this.marker.setPosition(mp.x, mp.y).setVisible(true);
  }

  /** Mól potters around his home and stops to face Pix when he comes close. */
  private updateMol(dt: number): void {
    const near = Math.hypot(this.pi - this.molPos.i, this.pj - this.molPos.j) < 1.9;
    const talking = this.busy && near;
    if (!near && !talking) {
      if (this.molWait > 0) this.molWait -= dt;
      else {
        const w = POI.molWalk[this.molWp];
        const di = w.i - this.molPos.i, dj = w.j - this.molPos.j;
        const d = Math.hypot(di, dj);
        if (d < 0.05) {
          this.molWp = (this.molWp + 1 + Math.floor(Math.random() * 2)) % POI.molWalk.length;
          this.molWait = 2 + Math.random() * 3;
        } else {
          const step = Math.min(d, 0.55 * dt);
          this.molPos.i += (di / d) * step;
          this.molPos.j += (dj / d) * step;
          const sx = di - dj;
          if (Math.abs(sx) > 0.05) this.mol.setFlipX(sx < 0);
        }
      }
    } else {
      // Turn towards Pix.
      const sx = (this.pi - this.molPos.i) - (this.pj - this.molPos.j);
      this.mol.setFlipX(sx < 0);
    }
    const m = toScreen(this.molPos.i, this.molPos.j);
    this.mol.setPosition(m.x, m.y).setDepth(groundDepth(this.molPos.i, this.molPos.j) + 2);
    if (this.molIt) {
      this.molIt.i = this.molPos.i;
      this.molIt.j = this.molPos.j;
    }
  }

  /** A* over tiles. near > 0 means any free tile within that distance of the goal will do. */
  private findPath(goal: { i: number; j: number }, near: number): { i: number; j: number }[] | null {
    const N = MAP_N;
    const si = Math.floor(this.pi), sj = Math.floor(this.pj);
    // Pick the goal tile: the tapped tile if free, otherwise the closest free tile around it.
    let gi = -1, gj = -1, best = 1e9;
    const R = Math.max(3, Math.ceil(near) + 1);
    for (let i = Math.floor(goal.i) - R; i <= Math.floor(goal.i) + R; i++) {
      for (let j = Math.floor(goal.j) - R; j <= Math.floor(goal.j) + R; j++) {
        if (!this.walkable(i, j)) continue;
        const dg = Math.hypot(i + 0.5 - goal.i, j + 0.5 - goal.j);
        if (near > 0 && dg > near + 0.5) continue;
        const score = near > 0 ? Math.hypot(i + 0.5 - this.pi, j + 0.5 - this.pj) * 0.1 + dg : dg;
        if (score < best) {
          best = score;
          gi = i;
          gj = j;
        }
      }
    }
    if (gi < 0) return null;
    if (gi === si && gj === sj) return [{ i: gi + 0.5, j: gj + 0.5 }];
    const idx = (i: number, j: number): number => i * N + j;
    const g = new Float32Array(N * N).fill(Infinity);
    const from = new Int32Array(N * N).fill(-1);
    const closed = new Uint8Array(N * N);
    const open: number[] = [idx(si, sj)];
    g[idx(si, sj)] = 0;
    const h = (i: number, j: number): number => Math.hypot(i - gi, j - gj);
    let iter = 0;
    while (open.length && iter++ < 6000) {
      let bk = 0, bf = Infinity;
      for (let k = 0; k < open.length; k++) {
        const n = open[k];
        const f = g[n] + h(Math.floor(n / N), n % N);
        if (f < bf) {
          bf = f;
          bk = k;
        }
      }
      const cur = open.splice(bk, 1)[0];
      const ci = Math.floor(cur / N), cj = cur % N;
      if (ci === gi && cj === gj) {
        const out: { i: number; j: number }[] = [];
        for (let n = cur; n !== idx(si, sj); n = from[n]) out.push({ i: Math.floor(n / N) + 0.5, j: (n % N) + 0.5 });
        return out.reverse();
      }
      closed[cur] = 1;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (!this.walkable(ni, nj)) continue;
          // No cutting corners past junk.
          if (di && dj && (!this.walkable(ci + di, cj) || !this.walkable(ci, cj + dj))) continue;
          const n = idx(ni, nj);
          if (closed[n]) continue;
          const ng = g[cur] + (di && dj ? 1.414 : 1);
          if (ng < g[n]) {
            if (g[n] === Infinity) open.push(n);
            g[n] = ng;
            from[n] = cur;
          }
        }
      }
    }
    return null;
  }

  private lineFree(a: { i: number; j: number }, b: { i: number; j: number }): boolean {
    const d = Math.hypot(b.i - a.i, b.j - a.j);
    const steps = Math.ceil(d / 0.2);
    for (let k = 1; k <= steps; k++) {
      const u = k / steps;
      if (!this.free(a.i + (b.i - a.i) * u, a.j + (b.j - a.j) * u)) return false;
    }
    return true;
  }

  private async run(fn: () => void | Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await fn();
    } finally {
      this.busy = false;
      this.refreshUI();
    }
  }

  private async talkMol(): Promise<void> {
    if (!flag('talkedMol')) {
      await say(['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7', 'i8', 'i9', 'i10'].map((k, n): Line => ({ sp: n === 1 || n === 3 ? 'pix' : 'mol', key: `mol.${k}` })));
      setFlag('talkedMol');
      saveGame();
      this.refreshUI();
      await this.molQuestions(true);
      return;
    }
    if (flag('hasModule') && !flag('returned')) {
      this.happy();
      await say([{ sp: 'mol', key: 'mol.r1' }, { sp: 'mol', key: 'mol.r2' }]);
      setFlag('returned');
      this.setBoosted(false);
      saveGame();
      this.refreshUI();
      return;
    }
    await this.molQuestions(false);
  }

  private async molQuestions(first: boolean): Promise<void> {
    let lines: Line[] = first ? [] : [{ sp: 'mol', key: 'mol.hub' }];
    for (;;) {
      const choices = first
        ? [{ id: 'bin', key: 'mol.qBin' }, { id: 'wave', key: 'mol.qWave' }, { id: 'optyma', key: 'mol.qOptyma' }, { id: 'who', key: 'mol.qWho' }, { id: 'bye', key: 'mol.qBye' }]
        : [{ id: 'hint', key: 'mol.qHint' }, { id: 'task', key: 'mol.qTask' }, { id: 'optyma', key: 'mol.qOptyma' }, { id: 'who', key: 'mol.qWho' }, { id: 'bye', key: 'mol.qBye' }];
      const pick = await ask(lines, choices);
      if (pick === 'bye') return;
      const answers: Record<string, Line> = {
        bin: { sp: 'mol', key: 'mol.aBin' },
        wave: { sp: 'mol', key: 'mol.aWave' },
        optyma: { sp: 'mol', key: 'mol.aOptyma' },
        who: { sp: 'mol', key: 'mol.aWho' },
      };
      if (pick === 'hint') {
        if (flag('frag2') && !flag('containerOpen')) setFlag('lockHint1');
        lines = [{ sp: 'mol', key: '__raw', vars: { text: currentHint() } }];
        if (!flag('containerOpen')) lines.push({ sp: 'mol', key: 'hint.scanner' });
      } else if (pick === 'task') {
        lines = [{ sp: 'mol', key: '__raw', vars: { text: currentObjective() } }];
      } else {
        lines = [answers[pick]];
      }
    }
  }

  private async usePanel(): Promise<void> {
    if (!flag('returned')) {
      await say([{ sp: 'system', key: flag('talkedMol') ? 'panel.dead' : 'panel.notYet' }]);
      return;
    }
    // Ending of chapter 1: Pix and Mól plug in together.
    sfx.plug();
    this.panel.setTexture('panel_on');
    await say([{ sp: 'mol', key: 'end.1' }, { sp: 'mol', key: 'end.2' }]);
    setFlag('escaped');
    state.chapter = 'ch1_done';
    saveGame();
    sfx.whoosh();
    this.cameras.main.flash(900, 255, 255, 255);
    this.cameras.main.shake(900, 0.01);
    this.time.delayedCall(800, () => {
      this.cameras.main.fadeOut(900, 255, 255, 255);
      this.cameras.main.once('camerafadeoutcomplete', () => {
        this.scene.stop('UI');
        this.scene.start('End');
      });
    });
    await new Promise<void>(() => {
      /* scene changes; keep busy */
    });
  }

  private async useWarden(): Promise<void> {
    if (flag('frag2')) {
      await say([{ sp: 'system', key: 'warden.done' }]);
      return;
    }
    if (state.wardenBlocks < 3) {
      await say([{ sp: 'system', key: 'warden.off' }]);
      return;
    }
    const pick = await ask([{ sp: 'system', key: 'warden.ready' }], [{ id: 'plug', key: 'prompt.plug' }, { id: 'no', key: 'hud.close' }]);
    if (pick !== 'plug') return;
    sfx.plug();
    this.warden.setTexture('warden_on');
    this.cameras.main.flash(250, 255, 200, 120);
    const d = codeDigit();
    await say([
      { sp: 'warden', key: 'warden.1' },
      { sp: 'warden', key: 'warden.2', vars: { d } },
      { sp: 'warden', key: 'warden.3' },
      { sp: 'warden', key: 'warden.4' },
    ]);
    this.warden.setTexture('warden');
    setFlag('frag2');
    saveGame();
    this.refreshUI();
    await say([{ sp: 'pix', key: 'pix.wardenThink', vars: { d } }]);
  }

  private async useLock(): Promise<void> {
    if (flag('containerOpen')) {
      await say([{ sp: 'system', key: 'container.empty' }]);
      return;
    }
    await say([{ sp: 'system', key: 'container.locked' }]);
    bus.emit('lock:open');
    await new Promise<void>((resolve) => bus.once('lock:closed', () => resolve()));
  }

  private onLockResult(code: number): void {
    if (code === state.code) {
      sfx.success();
      setFlag('containerOpen');
      setFlag('hasModule');
      this.container.setTexture('container_open');
      this.setBoosted(true);
      this.happy();
      saveGame();
      this.refreshUI();
      toast(t('toast.module'), '#00f0ff');
      this.time.delayedCall(400, () => void this.run(() => say([{ sp: 'system', key: 'container.got' }, { sp: 'pix', key: 'container.pix' }])));
    } else {
      sfx.buzz();
      setFlag('lockHint1');
      this.cameras.main.shake(200, 0.006);
      this.nearestScanner(POI.lock.i, POI.lock.j).investigate(POI.lock.i, POI.lock.j + 0.6);
    }
  }

  /** A Scanner fires a laser bolt at where Pix is now. */
  private shoot(fi: number, fj: number, ti: number, tj: number): void {
    const d = Math.hypot(ti - fi, tj - fj) || 1;
    const im = this.add.image(0, 0, 'laser');
    this.bolts.push({ i: fi, j: fj, di: (ti - fi) / d, dj: (tj - fj) / d, left: 10, im });
    sfx.laser();
  }

  private updateBolts(dt: number): void {
    const speed = 8.5;
    this.bolts = this.bolts.filter((b) => {
      const step = speed * dt;
      b.i += b.di * step;
      b.j += b.dj * step;
      b.left -= step;
      const hitJunk = this.blocksView(b.i, b.j);
      const hitPix = !this.dead && Math.hypot(b.i - this.pi, b.j - this.pj) < 0.42 && !inCave(this.pi, this.pj);
      if (hitPix) this.damage();
      if (hitPix || hitJunk || b.left <= 0) {
        const p = toScreen(b.i, b.j);
        const spark = this.add.image(p.x, p.y - 40, 'laser').setScale(0.6).setDepth(b.im.depth).setAngle(Math.random() * 180);
        this.tweens.add({ targets: spark, scale: 0, alpha: 0, duration: 220, onComplete: () => spark.destroy() });
        b.im.destroy();
        return false;
      }
      const p = toScreen(b.i, b.j);
      const s = toScreen(b.i + b.di, b.j + b.dj);
      b.im.setPosition(p.x, p.y - 40).setRotation(Math.atan2(s.y - p.y, s.x - p.x)).setDepth(groundDepth(b.i, b.j) + 8);
      return true;
    });
  }

  /** Pix is hit by a laser or rammed by a Scanner. */
  private damage(): void {
    if (this.invulnT > 0 || this.dead) return;
    this.invulnT = 1.2;
    state.energy = Math.max(0, state.energy - 1);
    sfx.caught();
    this.cameras.main.flash(250, 255, 40, 70);
    this.cameras.main.shake(180, 0.006);
    this.refreshUI();
    if (state.energy <= 0) {
      this.gameOver();
      return;
    }
    toast(t('toast.hit'), '#ff5470');
    saveGame();
  }

  private gameOver(): void {
    this.dead = true;
    this.busy = true;
    this.clearPath();
    bus.emit('alarm', false);
    for (const b of this.bolts) b.im.destroy();
    this.bolts = [];
    this.player.setTint(0xff4060);
    this.tweens.add({ targets: this.player, alpha: 0.15, angle: 90, duration: 900 });
    // The level starts over, so a "Continue" from the menu also starts from the beginning.
    restartLevel();
    this.time.delayedCall(1000, () => bus.emit('gameover'));
  }

  private happy(): void {
    this.happyT = 2.5;
  }

  // ------------------------------------------------------------- movement

  private isBlocked(i: number, j: number): boolean {
    const ti = Math.floor(i), tj = Math.floor(j);
    if (ti < 0 || tj < 0 || ti >= MAP_N || tj >= MAP_N) return true;
    return this.map.tiles[ti][tj].block !== null;
  }

  private blocksView(i: number, j: number): boolean {
    const ti = Math.floor(i), tj = Math.floor(j);
    if (ti < 0 || tj < 0 || ti >= MAP_N || tj >= MAP_N) return true;
    const b = this.map.tiles[ti][tj].block;
    return b !== null && b !== 'cliff';
  }

  private free(i: number, j: number): boolean {
    const r = PLAYER_RADIUS;
    return !this.isBlocked(i - r, j - r) && !this.isBlocked(i + r, j - r) && !this.isBlocked(i - r, j + r) && !this.isBlocked(i + r, j + r);
  }

  private placePlayer(): void {
    const p = toScreen(this.pi, this.pj);
    const depth = groundDepth(this.pi, this.pj) + 3;
    this.player.setPosition(p.x, p.y).setDepth(depth);
    this.outline.setPosition(p.x, p.y);
    this.carried.setPosition(p.x, p.y - 84).setDepth(depth + 1);
  }

  update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    const k = this.keys;
    const c = this.cursors!;
    let dx = 0, dy = 0;
    const locked = this.busy || controls.modal;
    if (!locked) {
      if (k.A.isDown || c.left.isDown) dx -= 1;
      if (k.D.isDown || c.right.isDown) dx += 1;
      if (k.W.isDown || c.up.isDown) dy -= 1;
      if (k.S.isDown || c.down.isDown) dy += 1;
      dx += controls.joyX;
      dy += controls.joyY;
    }
    let mag = Math.min(1, Math.hypot(dx, dy));
    // Keyboard or joystick input cancels walking to a tapped spot.
    let pathDir: { di: number; dj: number } | null = null;
    if (mag > 0.1 && this.path.length) this.clearPath();
    if (!locked && mag <= 0.1 && this.path.length) {
      const here = { i: this.pi, j: this.pj };
      while (this.path.length > 1 && this.lineFree(here, this.path[1])) this.path.shift();
      const w = this.path[0];
      const d = Math.hypot(w.i - this.pi, w.j - this.pj);
      if (d < 0.12) {
        this.path.shift();
        if (!this.path.length) {
          const it = this.pathTarget;
          this.clearPath();
          if (it && Math.hypot(it.i - this.pi, it.j - this.pj) <= it.r + 0.2) void this.run(() => it.action());
        }
      } else {
        pathDir = { di: (w.i - this.pi) / d, dj: (w.j - this.pj) / d };
        mag = 1;
      }
    }
    const usePressed = Phaser.Input.Keyboard.JustDown(k.E) || Phaser.Input.Keyboard.JustDown(k.ENTER) || consumeUse();
    const dashPressed = Phaser.Input.Keyboard.JustDown(k.SPACE) || Phaser.Input.Keyboard.JustDown(k.SHIFT) || consumeDash();

    this.dashCd -= dt;
    this.dashT -= dt;
    if (dashPressed && !locked && this.dashCd <= 0 && mag > 0.1) {
      this.dashT = 0.18;
      this.dashCd = 0.9;
      sfx.dash();
    }

    if (mag > 0.1) {
      const dir = pathDir ?? screenDirToMap(dx, dy);
      const speed = PLAYER_SPEED * mag * (this.dashT > 0 ? 3.2 : 1);
      const oi = this.pi, oj = this.pj;
      const ni = this.pi + dir.di * speed * dt;
      const nj = this.pj + dir.dj * speed * dt;
      if (this.free(ni, this.pj)) this.pi = ni;
      if (this.free(this.pi, nj)) this.pj = nj;
      if (pathDir) {
        const sx = dir.di - dir.dj;
        if (Math.abs(sx) > 0.3) this.facingLeft = sx < 0;
        // Give up if something blocks the way.
        const moved = Math.hypot(this.pi - oi, this.pj - oj);
        this.stuckT = moved < speed * dt * 0.2 ? this.stuckT + dt : 0;
        if (this.stuckT > 0.4) this.clearPath();
      } else if (Math.abs(dx) > 0.2) this.facingLeft = dx < 0;
      this.walkT += dt;
      if (this.walkT > 0.14) {
        this.walkT = 0;
        this.frame = 1 - this.frame;
      }
    } else {
      this.frame = 0;
    }

    // Face animation.
    this.happyT -= dt;
    this.blinkT -= dt;
    if (this.happyT > 0) this.face = '_happy';
    else if (this.blinkT < 0) {
      this.face = '_blink';
      if (this.blinkT < -0.12) this.blinkT = 2 + Math.random() * 3;
    } else this.face = '';
    this.player.setTexture(`pix_${this.frame}${this.face}`).setFlipX(this.facingLeft);
    this.outline.setFlipX(this.facingLeft);
    this.carried.setVisible(!!state.carryingBlock);
    this.placePlayer();

    this.updateCave(dt);
    this.updateMol(dt);
    if (this.selected) {
      if (!this.selected.prompt()) this.deselect();
      else this.placeSelection();
    }
    if (this.motes) {
      const cam = this.cameras.main;
      this.motes.setPosition(cam.midPoint.x, cam.midPoint.y);
    }
    this.updateOutline();
    this.collectBits();
    this.updateCheckpoints();
    this.updateEdgeTrigger();
    for (const sc of this.scanners) sc.update(locked ? 0 : dt);
    if (!locked) this.updateBolts(dt);
    this.invulnT -= dt;
    this.player.setAlpha(this.dead ? this.player.alpha : this.invulnT > 0 && Math.floor(this.invulnT * 12) % 2 === 0 ? 0.35 : 1);
    // Mól patches Pix up whenever he comes home to the cave.
    const home = caveAt(this.pi, this.pj) === 'mol';
    if (home && !this.wasInCave && state.energy < MAX_ENERGY && !this.dead) {
      state.energy = MAX_ENERGY;
      sfx.pickup();
      toast(t('toast.healed'), '#7dff6b');
      this.refreshUI();
    }
    this.wasInCave = home;

    // Interaction prompt.
    let best: Interactable | null = null;
    let bestScore = -1e9;
    let label: string | null = null;
    if (!locked) {
      for (const it of this.interactables) {
        const d = Math.hypot(it.i - this.pi, it.j - this.pj);
        if (d > it.r) continue;
        const pr = typeof it.priority === 'function' ? it.priority() : it.priority ?? 1;
        const score = pr * 10 - d;
        if (score < bestScore) continue;
        const p = it.prompt();
        if (!p) continue;
        best = it;
        bestScore = score;
        label = p;
      }
    }
    if (label !== this.currentPrompt) {
      this.currentPrompt = label;
      bus.emit('prompt', label);
    }
    if (usePressed && best && !locked) {
      const it = best;
      void this.run(() => it.action());
    }

    if (this.dead) return;
    state.pos = { i: this.pi, j: this.pj };
    this.lastSave += dt;
    if (this.lastSave > 10) {
      this.lastSave = 0;
      saveGame();
    }
  }

  private updateCave(dt: number): void {
    const here = caveAt(this.pi, this.pj);
    for (const c of POI.caves) {
      const target = here === c.id ? 0 : 1;
      let a = this.caveAlpha.get(c.id) ?? 1;
      if (Math.abs(a - target) <= 0.001) continue;
      a += (target - a) * Math.min(1, dt * 7);
      if (Math.abs(a - target) < 0.01) a = target;
      this.caveAlpha.set(c.id, a);
      for (const im of this.caveImages.get(c.id) ?? []) im.setAlpha(a);
    }
  }

  /** Show Pix's outline when a tall object hides him. */
  private updateOutline(): void {
    const pd = this.player.depth;
    const px = this.player.x, py = this.player.y;
    let hidden = false;
    const ti0 = Math.floor(this.pi), tj0 = Math.floor(this.pj);
    for (let i = ti0 - 1; i <= ti0 + 3 && !hidden; i++) {
      for (let j = tj0 - 1; j <= tj0 + 3 && !hidden; j++) {
        if (i < 0 || j < 0 || i >= MAP_N || j >= MAP_N) continue;
        const tile = this.map.tiles[i][j];
        if (!tile.tex || tile.block === 'cliff') continue;
        if (tile.cave && tile.caveId && (this.caveAlpha.get(tile.caveId) ?? 1) < 0.5) continue;
        const h = HEIGHTS[tile.tex] ?? 0;
        if (h < 45) continue;
        if (blockDepth(i, j) <= pd) continue;
        // Screen-space overlap between Pix (about 50 x 85 px) and the block.
        const c = toScreen(i + 0.5, j + 0.5);
        const overlapX = Math.abs(c.x - px) < HALF_W + 18;
        const top = c.y - h - HALF_H, bottom = c.y + HALF_H;
        const overlapY = py - 20 > top && py - 70 < bottom;
        if (overlapX && overlapY && py < c.y + HALF_H) hidden = true;
      }
    }
    this.outline.setVisible(hidden);
  }

  private collectBits(): void {
    for (const b of this.map.bits) {
      const im = this.bitImages.get(b.id);
      if (!im) continue;
      if (Math.hypot(b.i - this.pi, b.j - this.pj) < 0.6) {
        state.collected.push(b.id);
        state.bits += 1;
        this.bitImages.delete(b.id);
        sfx.pickup();
        this.tweens.add({ targets: im, y: im.y - 30, alpha: 0, duration: 300, onComplete: () => im.destroy() });
        this.refreshUI();
      }
    }
  }

  private updateCheckpoints(): void {
    for (const cp of POI.checkpoints) {
      if (Math.hypot(cp.i - this.pi, cp.j - this.pj) < cp.r) {
        if (state.checkpoint.i !== cp.i || state.checkpoint.j !== cp.j) {
          state.checkpoint = { i: cp.i, j: cp.j };
          saveGame();
        }
      }
    }
  }

  private updateEdgeTrigger(): void {
    if (flag('edgeSeen') || this.busy) return;
    if (this.pi > 42.5 && this.pj > 7 && this.pj < 18) {
      setFlag('edgeSeen');
      void this.run(() => say([{ sp: 'system', key: 'edge.view' }]));
    }
  }

  private refreshUI(): void {
    bus.emit('hud:refresh');
  }
}
