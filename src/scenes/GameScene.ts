import Phaser from 'phaser';
import { MAP_N, WORLD_N, MAX_ENERGY, PLAYER_RADIUS, PLAYER_SPEED, WALL_H, HALF_W, HALF_H } from '../config';
import { ORIGINS, HEIGHTS } from '../art/canvas';
import { blockDepth, groundDepth, screenDirToMap, toMap, toScreen } from '../iso';
import { buildMap, caveAt, HEAP_TEX, TALL_TEX, inCave, inRoom, inSafeZone, POI, ROOM_MARGIN, ROOM_SIZE, roomAt, type BinMap } from '../world/map';
import { BUILDING_ART, HEAP_ART, WALL_HU, WALL_STYLE } from '../art/wallArt';
import { fixtures } from '../art/foundry';
import { FIXTURES3D } from '../art/fixtures3d';
import { Scanner } from '../world/Scanner';
import { state, flag, setFlag, saveGame, codeDigit, restartLevel } from '../systems/state';
import { controls, consumeDash, consumeUse } from '../systems/controls';
import { ask, say, toast, keypad, type Line } from '../systems/dialogue';
import { bus } from '../systems/bus';
import { sfx, setRain } from '../systems/audio';
import { currentHintKey, currentObjective } from '../systems/quest';
import { t } from '../i18n';
import { PIX_SCALE, type PixDir } from './BootScene';

/** One tile column of a wall: its lower (detailed) and upper picture. */
interface WallPiece {
  i: number;
  j: number;
  side: 'L' | 'R';
  lo: Phaser.GameObjects.Image;
  up?: Phaser.GameObjects.Image;
  /** Bottom-left corner of the face on screen. */
  x: number;
  y: number;
}

/** Wall pieces, caps and the doorway of one cave: cut away while Pix is inside. */
interface CaveCut {
  walls: WallPiece[];
  doors: Phaser.GameObjects.Image[];
}

/** Tiles per culling chunk. */
const CULL = 8;
const salvage = ['data_archive','tipped_server','gpu_stack','broken_printer','heap_monitors','board_bench'];

/** Blend two colours (0 = a, 1 = b). */
function shade(a: number, b: number, k: number): number {
  const ch = (s: number): number => {
    const x = (a >> s) & 255, y = (b >> s) & 255;
    return Math.round(x + (y - x) * k) << s;
  };
  return ch(16) | ch(8) | ch(0);
}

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
  private player!: Phaser.GameObjects.Sprite;
  private outline!: Phaser.GameObjects.Sprite;
  private facing: PixDir = 'down';
  private dashAnimT = 0;
  private carried!: Phaser.GameObjects.Image;
  private mol!: Phaser.GameObjects.Sprite;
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
  private groundLayer?: Phaser.GameObjects.Layer;
  private decalLayer?: Phaser.GameObjects.Layer;
  private caveCut = new Map<string, CaveCut>();
  /** LEDs woven into junk heaps: slow, impulsive flashes, animated only while visible. */
  private heapLeds: { im: Phaser.GameObjects.Image; period: number; off: number; max: number }[] = [];
  private cullChunks = new Map<number, Phaser.GameObjects.Image[]>();
  private cullAt = { x: 1e9, y: 1e9, w: 0 };
  private caveAlpha = new Map<string, number>();
  private sprites = new Map<string, Phaser.GameObjects.Image>();
  private selected: Interactable | null = null;
  private selRing!: Phaser.GameObjects.Image;
  private selArrow!: Phaser.GameObjects.Image;
  /** Glowing outline and soft shine on the selected object itself. */
  private selGlow!: Phaser.GameObjects.Image;
  private selShine!: Phaser.GameObjects.Image;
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
  private dashT = 0;
  private dashCd = 0;
  private busy = false;
  private facingLeft = false;
  private currentPrompt: string | null = null;
  private lastSave = 0;
  private secretDoor: Phaser.GameObjects.Image | null = null;
  private secretParts: Phaser.GameObjects.Image[] = [];
  private chestImg: Phaser.GameObjects.Image | null = null;
  private catImages = new Map<string, Phaser.GameObjects.Sprite>();
  private catLast = new Map<string, { x: number; y: number; t: number; up: boolean; left: boolean }>();
  private catWander = new Map<string, { i: number; j: number; ti: number; tj: number; wait: number }>();
  private catClock = 0;
  private officeBlock = new Set<number>();
  /** Floor right against the lift and the exit door: Pix stops in front of them, never inside them. */
  private fixedBlock = new Set<number>();
  /** Mól is walking away from the camera (back view). */
  private molAway = false;
  private officeReachSig = '';
  private lifts: { cabin: Phaser.GameObjects.Image; leaves: Phaser.GameObjects.Image }[] = [];
  private riding = false;
  private trail: { i: number; j: number }[] = [];
  private raining = false;
  private rainLevel = 0;
  private weatherT = 60;
  private rain?: Phaser.GameObjects.Particles.ParticleEmitter;
  private rainShade?: Phaser.GameObjects.Rectangle;
  private rippleT = 0;

  constructor() {
    super('Game');
  }

  create(): void {
    this.caveCut.clear();
    this.lifts = [];
    this.riding = false;
    this.cullChunks.clear();
    this.heapLeds = [];
    this.cullAt = { x: 1e9, y: 1e9, w: 0 };
    this.caveAlpha.clear();
    for (const c of POI.caves) {
      this.caveCut.set(c.id, { walls: [], doors: [] });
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
    this.secretDoor = null;
    this.secretParts = [];
    this.chestImg = null;
    this.catImages.clear();
    this.catWander.clear();
    this.catLast.clear();
    this.catClock = this.time.now;
    this.trail = [];
    this.cameras.main.setBackgroundColor('#07040f');
    this.map = buildMap(flag('secretOpen'));
    this.pi = state.pos.i;
    this.pj = state.pos.j;
    {
      // Keep old saves on the same floor when a new obstacle occupies the saved position.
      if (!this.free(this.pi, this.pj)) {
        const floor = roomAt(this.pi, this.pj);
        const cave = caveAt(this.pi, this.pj);
        let nearest: {i:number; j:number} | undefined;
        let distance = Infinity;
        for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) {
          const i = Math.floor(this.pi) + x + .5, j = Math.floor(this.pj) + y + .5;
          const d = Math.hypot(i - this.pi, j - this.pj);
          if (d < distance && roomAt(i,j) === floor && caveAt(i,j) === cave && this.free(i,j)) {
            nearest = {i,j}; distance = d;
          }
        }
        const room = POI.rooms[floor];
        const safe = nearest ?? (room ? {i: room.i0 + 1.5, j: room.j0 + 7.5} : POI.spawn);
        this.pi = safe.i; this.pj = safe.j;
        state.pos = {...safe}; saveGame();
      }
    }

    this.buildWorld();
    this.buildActors();
    this.buildInteractables();
    this.buildAmbience();
    this.buildWeather();
    this.registry.set('binmap', this.map);

    const cam = this.cameras.main;
    const minX = -WORLD_N * HALF_W - 40;
    cam.setBounds(minX, -WALL_H - 60, WORLD_N * 2 * HALF_W + 80, WORLD_N * 2 * HALF_H + WALL_H + 200);
    this.placePlayer();
    this.roomCamera(0, true);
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
      setRain(0, false);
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
    const im = this.add.image(x, y, tex).setOrigin(o[0], o[1]).setDepth(depth);
    // Flat ground pictures live in their own layers: they never need sorting against the actors.
    if (depth === -1000000) this.groundLayer?.add(im);
    else if (depth === -900000) this.decalLayer?.add(im);
    return im;
  }

  /** A junk heap picture plus the LEDs woven into it (composed heaps only). */
  private heap(tex: string, x: number, y: number, depth: number, i: number, j: number, flip: boolean, scale = 1, tint?: number, ledMax = 1, ledCount = 4): Phaser.GameObjects.Image {
    const im = this.img(tex, x, y, depth).setScale(scale).setFlipX(flip);
    if (tint !== undefined) im.setTint(tint);
    this.cull(im, i, j);
    const art = HEAP_ART[tex];
    if (!art) return im;
    let h = (i * 92821 + j * 68917 + 13) >>> 0;
    const next = (): number => {
      h = (h * 1103515245 + 12345) >>> 0;
      return (h >>> 8) / 16777216;
    };
    for (const [lx, ly, col] of art.leds.slice(0, ledCount)) {
      const dx = (lx - art.o[0]) * (flip ? -1 : 1) * scale;
      const dy = (ly - art.o[1]) * scale;
      const led = this.add.image(x + dx, y + dy, 'ledglow').setTint(Phaser.Display.Color.HexStringToColor(col).color)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(depth + 0.3).setScale((0.5 + next() * 0.35) * scale).setAlpha(0.1);
      this.cull(led, i, j);
      this.heapLeds.push({ im: led, period: 2200 + next() * 4200, off: next() * 9000, max: ledMax * (0.75 + next() * 0.25) });
    }
    return im;
  }

  /** Heap LEDs: a quick flash, then a slow fade, then a dim rest. */
  private updateHeapLeds(time: number): void {
    for (const l of this.heapLeds) {
      if (!l.im.visible) continue;
      const t = ((time + l.off) % l.period) / l.period;
      const a = t < 0.05 ? t / 0.05 : t < 0.45 ? Math.exp(-(t - 0.05) * 9) : 0;
      l.im.setAlpha(0.22 + a * l.max * 0.78);
    }
  }

  /** Office furniture beyond the walkable floor gets a little darker with distance. */
  private officeShade(i: number, j: number, rm: { i0: number; j0: number }): number {
    const d = Math.max(i - (rm.i0 + ROOM_SIZE), j - (rm.j0 + ROOM_SIZE), 0);
    return shade(0xe4e6f2, 0x6a6e86, Math.min(1, d / ROOM_MARGIN));
  }

  /**
   * Long furniture along i (tiles i0..i0+w-1 in row j0), cut into one screen slice per tile so each
   * slice sorts with its own tile, like the walls.
   */
  private slicedProp(tex: string, i0: number, j0: number, w: number, tint?: number): void {
    const c = toScreen(i0 + w / 2, j0 + 0.5);
    const o = ORIGINS[tex] ?? [0.5, 0.5];
    const src = this.textures.get(tex).getSourceImage();
    const left = c.x - o[0] * src.width;
    for (let k = 0; k < w; k++) {
      const xL = k === 0 ? left : toScreen(i0 + k, j0 + 1).x;
      const xR = k === w - 1 ? left + src.width : toScreen(i0 + k + 1, j0 + 1).x;
      const im = this.img(tex, c.x, c.y, blockDepth(i0 + k, j0)).setCrop(xL - left, 0, xR - xL, src.height);
      if (tint !== undefined) im.setTint(tint);
      this.cull(im, i0 + k, j0);
    }
  }

  private buildWorld(): void {
    const { tiles } = this.map;
    this.groundLayer = this.add.layer().setDepth(-1000000);
    this.decalLayer = this.add.layer().setDepth(-900000);
    const N = WORLD_N;
    // Ground layer. A soft, slow change of brightness keeps the sand from looking tiled.
    const noise = (i: number, j: number): number =>
      0.5 + 0.25 * Math.sin(i * 0.37 + j * 0.11) + 0.15 * Math.sin(j * 0.29 - i * 0.07 + 1.3) + 0.1 * Math.sin((i + j) * 0.83);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const tile = tiles[i][j];
        if (tile.block === 'void' || !tile.floor) continue;
        if (tile.block === 'wall' && !tile.cave) continue;
        // Draw the underlying floor even beneath the cutaway wall.
        const c = toScreen(i + 0.5, j + 0.5);
        const office = i >= MAP_N && roomAt(i,j) >= 0;
        const circuit = tile.cave || office;
        const tileKey = circuit ? 'pcb-' + (i % 4) + '-' + (j % 4) : tile.floor;
        const fl = this.img(tileKey, c.x, c.y, -1000000);
        this.cull(fl, i, j);
        if (office && !tile.outside && tile.floor !== 'floor_office') {
          this.cull(this.img(tile.floor, c.x, c.y, -900000), i, j);
        }
        if (tile.outside) {
          // Office floor outside the room gets darker with distance.
          const rm = POI.rooms[roomAt(i, j)];
          if (rm) fl.setTint(this.officeShade(i + 0.5, j + 0.5, rm));
          continue;
        }
        if (tile.block === 'cliff') {
          fl.setTint(0x8c8ca4);
          continue;
        }
        if (tile.cave || i >= MAP_N) continue;
        const n = noise(i, j);
        let tint = shade(0xffffff, 0xa8a4c0, 1 - n);
        if (tile.zone === 'cables') tint = 0xa8dcff;
        else if (tile.zone === 'shards') tint = 0xffb8ec;
        fl.setTint(tint);
      }
    }
    this.drawDeckTraces();
    // Decorations.
    for (const d of this.map.decor) {
      const p = toScreen(d.i, d.j);
      if (d.tex === 'shelf') {
        // Shelf hangs flat on the cave's back wall.
        const sh = this.img('cave_file_shelf', p.x, p.y - 46, blockDepth(Math.floor(d.i), 0) + 1).setOrigin(.5,.84).setDisplaySize(93,63);
        this.cull(sh, d.i, d.j);
        continue;
      }
      const rm = d.i >= MAP_N ? POI.rooms[roomAt(d.i, d.j)] : undefined;
      const outside = !!rm && (d.i >= rm.i0 + ROOM_SIZE + 0.5 || d.j >= rm.j0 + ROOM_SIZE + 0.5);
      if (d.foot) {
        this.slicedProp(d.tex, d.foot.i, d.foot.j, d.foot.w, outside && rm ? this.officeShade(d.i, d.j, rm) : undefined);
        continue;
      }
      const im = this.img(d.tex, p.x, p.y, d.flat ? -900000 : groundDepth(d.i, d.j));
      if (d.tex.startsWith('part')) im.setDepth(groundDepth(d.i, d.j) + 2);
      if (outside && rm) im.setTint(this.officeShade(d.i, d.j, rm));
      if (d.tex.startsWith('dust')) im.setAlpha(0.8);
      if (d.tex === 'puddle') this.tweens.add({ targets: im, alpha: 0.45, duration: 1400 + Math.random() * 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      if (d.inspect) this.sprites.set(`decor${d.i}_${d.j}`, im);
      else this.cull(im, d.i, d.j);
    }
    this.buildSurroundings();

    // Heaps and tall junk (walls, the office building and the office rooms have their own art).
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const tile = tiles[i][j];
        if (!tile.tex || !/^j?(heap|tall)_/.test(tile.tex)) continue;
        const c = toScreen(i + 0.5, j + 0.5);
        const h = ((i*92821) ^ (j*68917)) >>> 0;
        if (tile.block === 'heap' && h % 5 < 3) {
          const im = this.img(salvage[(h >>> 6) % salvage.length], c.x, c.y, blockDepth(i,j));
          const scale = Math.min(1.15, 112/im.width);
          im.setScale(scale).setFlipX((h & 32) !== 0);
          this.cull(im,i,j);
        } else {
          this.heap(tile.tex, c.x, c.y, blockDepth(i, j), i, j, ((i * 31 + j * 17) & 4) !== 0);
        }
      }
    }
    this.buildWalls();
    this.buildBuilding();
    this.buildRoomWalls();
    // The light inside each cave.
    for (const cv of POI.caves) {
      if (cv.id === 'mol') continue;
      const lp = toScreen((cv.i0 + cv.i1 + 1) / 2, (cv.j0 + cv.j1 + 1) / 2);
      const gl = this.add.image(lp.x, lp.y, cv.id === 'server' ? 'server_glow' : 'cave_glow').setDepth(-899000).setScale(1.3);
      if (cv.id === 'secret') gl.setTint(0x9dff8a);
    }
    this.buildMolHome();
  }

  /** Copper buses branch from the equipment onto each deck. Coordinates follow its floor plane. */
  private drawDeckTraces(): void {
    const g = this.add.graphics().setDepth(-950000);
    type Route = [number,number][];
    const run = (i0:number,j0:number,route:Route,colour:number) => {
      for (let lane=0; lane<3; lane++) {
        const pts = route.map(([i,j]) => toScreen(i0+i+lane*.095,j0+j-lane*.095));
        for (const [width,ink] of [[4,0x172e37],[1.6,colour]]) {
          g.lineStyle(width,ink,.78).beginPath().moveTo(pts[0].x,pts[0].y);
          for (const p of pts.slice(1)) g.lineTo(p.x,p.y);
          g.strokePath();
        }
        for (const p of [pts[0],pts[pts.length-1]]) {
          g.fillStyle(0x1d333a).fillEllipse(p.x,p.y,8,4);
          g.lineStyle(1.5,colour,.85).strokeEllipse(p.x,p.y,8,4);
        }
      }
    };
    POI.rooms.forEach((room,f) => {
      const copper = [0x9d7f5f,0x87998d,0x8e829d][f];
      run(room.i0,room.j0,[[5.5,2.5],[5.5,4.5],[7,6],[7,10+f],[9,12+f],[13,12+f]],copper);
      run(room.i0,room.j0,[[.5,8.8],[2.3,8.8],[3.6,10.1],[3.6,14.5],[6.3,17.2],[7.8,17.2]],0x4a9898);
      run(room.i0,room.j0,[[16.5,4.6],[16.5,7.5],[14.7,9.3],[14.7,10.8]],copper);
    });
    for (const cave of POI.caves) {
      const w=cave.i1-cave.i0+1,h=cave.j1-cave.j0+1;
      run(cave.i0,cave.j0,[[1,.5],[1,2],[2,3],[w*.55,3],[w*.55+1,4],[w*.55+1,h-.8]],0xaf875f);
      run(cave.i0,cave.j0,[[w-.7,1.4],[w-2,1.4],[w-3,2.4],[w-3,h-1.6]],0x538f94);
    }
  }

  /** Warm pools of light in Mól's home. */
  private buildMolHome(): void {
    for (const [li, lj, sc] of [[8, 3.5, 1.25], [14, 3.5, 1.25], [11.5, 6.8, 1.4]] as const) {
      const lp = toScreen(li, lj);
      this.add.image(lp.x, lp.y, 'cave_glow').setDepth(-899000).setScale(sc);
    }
    const processor = toScreen(11.5,5.5);
    this.img('office_cpu_panel',processor.x,processor.y,-900000);
    // Cables along the floor and a few cosy bits.
    const deco: [string, number, number][] = [['cable', 6.4, 5.4], ['paper', 15.6, 4.6], ['cable', 16.8, 7.6], ['dust_1', 12.4, 7.8], ['puddle', 6.2, 2.4]];
    for (const [tex, i, j] of deco) {
      const q = toScreen(i, j);
      this.img(tex, q.x, q.y, -900000).setAlpha(tex === 'puddle' ? 0.5 : 0.9);
    }
  }

  // ------------------------------------------------------------- walls

  /**
   * One wall run: tiles in screen order (left to right). L faces look towards +j (the run goes along i),
   * R faces look towards +i (the run goes along j, j decreasing). Each tile shows one 44 px column of a
   * 4-tile segment texture, so every tile sorts on its own depth. Returns the pieces made for each tile.
   */
  private wallRun(side: 'L' | 'R', style: string, tiles: { i: number; j: number }[], seed: number, opts: { leds?: boolean; uppers?: boolean; fade?: boolean } = {}): WallPiece[] {
    const art = WALL_STYLE[style];
    const out: WallPiece[] = [];
    this.mountFixtures(side,style,tiles,seed);
    for (let s = 0; s * 4 < tiles.length; s++) {
      const phase = (s + seed) & 1;
      const loKey = ['skin',style,side,0,phase].join('-');
      const upKey = ['skin',style,side,1,phase].join('-');
      for (let k = 0; k < 4 && s * 4 + k < tiles.length; k++) {
        const t = tiles[s * 4 + k];
        // Bottom-left corner of this tile's face.
        const c = side === 'L' ? toScreen(t.i, t.j + 1) : toScreen(t.i + 1, t.j + 1);
        const x0 = c.x - k * 44;
        const y0 = side === 'L' ? c.y - k * 22 : c.y + k * 22;
        const depth = blockDepth(t.i, t.j) - (style === 'office' ? 10000 : 0);
        const lo = this.add.image(x0, y0, loKey).setOrigin(0, side === 'L' ? art.h / (art.h + 88) : 1).setDepth(depth);
        lo.setCrop(k * 44, 0, 44, art.h + 88);
        let upIm: Phaser.GameObjects.Image | undefined;
        if (opts.uppers !== false) {
          upIm = this.add.image(x0, y0 - art.h, upKey).setOrigin(0, side === 'L' ? WALL_HU / (WALL_HU + 88) : 1).setDepth(depth);
          upIm.setCrop(k * 44, 0, 44, WALL_HU + 88);
          this.cull(upIm, t.i, t.j);
        }
        // Past the edge of the Bin the walls sink into the dark like the junk field.
        const far = opts.fade ? Math.min(1, Math.max(0, Math.max(t.i, t.j) - (MAP_N - 1)) / 24) : 0;
        if (far > 0) {
          const tint = shade(0xffffff, 0x262636, far);
          lo.setTint(tint);
          upIm?.setTint(tint);
        }
        this.cull(lo, t.i, t.j);
        const piece: WallPiece = { i: t.i, j: t.j, side, lo, up: upIm, x: c.x, y: c.y };
        out.push(piece);
      }
    }
    return out;
  }

  /** Reserve several adjacent faces for a single mounted object. Clip only for depth sorting. */
  private mountFixtures(side: 'L'|'R', style: string, tiles: {i:number;j:number}[], seed: number): void {
    // No graphics cards or big leaning screens in the office, no graphics cards in the caves.
    const caveFace = tiles.some(t => POI.caves.some(c => t.i >= c.i0-1 && t.i <= c.i1+1 && t.j >= c.j0-1 && t.j <= c.j1+1));
    // Office walls only carry the small file posters (no cables, vents or boards); the circuit board is gone everywhere.
    const order = style === 'office' ? ['files','excel'] :
      ['turbine','loom','display','fracture','vent','gpu','html'].filter(n => !(n === 'gpu' && (caveFace || style === 'cave')));
    let variant = (seed + (side === 'R' ? 3 : 0)) % order.length;
    let k = 1 + seed % 3;
    while (k < tiles.length) {
      const name = order[variant];
      const [w,h,frames] = fixtures[name];
      const span = Math.ceil(w / 44);
      if (k+span > tiles.length) break;
      const run = tiles.slice(k,k+span);
      const protectedFace = run.some(t => this.map.tiles[t.i]?.[t.j]?.cave === 'front' ||
        POI.rooms.some(r => side === 'R' && t.i === r.i0-1 && (Math.abs(t.j-r.j0-7)<=2 || Math.abs(t.j-r.j0-2)<=2)));
      if (protectedFace || !this.faceClear(side, run)) { k++; continue; }
      const first = run[0];
      const base = side === 'L' ? toScreen(first.i,first.j+1) : toScreen(first.i+1,first.j+1);
      const m = FIXTURES3D[name + '-' + side];
      // Top-left of the original wall picture, then the padding the depth added around it.
      const y = base.y - m.bottom - h - (side === 'R' ? w/2 : 0) - m.padT;
      const x = base.x - m.padL;
      // On screen the picture must not touch anything standing on the floor (a desk far out can still cover it).
      if (this.fixtureHitsProp(x + 4, y + 4, m.fw - 8, m.fh - 8)) { k++; continue; }
      const key = 'fixture3d-'+name+'-'+side;
      if (frames > 1 && !this.anims.exists(key)) {
        this.anims.create({key,frames:this.anims.generateFrameNumbers(key,{start:0,end:frames-1}),
          frameRate:name==='turbine'?13:5,repeat:-1});
      }
      run.forEach((t,n) => {
        const obj = this.add.sprite(x,y,key,0).setOrigin(0)
          .setDepth(blockDepth(t.i,t.j) + .5 - (style === 'office' ? 10000 : 0));
        if (frames>1) obj.play({key,startFrame:seed%frames});
        // One slice per wall tile so each sorts with its tile; the outer slices take the padding.
        const x0 = n === 0 ? 0 : m.padL + n*44;
        const x1 = n === run.length-1 ? m.fw : m.padL + (n+1)*44;
        obj.setCrop(x0,0,x1-x0,m.fh);
        this.cull(obj as unknown as Phaser.GameObjects.Image, t.i, t.j);
      });
      k += span + 3 + (seed + variant*3) % 5;
      variant = (variant+1) % order.length;
    }
  }

  /** Tiles taken by anything standing (props, furniture, standing decor, items, NPC homes). */
  private standing?: Set<number>;

  /**
   * Is the floor in front of these wall faces free, so a mounted or leaning piece never touches a desk,
   * a bed or a crate? Checks three rows out from the wall and one tile past each end of the run.
   */
  private faceClear(side: 'L'|'R', run: {i:number;j:number}[]): boolean {
    if (!this.standing) {
      const s = new Set<number>();
      const add = (i: number, j: number): void => { s.add(Math.floor(i)*1000 + Math.floor(j)); };
      this.map.tiles.forEach((col, i) => col.forEach((t, j) => { if (t && t.block && t.block !== 'wall') add(i, j); }));
      for (const d of this.map.decor) if (!d.flat) {
        add(d.i, d.j);
        if (d.foot) for (let a = 0; a < d.foot.w; a++) add(d.foot.i + a, d.foot.j);
      }
      for (const it of POI.items) add(it.i, it.j);
      add(POI.mol.i, POI.mol.j);
      this.standing = s;
    }
    const st = this.standing;
    const ends = side === 'L'
      ? [{i: run[0].i-1, j: run[0].j}, {i: run[run.length-1].i+1, j: run[0].j}]
      : [{i: run[0].i, j: run[0].j+1}, {i: run[0].i, j: run[run.length-1].j-1}];
    for (const t of [...run, ...ends]) {
      for (let d = 1; d <= 3; d++) {
        const i = side === 'R' ? t.i + d : t.i, j = side === 'L' ? t.j + d : t.j;
        if (st.has(i*1000 + j)) return false;
      }
    }
    return true;
  }

  /** Does a wall picture's screen box overlap the picture of anything standing on the floor? */
  private fixtureHitsProp(x: number, y: number, w: number, h: number): boolean {
    this.faceClear('L', [{ i: -50, j: -50 }]); // builds the list of standing things
    for (const key of this.standing!) {
      const i = Math.floor(key / 1000), j = key % 1000;
      const c = toScreen(i + 0.5, j + 0.5);
      if (c.x + 52 > x && c.x - 52 < x + w && c.y + 20 > y && c.y - 120 < y + h) return true;
    }
    return false;
  }

  /** A door or a mark drawn over a wall face, centred on tile (i, j). */
  private wallOverlay(key: string, side: 'L' | 'R', i: number, j: number): Phaser.GameObjects.Image {
    const w = this.textures.get(key).getSourceImage().width;
    const h = this.textures.get(key).getSourceImage().height - w / 2;
    if (side === 'L') {
      const c = toScreen(i, j + 1);
      return this.add.image(c.x + 22 - w / 2, c.y + 11 - w / 4, key).setOrigin(0, h / (h + w / 2)).setDepth(blockDepth(i + 1, j) + 1);
    }
    const c = toScreen(i + 1, j + 1);
    return this.add.image(c.x + 22 - w / 2, c.y - 11 + w / 4, key).setOrigin(0, 1).setDepth(blockDepth(i, j + 1) + 1);
  }

  /**
   * A cave door drawn over a wall face, centred on tile (i, j), cut into three columns. Each column
   * sorts with its own wall tile, so Pix standing in front of the wall next to the door is never
   * drawn behind it. The first image is the middle column.
   */
  private splitOverlay(key: string, side: 'L' | 'R', i: number, j: number): Phaser.GameObjects.Image[] {
    const tiles = side === 'L' ? [{ i, j }, { i: i - 1, j }, { i: i + 1, j }] : [{ i, j }, { i, j: j + 1 }, { i, j: j - 1 }];
    const col = [0, -1, 1];
    return tiles.map((t, n) => {
      const im = this.wallOverlay(key, side, i, j).setDepth(blockDepth(t.i, t.j) + 0.5).setData('col', col[n]);
      this.cropOverlay(im);
      return im;
    });
  }

  /** Crop a split door picture to its column (after a texture change too). */
  private cropOverlay(im: Phaser.GameObjects.Image): void {
    const w = im.frame.width, h = im.frame.height;
    const c = im.getData('col') as number;
    const x0 = c < 0 ? 0 : c === 0 ? w / 2 - 22 : w / 2 + 22;
    const x1 = c < 0 ? w / 2 - 22 : c === 0 ? w / 2 + 22 : w;
    im.setCrop(x0, 0, x1 - x0, h);
  }

  /** Is (i, j) part of the Bin's wall mass (cave doorways count, the Old Office does not)? */
  private wallish(i: number, j: number): boolean {
    if (i < 0 || j < 0) return true;
    const t = this.map.tiles[i]?.[j];
    if (!t) return false;
    if (t.block === 'wall' && !t.building) return true;
    return POI.caves.some((c) => c.door.i === i && c.door.j === j);
  }

  /** The tall walls of the Bin, with the caves cut into them. Faces are found from the wall mass. */
  private buildWalls(): void {
    const LIM = MAP_N + 26;
    const caveFloor = (i: number, j: number): boolean => {
      const t = this.map.tiles[i]?.[j];
      return !!t && t.cave === 'roof';
    };
    // Every visible face: L faces look towards +j, R faces towards +i.
    const groups = new Map<string, { side: 'L' | 'R'; style: string; line: number; at: number[] }>();
    const add = (side: 'L' | 'R', style: string, line: number, at: number): void => {
      const key = `${side}:${style}:${line}`;
      let g = groups.get(key);
      if (!g) {
        g = { side, style, line, at: [] };
        groups.set(key, g);
      }
      g.at.push(at);
    };
    for (let i = 0; i < LIM; i++) {
      for (let j = 0; j < LIM; j++) {
        if (!this.wallish(i, j)) continue;
        if (!this.wallish(i, j + 1)) add('L', caveFloor(i, j + 1) ? 'cave' : 'bin', j, i);
        if (!this.wallish(i + 1, j)) add('R', caveFloor(i + 1, j) ? 'cave' : 'bin', i, j);
      }
    }
    const pieces: WallPiece[] = [];
    const runs: { side: 'L' | 'R'; style: string; tiles: { i: number; j: number }[] }[] = [];
    for (const g of groups.values()) {
      // Split into unbroken runs, ordered left to right on screen.
      const at = [...new Set(g.at)].sort((a, b) => (g.side === 'L' ? a - b : b - a));
      let cur: number[] = [];
      const flush = (): void => {
        if (cur.length) runs.push({ side: g.side, style: g.style, tiles: cur.map((v) => (g.side === 'L' ? { i: v, j: g.line } : { i: g.line, j: v })) });
        cur = [];
      };
      for (const v of at) {
        if (cur.length && Math.abs(v - cur[cur.length - 1]) !== 1) flush();
        cur.push(v);
      }
      flush();
    }
    for (const r of runs) {
      const t0 = r.tiles[0];
      pieces.push(...this.wallRun(r.side, r.style, r.tiles, 3 + t0.i * 7 + t0.j * 13, { leds: r.tiles.length >= 3, fade: r.style === 'bin' }));
    }
    // Hidden walls behind the wall mass around each cave: they show only while the mass is cut away.
    const range = (a: number, b: number): number[] => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);
    for (const cv of POI.caves) {
      if (cv.side === 'j') {
        this.wallRun('L', 'cave', range(cv.i1 + 1, cv.i1 + 5).map((i) => ({ i, j: cv.j0 - 1 })), 11 + cv.i0);
        this.wallRun('R', 'cave', [{ i: cv.i0 - 1, j: cv.j1 + 1 }], 13 + cv.i0);
      } else {
        this.wallRun('R', 'cave', range(cv.j1 + 1, cv.j1 + 5).reverse().map((j) => ({ i: cv.i0 - 1, j })), 17 + cv.j0);
        this.wallRun('L', 'cave', [{ i: cv.i1 + 1, j: cv.j0 - 1 }], 19 + cv.j0);
      }
    }
    for (const p of pieces) {
      const tile = this.map.tiles[p.i]?.[p.j];
      if (tile?.caveId && tile.cave === 'front') this.caveCut.get(tile.caveId)!.walls.push(p);
    }
    for (const cv of POI.caves) {
      const cut = this.caveCut.get(cv.id)!;
      // Doorway, with a warm pad on the floor on both sides so the way in and out reads at a glance.
      const secret = cv.id === 'secret';
      const key = cv.id === 'mol' ? 'door_mol' : secret ? (flag('secretOpen') ? 'door_secret' : 'mark_secret') : 'door_server';
      const parts = this.splitOverlay(key, cv.side === 'j' ? 'L' : 'R', cv.door.i, cv.door.j);
      cut.doors.push(...parts);
      if (secret) {
        this.secretDoor = parts[0];
        this.secretParts = parts;
      }
      if (!secret || flag('secretOpen')) {
        this.floorPad(cv.door.i, cv.door.j, 0xffb347);
        this.floorPad(cv.side === 'j' ? cv.door.i : cv.door.i - 1, cv.side === 'j' ? cv.door.j - 1 : cv.door.j, 0xffb347);
      }
    }
  }

  /** The Old Office: two painted fronts cut into tile columns, and one roof picture. */
  private buildBuilding(): void {
    const bd = POI.building;
    const n = bd.i1 - bd.i0 + 1;
    const H = BUILDING_ART.h;
    for (let k = 0; k < n; k++) {
      // Left front (faces +j), along i.
      const t = { i: bd.i0 + k, j: bd.j1 };
      const c = toScreen(bd.i0, bd.j1 + 1);
      const lo = this.add.image(c.x, c.y, 'b_face_L').setOrigin(0, H / (H + n * 22)).setDepth(blockDepth(t.i, t.j)).setCrop(k * 44, 0, 44, H + n * 22);
      this.cull(lo, t.i, t.j);
      // Right front (faces +i), along j (leftmost column = largest j).
      const r = { i: bd.i1, j: bd.j1 - k };
      const b = toScreen(bd.i1 + 1, bd.j1 + 1);
      const ro = this.add.image(b.x, b.y, 'b_face_R').setOrigin(0, 1).setDepth(blockDepth(r.i, r.j)).setCrop(k * 44, 0, 44, H + n * 22);
      this.cull(ro, r.i, r.j);
    }
    const top = toScreen(bd.i0, bd.j0);
    const roof = this.add.image(top.x - BUILDING_ART.roofX, top.y - H - BUILDING_ART.roofY, 'b_roof').setOrigin(0, 0).setDepth(blockDepth(bd.i1, bd.j1) + 2);
    this.cull(roof, bd.i1, bd.j1);
    // Blinking red light on top of the antenna.
    const al = this.add.image(roof.x + BUILDING_ART.antennaX, roof.y + BUILDING_ART.antennaY, 'ledglow').setTint(0xff2846)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(roof.depth + 1).setScale(0.9);
    this.tweens.add({ targets: al, alpha: 0.1, duration: 600, yoyo: true, repeat: -1, hold: 300 });
    this.cull(al, bd.i1, bd.j1);
    // A glowing pad in front of the entrance.
    this.floorPad(bd.door.i + 1, bd.door.j, 0x00f0ff);
  }

  /** Office walls with the lift and the exit, for every floor. */
  private buildRoomWalls(): void {
    const S = ROOM_SIZE + ROOM_MARGIN;
    POI.rooms.forEach((rm, f) => {
      const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, k) => a + k);
      this.wallRun('R', 'office', range(rm.j0, rm.j0 + S).reverse().map((j) => ({ i: rm.i0 - 1, j })), 31 + f * 5);
      this.wallRun('L', 'office', range(rm.i0, rm.i0 + S).map((i) => ({ i, j: rm.j0 - 1 })), 37 + f * 5);
      const sill = toScreen(rm.i0,rm.j0+7.5);
      // The lift is part of the back wall, so Pix on the floor is always drawn in front of it.
      const z = blockDepth(rm.i0 - 1, rm.j0 + 10) - 10000 + 2;
      const cabin = this.add.image(sill.x,sill.y,'lift-cabin').setOrigin(.54,.88).setDepth(z+.3);
      const leaves = this.add.image(sill.x,sill.y,'lift-leaves',0).setOrigin(.54,.88).setDepth(z+.4);
      this.lifts[f] = {cabin,leaves};
      this.sprites.set('lift'+f,cabin);
      this.floorPad(rm.i0, rm.j0 + 7, 0x00f0ff);
      for (let j = rm.j0 + 6; j <= rm.j0 + 9; j++) this.fixedBlock.add(rm.i0 * 1000 + j);
      if (f === 0) for (let j = rm.j0 + 1; j <= rm.j0 + 3; j++) this.fixedBlock.add(rm.i0 * 1000 + j);
      if (f === 0) {
        this.sprites.set('exit', this.wallOverlay('exit_door', 'R', rm.i0 - 1, rm.j0 + 2).setDepth(blockDepth(rm.i0 - 1, rm.j0 + 4) - 10000 + 2));
        this.floorPad(rm.i0, rm.j0 + 2, 0x7dff6b);
      }
      this.floorPad(rm.i0 + 5, rm.j0 + 1, 0xffb347);
      // Soft ceiling lights over the floor.
      for (let a = 3; a < S; a += 6) {
        for (let b = 3; b < S; b += 6) {
          const lp = toScreen(rm.i0 + a, rm.j0 + b);
          const gl = this.add.image(lp.x, lp.y, 'server_glow').setDepth(-899000).setScale(1.2).setTint(0xc8d8ff).setAlpha(0.7);
          this.cull(gl, rm.i0 + a, rm.j0 + b);
        }
      }
    });
  }

  /** Register a static picture for culling: only pictures near the camera are drawn. */
  private cull(obj: Phaser.GameObjects.Image, i: number, j: number): void {
    const key = (Math.floor(i / CULL) + 64) * 1000 + Math.floor(j / CULL) + 64;
    let list = this.cullChunks.get(key);
    if (!list) {
      list = [];
      this.cullChunks.set(key, list);
    }
    list.push(obj);
  }

  private updateCulling(force = false): void {
    const v = this.cameras.main.worldView;
    if (!force && Math.abs(v.x - this.cullAt.x) < 60 && Math.abs(v.y - this.cullAt.y) < 60 && v.width === this.cullAt.w) return;
    this.cullAt = { x: v.x, y: v.y, w: v.width };
    const x0 = v.x - 200, x1 = v.right + 200, y0 = v.y - 200, y1 = v.bottom + 1000;
    for (const [key, list] of this.cullChunks) {
      const ci = Math.floor(key / 1000) - 64, cj = (key % 1000) - 64;
      const i0 = ci * CULL, j0 = cj * CULL, i1 = i0 + CULL, j1 = j0 + CULL;
      const bx0 = (i0 - j1) * HALF_W, bx1 = (i1 - j0) * HALF_W;
      const by0 = (i0 + j0) * HALF_H, by1 = (i1 + j1) * HALF_H;
      const vis = bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1;
      if (list.length && list[0].visible === vis) continue;
      for (const o of list) o.setVisible(vis);
    }
  }

  /**
   * Past the front edges of the Bin lies a field of junk that grows darker with distance.
   * (Behind the back walls there is nothing to see: the walls rise out of view.)
   */
  private buildSurroundings(): void {
    let seed = 7177;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const N = MAP_N;
    const R = 24;
    const heaps = HEAP_TEX;
    const talls = TALL_TEX;
    const flat = ['shards', 'cable', 'paper', 'dust_0', 'dust_1', 'dust_2'];
    for (let i = 5; i < N + R; i++) {
      for (let j = 5; j < N + R; j++) {
        if (i < N && j < N) continue;
        const d = Math.max(i - (N - 1), j - (N - 1));
        const k = Math.min(1, d / R);
        const tint = shade(0xa8a8c0, 0x262636, k);
        const c = toScreen(i + 0.5, j + 0.5);
        this.cull(this.img(`floor_${(i * 7 + j * 3) & 3}`, c.x, c.y, -1000000).setTint(tint), i, j);
        if (d <= 3 && rnd() < 0.35) {
          this.cull(this.img(flat[Math.floor(rnd() * flat.length)], c.x + (rnd() - 0.5) * 30, c.y, -900000).setTint(tint).setAlpha(0.8), i, j);
        }
        // Shelves of scrap alternate with service lanes around the lip of the Bin.
        const ridge = (1 + Math.sin(i*.49+j*.23) * Math.cos(j*.37-i*.21)) / 2;
        const p = d <= 1 ? 0 : .06 + ridge * .31;
        if (rnd() >= p) continue;
        if (rnd() < .56) {
          const im = this.img(salvage[Math.floor(rnd()*salvage.length)],c.x,c.y,blockDepth(i,j));
          im.setScale(Math.min(1.1,(85+28*rnd())/im.width)).setTint(tint).setFlipX(rnd()<.5);
          this.cull(im,i,j);
          continue;
        }
        const tex = d <= 5 || rnd() < 0.55 ? heaps[Math.floor(rnd() * heaps.length)] : talls[Math.floor(rnd() * talls.length)];
        const sc = (d <= 4 ? 0.7 : 0.9 + k * 0.5) * (0.85 + rnd() * 0.3);
        this.heap(tex, c.x + (rnd() - 0.5) * 24, c.y + (rnd() - 0.5) * 10, blockDepth(i, j), i, j, rnd() < 0.5, sc, tint, 1 - k * 0.8, d <= 3 ? 2 : 0);
      }
    }
  }

  /** A glowing diamond on the floor tile (i, j) with a slow pulse. */
  private floorPad(i: number, j: number, color: number): void {
    const g = this.add.graphics().setDepth(-899500).setBlendMode(Phaser.BlendModes.ADD);
    const pts = (m: number) => [toScreen(i + m, j + m), toScreen(i + 1 - m, j + m), toScreen(i + 1 - m, j + 1 - m), toScreen(i + m, j + 1 - m)].map((p) => new Phaser.Math.Vector2(p.x, p.y));
    g.fillStyle(color, 0.16);
    g.fillPoints(pts(0.06), true);
    g.lineStyle(3, color, 0.9);
    g.strokePoints(pts(0.1), true);
    g.lineStyle(1.5, color, 0.55);
    g.strokePoints(pts(0.24), true);
    this.tweens.add({ targets: g, alpha: 0.45, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    // A small neon chevron bobbing above the pad.
    const c = toScreen(i + 0.5, j + 0.5);
    const ch = this.add.graphics().setDepth(groundDepth(i + 0.5, j + 0.5) + 3).setBlendMode(Phaser.BlendModes.ADD);
    ch.lineStyle(7, color, 0.25);
    ch.strokePoints([new Phaser.Math.Vector2(-11, -6), new Phaser.Math.Vector2(0, 5), new Phaser.Math.Vector2(11, -6)], false);
    ch.lineStyle(3, color, 1);
    ch.strokePoints([new Phaser.Math.Vector2(-11, -6), new Phaser.Math.Vector2(0, 5), new Phaser.Math.Vector2(11, -6)], false);
    ch.setPosition(c.x, c.y - 78);
    this.tweens.add({ targets: ch, y: c.y - 64, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private buildActors(): void {
    // Chest in the Old Server Room.
    {
      const p = toScreen(POI.chest.i + 0.2, POI.chest.j + 0.1);
      this.chestImg = this.img(flag('chestOpen') ? 'chest_open' : 'chest', p.x, p.y, blockDepth(POI.chest.i, POI.chest.j));
      this.sprites.set('chest', this.chestImg);
    }
    // The code note in the secret cave.
    if (!flag('chestCode')) {
      const p = toScreen(POI.codeNote.i, POI.codeNote.j);
      const im = this.img('note', p.x, p.y, groundDepth(POI.codeNote.i, POI.codeNote.j));
      this.tweens.add({ targets: im, y: p.y - 4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.sprites.set('codeNote', im);
    }
    // Mól's lost cats.
    // Every cat has its own colour.
    POI.cats.forEach((ct, k) => {
      const im = this.add.sprite(0, 0, `cat-idle-${k}`, 0).setOrigin(0.5, 0.75).setScale(0.78).setData('k', k);
      im.play({ key: `cat-idle-${k}`, startFrame: k % 6 });
      this.catImages.set(ct.id, im);
      this.sprites.set(ct.id, im);
    });
    this.layoutCats();

    // Cave furniture.
    const bed = toScreen(POI.bed.i + 1, POI.bed.j + .7);
    this.sprites.set('bed', this.img('mol_recharge_berth', bed.x, bed.y, blockDepth(POI.bed.i, POI.bed.j, 2, 1)).setDisplaySize(100,88));
    const desk = toScreen(POI.desk.i + .55, POI.desk.j + .65);
    this.sprites.set('desk', this.img('repair_console', desk.x, desk.y, blockDepth(POI.desk.i, POI.desk.j)).setDisplaySize(85,69));
    const pn = toScreen(POI.panel.i + 0.1, POI.panel.j + 0.1);
    this.panel = this.img(flag('escaped') ? 'panel_on' : 'panel', pn.x, pn.y, blockDepth(POI.panel.i, POI.panel.j));
    this.sprites.set('panel', this.panel);
    for (const hp of POI.homeProps) {
      const off = .62;
      const q = toScreen(hp.i + off, hp.j + off);
      this.img(hp.tex, q.x, q.y, blockDepth(hp.i, hp.j)).setTint(0xd8c8b8);
    }

    const m = toScreen(this.molPos.i, this.molPos.j);
    this.mol = this.add.sprite(m.x, m.y, 'mol-idle', 0).setOrigin(0.5, 0.9).setScale(0.8).setDepth(groundDepth(this.molPos.i, this.molPos.j) + 2);
    this.mol.play('mol-idle');
    this.sprites.set('mol', this.mol);

    // Old Server Room.
    POI.racks.forEach((rk, k) => {
      const p = toScreen(rk.i + .58, rk.j + .60);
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
    this.selGlow = this.add.image(0, 0, 'select_ring').setVisible(false).setTintMode(Phaser.TintModes.FILL).setTint(0xffc24a);
    this.selShine = this.add.image(0, 0, 'select_ring').setVisible(false).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: this.marker, scale: 0.75, alpha: 0.5, duration: 500, yoyo: true, repeat: -1 });

    // Pix.
    this.player = this.add.sprite(0, 0, 'pix-idle-down', 0).setOrigin(0.5, 0.9).setScale(PIX_SCALE);
    this.player.play('pix-idle-down');
    this.outline = this.add.sprite(0, 0, 'pix-idle-down', 0).setOrigin(0.5, 0.9).setScale(PIX_SCALE).setDepth(5000000).setAlpha(0.55).setVisible(false);
    this.outline.setTint(0xa9e5f2);
    this.carried = this.img('block', 0, 0, 0).setVisible(false);
    const host = {
      blocksView: (i: number, j: number) => this.blocksView(i, j),
      flyFree: (i: number, j: number) => this.flyFree(i, j),
      flyLine: (a: { i: number; j: number }, b: { i: number; j: number }) => this.flyLine(a, b),
      flyRoute: (a: { i: number; j: number }, b: { i: number; j: number }) => this.flyRoute(a, b),
      playerPos: () => ({ i: this.pi, j: this.pj }),
      playerHidden: () => inCave(this.pi, this.pj) || inRoom(this.pi) || this.busy,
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
    list.push({ id: 'desk', i: 9.5, j: 2.0, r: 0.9, prompt: () => t('prompt.inspect'), action: () => say([{ sp: 'system', key: 'world.desk' }]) });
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
      const talks = pr.id === 'printer' || pr.id === 'calc';
      list.push({
        id: pr.id, i: pr.i + 0.5, j: pr.j + 0.5, r: 1.35, prompt: () => t(talks ? 'prompt.talk' : 'prompt.inspect'),
        action: () => (pr.id === 'printer' ? this.talkPrinter() : pr.id === 'calc' ? this.talkCalc() : this.pokeProp(pr.id)),
      });
    }
    this.buildExpansionInteractables(list);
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
      const id = `decor${d.i}_${d.j}`;
      if (key === 'oldFile') {
        list.push({ id, i: d.i + 0.5, j: d.j + 0.6, r: 1.2, priority: 2, prompt: () => t('prompt.terminal'), action: () => this.useOldFile() });
        continue;
      }
      list.push({
        id, i: d.tex === 'desk' ? d.i + 0.5 : d.i, j: d.tex === 'desk' ? d.j + 0.6 : d.j, r: 1.2, prompt: () => t('prompt.inspect'),
        action: () => {
          const n = this.poke(id);
          return say([{ sp: 'system', key: n > 1 && (key === 'world.monitor' || key === 'world.coffee') ? `${key}2` : key }]);
        },
      });
    }
    // Link every object to its picture so taps on the picture select it.
    for (const it of list) {
      if (it.id === 'rack') it.sprite = this.sprites.get('rack2');
      else if (!it.sprite) it.sprite = this.sprites.get(it.id);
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

  // ------------------------------------------------- Bin expansion (round 5)

  private buildExpansionInteractables(list: Interactable[]): void {
    const rooms = POI.rooms;
    // Old Office: door outside, exit inside, a lift between the floors.
    list.push({
      id: 'officeDoor', i: POI.outsideDoor.i, j: POI.outsideDoor.j, r: 1.4, prompt: () => t('prompt.enter'),
      action: async () => {
        await this.teleport(rooms[0].i0 + 1.4, rooms[0].j0 + 2.5);
        toast(t('room.f0'), '#c8d8ff');
        if (!flag('officeSeen')) {
          setFlag('officeSeen');
          saveGame();
          await say([{ sp: 'system', key: 'world.office' }, { sp: 'pix', key: 'world.officePix' }]);
        }
      },
    });
    list.push({
      id: 'exit', i: rooms[0].i0 + 0.7, j: rooms[0].j0 + 2.5, r: 1.2, prompt: () => t('prompt.exit'),
      action: () => this.teleport(POI.outsideDoor.i + 0.4, POI.outsideDoor.j),
    });
    // One lift per floor: choose up or down (greyed out where the building ends).
    rooms.forEach((rm, f) => {
      list.push({
        id: `lift${f}`, i: rm.i0 + 0.7, j: rm.j0 + 7.5, r: 1.3, prompt: () => t('prompt.lift'),
        action: async () => {
          const pick = await ask([{ sp: 'system', key: 'lift.where', vars: { floor: t(`room.f${f}`) } }], [
            { id: 'up', key: 'lift.up', disabled: f >= rooms.length - 1 },
            { id: 'down', key: 'lift.down', disabled: f <= 0 },
            { id: 'stay', key: 'hud.close' },
          ]);
          if (pick !== 'up' && pick !== 'down') return;
          const nf = f + (pick === 'up' ? 1 : -1);
          sfx.plug();
          await this.rideLift(f,nf);
          toast(t(`room.f${nf}`), '#c8d8ff');
        },
      });
    });

    // Cracked wall in the west: the way into the secret cave once Pix has the printed map.
    const sd = POI.caves.find((c) => c.id === 'secret')!.door;
    list.push({
      id: 'crack', i: sd.i + 1.3, j: sd.j + 0.5, r: 1.3,
      prompt: () => (flag('secretOpen') ? null : flag('gotMap') ? t('prompt.push') : t('prompt.inspect')),
      action: () => this.openSecret(),
      sprite: this.secretDoor ?? undefined,
    });
    list.push({
      id: 'codeNote', i: POI.codeNote.i, j: POI.codeNote.j, r: 1.1, prompt: () => (flag('chestCode') ? null : t('prompt.pickup')),
      action: async () => {
        setFlag('chestCode');
        sfx.pickup();
        const im = this.sprites.get('codeNote');
        im?.destroy();
        this.sprites.delete('codeNote');
        saveGame();
        this.refreshUI();
        await say([{ sp: 'system', key: 'secret.note', vars: { code: state.chestCode } }, { sp: 'pix', key: 'secret.notePix' }]);
      },
    });
    list.push({
      id: 'chest', i: POI.chest.i + 1.4, j: POI.chest.j + 0.5, r: 1.2, prompt: () => t(flag('chestOpen') ? 'prompt.inspect' : 'prompt.open'),
      action: () => this.useChest(),
    });

    // Mól's cats: poke them before the quest, take them along after.
    for (const ct of POI.cats) {
      list.push({
        id: ct.id, i: ct.i, j: ct.j, r: 1.2,
        prompt: () => {
          if (state.catsHome.includes(ct.id) || state.catsFollow.includes(ct.id)) return null;
          return t(flag('catQuest') ? 'prompt.takeCat' : 'prompt.inspect');
        },
        action: async () => {
          const im = this.catImages.get(ct.id)!;
          sfx.meow();
          this.glitchCat(im);
          if (!flag('catQuest')) {
            const n = this.poke(ct.id);
            await say([{ sp: 'system', key: n > 1 ? 'world.cat2' : 'world.cat' }]);
            return;
          }
          state.catsFollow.push(ct.id);
          this.happy();
          saveGame();
          this.refreshUI();
          toast(t('toast.catFollow', { n: state.catsHome.length + state.catsFollow.length }), '#ffb347');
        },
      });
    }
  }

  /** A short glitch frame when a cat is poked. */
  private glitchCat(im: Phaser.GameObjects.Sprite): void {
    const k = im.getData('k') as number;
    im.anims.stop();
    im.setTexture(`cat_glitch_${k}`).setOrigin(0.5, 0.75);
    this.time.delayedCall(400, () => im.active && im.play(`cat-idle-${k}`));
  }

  /** Cats sit at home, walk behind Pix, or wait where they got lost. */
  private layoutCats(): void {
    const now = this.time.now;
    const dt = Math.min(0.1, (now - this.catClock) / 1000);
    this.catClock = now;
    POI.cats.forEach((ct) => {
      const im = this.catImages.get(ct.id)!;
      const home = state.catsHome.indexOf(ct.id);
      const follow = state.catsFollow.indexOf(ct.id);
      let p = { i: ct.i, j: ct.j };
      if (follow < 0) p = this.wanderCat(ct.id, home, dt);
      else {
        const k = this.trail.length - 1 - (follow + 1) * 5;
        const target = this.trail[Math.max(0,k)] ?? {i:this.pi,j:this.pj};
        const last=this.catLast.get(ct.id);
        p=last?toMap(last.x,last.y-4):target;
        const dist=Math.hypot(target.i-p.i,target.j-p.j);
        const fraction=dist>5?1:Math.min(1,dt*3.9/Math.max(.001,dist));
        p={i:p.i+(target.i-p.i)*fraction,j:p.j+(target.j-p.j)*fraction};
      }
      const s = toScreen(p.i, p.j);
      // Only actual travel advances a gait. A stationary cat uses its seated pose.
      const last = this.catLast.get(ct.id);
      const dx = last ? s.x - last.x : 0, dy = last ? s.y + 4 - last.y : 0;
      const moved = Math.hypot(dx, dy) > .035 && Math.hypot(dx,dy) < 70;
      const t0 = moved ? now : last?.t ?? 0;
      const up = moved && Math.abs(dy) > 0.05 ? dy < 0 : last?.up ?? false;
      const left = moved && Math.abs(dx) > 0.05 ? dx < 0 : last?.left ?? (follow >= 0 ? this.facingLeft : im.flipX);
      this.catLast.set(ct.id, { x: s.x, y: s.y + 4, t: t0, up, left });
      const ck = im.getData('k') as number;
      // A cat keeps walking through a few still frames, so it never flickers between sitting and walking.
      const walking = moved || now - t0 < 160;
      // The old side sheet is a sitting pose, so every direction uses a real four-legged walk:
      // face visible when heading down the screen, back of the head when heading up.
      const gait = up ? 'walkup' : 'walkdn';
      const key = walking ? `cat-${gait}-${ck}` : `cat-idle-${ck}`;
      if (im.anims.currentAnim?.key !== key && !im.texture.key.startsWith('cat_glitch')) im.play(key);
      // Legs keep pace with the ground: slow stroll at home, quick trot behind Pix.
      if (moved && dt > 0) {
        const v = Math.hypot(dx, dy) / dt;
        im.anims.timeScale = Phaser.Math.Clamp(v / 50, 0.6, 2.2);
      } else if (!walking) im.anims.timeScale = 1;
      im.setPosition(s.x, s.y + 4).setDepth(groundDepth(p.i, p.j) + 1).setFlipX(left);
      // Keep the interactable where the cat is (only waiting cats can be picked up).
      const it = this.interactables.find((x) => x.id === ct.id);
      if (it) {
        it.i = p.i;
        it.j = p.j;
      }
    });
  }

  /** A rescued cat strolls around Mól's home: walk to a free spot, sit for a while, repeat. */
  private wanderCat(id: string, home: number, dt: number): { i: number; j: number } {
    let w = this.catWander.get(id);
    if (!w || (home >= 0 && !inCave(w.i,w.j))) {
      const h = home >= 0 ? POI.catHome[home] : POI.cats.find(cat => cat.id === id)!;
      w = { i: h.i, j: h.j, ti: h.i, tj: h.j, wait: 1 + Math.random() * 4 };
      this.catWander.set(id, w);
    }
    if (w.wait > 0) {
      w.wait -= dt;
      if (w.wait <= 0) {
        const c = POI.caves[0];
        for (let k = 0; k < 12; k++) {
          const start = POI.cats.find(cat => cat.id === id)!;
          const ti = home >= 0 ? c.i0+.7+Math.random()*(c.i1-c.i0-.4) : start.i+(Math.random()-.5)*4;
          const tj = home >= 0 ? c.j0+.7+Math.random()*(c.j1-c.j0-.4) : start.j+(Math.random()-.5)*4;
          if (this.free(ti, tj) && Math.hypot(ti - w.i, tj - w.j) > 1.5) {
            w.ti = ti;
            w.tj = tj;
            break;
          }
        }
      }
      return w;
    }
    const d = Math.hypot(w.ti - w.i, w.tj - w.j);
    const step = 0.9 * dt;
    if (d <= step) {
      w.i = w.ti;
      w.j = w.tj;
      w.wait = 2 + Math.random() * 6;
      return w;
    }
    const ni = w.i + ((w.ti - w.i) / d) * step, nj = w.j + ((w.tj - w.j) / d) * step;
    if (!this.free(ni, nj)) {
      w.wait = 0.5 + Math.random();
      w.ti = w.i;
      w.tj = w.j;
      return w;
    }
    w.i = ni;
    w.j = nj;
    return w;
  }

  private updateCats(): void {
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(last.i - this.pi, last.j - this.pj) > 0.12) {
      this.trail.push({ i: this.pi, j: this.pj });
      if (this.trail.length > 60) this.trail.shift();
    }
    this.layoutCats();
  }

  /** The cats walking behind Pix arrive at Mól's home. */
  private async deliverCats(): Promise<void> {
    const n = state.catsFollow.length;
    state.catsHome.push(...state.catsFollow);
    state.catsFollow = [];
    this.layoutCats();
    sfx.meow();
    this.happy();
    saveGame();
    this.refreshUI();
    if (state.catsHome.length >= POI.cats.length) {
      setFlag('catsDone');
      state.items.battery = (state.items.battery ?? 0) + 2;
      state.bits += 15;
      sfx.success();
      saveGame();
      this.refreshUI();
      await say([{ sp: 'mol', key: 'mol.catsAll1' }, { sp: 'mol', key: 'mol.catsAll2' }]);
      toast(t('toast.catsReward'), '#7dff6b');
      return;
    }
    await say([{ sp: 'mol', key: n > 1 ? 'mol.catBackMany' : 'mol.catBack', vars: { n } }, { sp: 'mol', key: 'mol.catsLeft', vars: { n: POI.cats.length - state.catsHome.length } }]);
  }

  /** The old terminal on the top floor of the Old Office: a corrupted file about Optyma. */
  private async useOldFile(): Promise<void> {
    sfx.blip();
    if (!flag('fileFound')) {
      await say([{ sp: 'system', key: 'file.read1' }, { sp: 'system', key: 'file.read2' }, { sp: 'system', key: 'file.read3' }, { sp: 'pix', key: 'file.pix' }]);
      setFlag('fileFound');
      saveGame();
      this.refreshUI();
      toast(t('toast.mainTask'), '#ffb347');
      return;
    }
    if (flag('fileFixed')) {
      await say([{ sp: 'system', key: 'file.done' }]);
      return;
    }
    if (!flag('hasModule') && !flag('escaped')) {
      await say([{ sp: 'system', key: 'file.locked' }]);
      return;
    }
    const pick = await ask([{ sp: 'system', key: 'file.canFix' }], [{ id: 'fix', key: 'file.qFix' }, { id: 'no', key: 'hud.close' }]);
    if (pick !== 'fix') return;
    sfx.success();
    this.cameras.main.flash(300, 0, 240, 255);
    setFlag('fileFixed');
    saveGame();
    this.refreshUI();
    await say([{ sp: 'system', key: 'file.fixed1' }, { sp: 'system', key: 'file.fixed2' }, { sp: 'pix', key: 'file.fixedPix' }]);
  }

  /** Fade out, move Pix (and the cats behind him) somewhere else, fade in. */
  private animateStep(ms: number, step: (t:number)=>void): Promise<void> {
    return new Promise(resolve => this.tweens.addCounter({from:0,to:1,duration:ms,ease:'Sine.easeInOut',
      onUpdate: tween => step(tween.getValue() ?? 0), onComplete: () => { step(1); resolve(); }}));
  }

  private async rideLift(from: number, to: number): Promise<void> {
    if (this.riding) return;
    this.clearPath();
    this.deselect();
    this.riding = true;
    this.outline.setVisible(false);
    const door = async (floor:number,open:boolean) => {
      const leaves=this.lifts[floor].leaves;
      await this.animateStep(520,t=>leaves.setFrame(Math.round(12*(open?t:1-t))));
    };
    const walk = async (i:number,j:number) => {
      const a=this.pi,b=this.pj;
      const delta=toScreen(i-a,j-b);
      this.facing=Math.abs(delta.x)>Math.abs(delta.y) ? (delta.x<0?'left':'right') : (delta.y<0?'up':'down');
      this.player.play('pix-walk-'+this.facing,true);
      await this.animateStep(Math.max(240,Math.hypot(i-a,j-b)*360), t=>{
        this.pi=a+(i-a)*t; this.pj=b+(j-b)*t; this.placePlayer();
        const lift=this.lifts[roomAt(i,j)];
        this.player.setDepth(lift.cabin.depth+.05);
      });
      this.player.play('pix-idle-'+this.facing,true);
    };
    const source=POI.rooms[from], dest=POI.rooms[to];
    try {
      await door(from,true);
      await walk(source.i0-.38,source.j0+7.5);
      await door(from,false);
      this.player.setVisible(false);
      await this.teleport(dest.i0+1.15,dest.j0+7.5);
      // Save the safe landing, then stage the reveal just behind the threshold.
      this.pi=dest.i0-.38; this.placePlayer();
      this.player.setDepth(this.lifts[to].cabin.depth+.05).setVisible(true);
      await door(to,true);
      await walk(dest.i0+1.25,dest.j0+7.5);
      await door(to,false);
      state.pos={i:this.pi,j:this.pj}; saveGame();
    } finally {
      this.riding=false;
      this.placePlayer(); this.player.setVisible(true);
    }
  }

  private teleport(i: number, j: number): Promise<void> {
    this.clearPath();
    this.deselect();
    sfx.dash();
    const cam = this.cameras.main;
    return new Promise((resolve) => {
      cam.fadeOut(220, 0, 0, 0);
      cam.once('camerafadeoutcomplete', () => {
        this.pi = i;
        this.pj = j;
        state.pos = { i, j };
        this.trail = [{ i, j }];
        this.placePlayer();
        this.layoutCats();
        cam.centerOn(this.player.x, this.player.y - 40);
        this.roomCamera(0, true);
        this.updateCave(1);
        this.updateWeather(0);
        saveGame();
        cam.fadeIn(260, 0, 0, 0);
        resolve();
      });
    });
  }

  private paperFly(im: Phaser.GameObjects.Image, big = false): void {
    const paper = this.add.image(im.x, im.y - 40, 'paper').setDepth(im.depth + 1).setScale(big ? 1.4 : 1);
    this.tweens.add({ targets: paper, y: im.y - 100, alpha: 0, duration: 1500, onComplete: () => paper.destroy() });
  }

  /** The grumpy printer wants paper; with paper it prints a map to the secret cave. */
  private async talkPrinter(): Promise<void> {
    const im = this.propImages.get('printer')!;
    sfx.print();
    this.tweens.add({ targets: im, y: im.y - 3, duration: 70, yoyo: true, repeat: 3 });
    if (!flag('printerAsked')) {
      await say([
        { sp: 'printer', key: 'printer.p1' },
        { sp: 'pix', key: 'printer.p2' },
        { sp: 'printer', key: 'printer.p3' },
        { sp: 'printer', key: 'printer.p4' },
      ]);
      setFlag('printerAsked');
      saveGame();
      this.refreshUI();
      toast(t('toast.sideQuest'), '#ffb347');
      return;
    }
    if (!flag('hasPaper')) {
      await say([{ sp: 'printer', key: 'printer.wait' }]);
      return;
    }
    if (!flag('gotMap')) {
      await say([{ sp: 'printer', key: 'printer.print1' }]);
      sfx.print();
      this.time.delayedCall(300, () => sfx.print());
      this.paperFly(im, true);
      setFlag('gotMap');
      saveGame();
      this.refreshUI();
      toast(t('toast.map'), '#7dff6b');
      await say([{ sp: 'printer', key: 'printer.print2' }, { sp: 'system', key: 'printer.map' }, { sp: 'pix', key: 'printer.pixMap' }]);
      return;
    }
    this.paperFly(im);
    const n = this.poke('printer');
    await say([{ sp: 'printer', key: n % 2 ? 'printer.done1' : 'printer.done2' }]);
  }

  /** The calculator robot gives two small maths tasks. */
  private async talkCalc(): Promise<void> {
    const im = this.propImages.get('calc')!;
    sfx.blip();
    this.tweens.add({ targets: im, y: im.y - 8, duration: 120, yoyo: true });
    let lines: Line[] = flag('calcMet') ? [{ sp: 'calc', key: 'calc.again' }] : [{ sp: 'calc', key: 'calc.hi1' }, { sp: 'calc', key: 'calc.hi2' }];
    setFlag('calcMet');
    for (;;) {
      const pick = await ask(lines, [
        { id: 'bin', key: flag('calcBin') ? 'calc.qBinDone' : 'calc.qBin' },
        { id: 'hex', key: flag('calcHex') ? 'calc.qHexDone' : 'calc.qHex' },
        { id: 'how', key: 'calc.qHow' },
        { id: 'bye', key: 'calc.qBye' },
      ]);
      if (pick === 'bye') {
        saveGame();
        this.refreshUI();
        await say([{ sp: 'calc', key: 'calc.bye' }]);
        return;
      }
      if (pick === 'how') {
        lines = [{ sp: 'calc', key: 'calc.how1' }, { sp: 'calc', key: 'calc.how2' }];
        continue;
      }
      const hex = pick === 'hex';
      if (!flag('calcTaken')) {
        setFlag('calcTaken');
        saveGame();
        this.refreshUI();
        toast(t('toast.sideQuest'), '#ffb347');
      }
      const a = hex ? 16 + Math.floor(Math.random() * 144) : 3 + Math.floor(Math.random() * 10);
      const b = hex ? 16 + Math.floor(Math.random() * 144) : 3 + Math.floor(Math.random() * 10);
      const base = hex ? 16 : 2;
      const fmt = (v: number): string => v.toString(base).toUpperCase();
      await say([{ sp: 'calc', key: hex ? 'calc.hexQ' : 'calc.binQ', vars: { a: fmt(a), b: fmt(b) } }]);
      const ans = await keypad({
        title: t(hex ? 'calc.hexTitle' : 'calc.binTitle'),
        prompt: `${fmt(a)} + ${fmt(b)} = ?`,
        keys: hex ? '0123456789ABCDEF'.split('') : ['0', '1'],
        maxLen: hex ? 3 : 6,
        color: '#7dff6b',
      });
      if (ans === null) {
        lines = [{ sp: 'calc', key: 'calc.later' }];
        continue;
      }
      const ok = ans.length > 0 && parseInt(ans, base) === a + b;
      if (!ok) {
        sfx.buzz();
        im.setTint(0xff6070);
        this.time.delayedCall(400, () => im.clearTint());
        lines = [{ sp: 'calc', key: 'calc.wrong', vars: { r: fmt(a + b) } }];
        continue;
      }
      sfx.success();
      this.happy();
      const fl = hex ? 'calcHex' : 'calcBin';
      if (!flag(fl)) {
        setFlag(fl);
        if (hex) {
          state.items.battery = (state.items.battery ?? 0) + 5;
          state.bits += 20;
        } else state.items.battery = (state.items.battery ?? 0) + 1;
        saveGame();
        this.refreshUI();
        toast(t(hex ? 'toast.calcHex' : 'toast.calcBin'), '#7dff6b');
        lines = [{ sp: 'calc', key: hex ? 'calc.rewardHex' : 'calc.rewardBin' }];
      } else lines = [{ sp: 'calc', key: 'calc.rightAgain' }];
    }
  }

  private async openSecret(): Promise<void> {
    if (!flag('gotMap')) {
      await say([{ sp: 'system', key: 'world.crack' }]);
      return;
    }
    const sd = POI.caves.find((c) => c.id === 'secret')!.door;
    sfx.buzz();
    this.cameras.main.shake(400, 0.008);
    await say([{ sp: 'system', key: 'secret.push' }]);
    this.map.tiles[sd.i][sd.j].block = null;
    this.map.tiles[sd.i][sd.j].tex = 'wall_door_r';
    for (const im of this.secretParts) {
      im.setTexture('door_secret');
      this.cropOverlay(im);
    }
    setFlag('secretOpen');
    sfx.success();
    saveGame();
    this.registry.set('binmap', this.map);
    bus.emit('minimap:rebuild');
    this.refreshUI();
    toast(t('toast.secret'), '#7dff6b');
  }

  private async useChest(): Promise<void> {
    if (flag('chestOpen')) {
      await say([{ sp: 'system', key: 'chest.empty' }]);
      return;
    }
    await say([{ sp: 'system', key: flag('chestCode') ? 'chest.lockedKnown' : 'chest.locked' }]);
    const ans = await keypad({ title: t('chest.title'), prompt: t('chest.prompt'), keys: '1234567890'.split(''), maxLen: 4, color: '#ffb347' });
    if (ans === null) return;
    if (Number(ans) !== state.chestCode || ans.length !== 4) {
      sfx.buzz();
      this.cameras.main.shake(150, 0.004);
      toast(t('chest.wrong'), '#ff5470');
      return;
    }
    sfx.success();
    setFlag('chestOpen');
    state.bits += 30;
    this.chestImg?.setTexture('chest_open');
    this.happy();
    saveGame();
    this.refreshUI();
    toast(t('toast.chest'), '#7dff6b');
    await say([{ sp: 'system', key: 'chest.got' }, { sp: 'pix', key: 'chest.pix' }]);
  }

  // -------------------------------------------------------------- weather

  private buildWeather(): void {
    this.raining = Math.random() < 0.4;
    this.rainLevel = this.raining ? 1 : 0;
    this.weatherT = this.raining ? 40 + Math.random() * 60 : 50 + Math.random() * 90;
    this.rain = this.add.particles(0, 0, 'raindrop', {
      x: { min: -900, max: 900 },
      y: { min: -700, max: -500 },
      lifespan: 1100,
      speedY: { min: 950, max: 1150 },
      speedX: { min: -120, max: -90 },
      alpha: { min: 0.25, max: 0.55 },
      scaleX: { min: 0.45, max: 0.6 },
      scaleY: { min: 0.5, max: 0.75 },
      frequency: 8,
      quantity: 3,
      emitting: this.raining,
    });
    this.rain.setDepth(4100000);
    this.rainShade = this.add.rectangle(0, 0, 10, 10, 0x0a1430, 1).setOrigin(0).setScrollFactor(0).setDepth(4050000).setAlpha(0);
    this.updateWeather(0);
  }

  /** Rain comes and goes at random. Under a roof it is only heard, muffled. */
  private updateWeather(dt: number): void {
    if (!this.rain || !this.rainShade) return;
    this.weatherT -= dt;
    if (this.weatherT <= 0) {
      this.raining = !this.raining;
      this.weatherT = this.raining ? 45 + Math.random() * 65 : 60 + Math.random() * 90;
    }
    const target = this.raining ? 1 : 0;
    this.rainLevel += (target - this.rainLevel) * Math.min(1, dt * 0.35);
    if (Math.abs(this.rainLevel - target) < 0.01) this.rainLevel = target;
    const indoors = inRoom(this.pi) || inCave(this.pi, this.pj);
    const cam = this.cameras.main;
    this.rain.setPosition(cam.midPoint.x, cam.midPoint.y);
    const show = this.rainLevel > 0.15 && !indoors;
    if (show && !this.rain.emitting) this.rain.start();
    if (!show && this.rain.emitting) this.rain.stop();
    this.rain.frequency = 8 / Math.max(0.2, this.rainLevel);
    this.rainShade.setSize(this.scale.width, this.scale.height).setAlpha((indoors ? 0 : 0.22) * this.rainLevel);
    // Splashes on the ground around Pix.
    this.rippleT -= dt;
    if (show && this.rippleT <= 0) {
      this.rippleT = 0.05 / this.rainLevel;
      const v = cam.worldView;
      const x = v.x + Math.random() * v.width, y = v.y + Math.random() * v.height;
      const m = toMap(x, y);
      const ti = Math.floor(m.i), tj = Math.floor(m.j);
      if (ti >= 0 && tj >= 0 && ti < MAP_N && tj < MAP_N && this.map.tiles[ti][tj].block === null && !this.map.tiles[ti][tj].cave) {
        const r = this.add.image(x, y, 'ripple').setDepth(-890500).setScale(0.2).setAlpha(0.8);
        this.tweens.add({ targets: r, scale: 1, alpha: 0, duration: 600, onComplete: () => r.destroy() });
      }
    }
    if (dt === 0 || Math.floor(this.time.now / 500) !== Math.floor((this.time.now - dt * 1000) / 500)) setRain(this.rainLevel, indoors);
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
    return ti >= 0 && tj >= 0 && ti < WORLD_N && tj < WORLD_N && this.map.tiles[ti][tj].block === null && !this.fixedBlock.has(ti * 1000 + tj);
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
    this.selGlow.setVisible(false);
    this.selShine.setVisible(false);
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
    // Light up the object itself: a warm outline behind it and a soft shine on top.
    const sp = it.sprite;
    if (sp?.active && sp.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 220);
      for (const [im, d] of [[this.selGlow, -0.2], [this.selShine, 0.2]] as const) {
        im.setTexture(sp.texture.key, sp.frame.name)
          .setOrigin(sp.originX, sp.originY)
          .setFlip(sp.flipX, sp.flipY)
          .setRotation(sp.rotation)
          .setDepth(sp.depth + d)
          .setVisible(true);
      }
      const k = 1 + 6 / Math.max(40, sp.displayHeight);
      this.selGlow.setPosition(sp.x, sp.y + (sp.displayHeight * (k - 1)) * (1 - sp.originY)).setScale(sp.scaleX * k, sp.scaleY * k).setAlpha(0.55 + 0.35 * pulse);
      this.selShine.setPosition(sp.x, sp.y).setScale(sp.scaleX, sp.scaleY).setAlpha(0.12 + 0.18 * pulse);
    } else {
      this.selGlow.setVisible(false);
      this.selShine.setVisible(false);
    }
  }

  /** Turn Pix towards a point (used before talking to someone or using something). */
  private faceTowards(i: number, j: number): void {
    const di = i - this.pi, dj = j - this.pj;
    const sx = di - dj, sy = (di + dj) / 2;
    if (Math.hypot(sx, sy) < 0.05) return;
    this.facing = Math.abs(sx) > Math.abs(sy) ? (sx < 0 ? 'left' : 'right') : sy < 0 ? 'up' : 'down';
    this.facingLeft = this.facing === 'left';
    if (!this.dead) this.player.play(`pix-idle-${this.facing}`, true);
  }

  /** Is there room for Pix's whole body around (i, j): no blocked tile within m tiles? */
  private roomy(i: number, j: number, m: number): boolean {
    for (const [a, b] of [[-m, -m], [m, -m], [-m, m], [m, m], [0, -m], [0, m], [-m, 0], [m, 0], [0, 0]]) {
      if (this.isBlocked(i + a, j + b)) return false;
    }
    return true;
  }

  /** Characters Pix may not walk through: Mól and the cats waiting to be found. */
  private solids(): { i: number; j: number; r: number }[] {
    const out: { i: number; j: number; r: number }[] = [];
    if (this.mol?.visible !== false) out.push({ i: this.molPos.i, j: this.molPos.j, r: 0.7 });
    for (const ct of POI.cats) {
      if (state.catsFollow.includes(ct.id)) continue;
      const it = this.interactables.find((x) => x.id === ct.id);
      if (it && it.prompt()) out.push({ i: it.i, j: it.j, r: 0.42 });
    }
    return out;
  }

  /** Would stepping from (oi, oj) to (ni, nj) push Pix into a character? Walking away is always allowed. */
  private bumpsSolid(oi: number, oj: number, ni: number, nj: number): boolean {
    return this.solids().some((c) => {
      const dn = Math.hypot(ni - c.i, nj - c.j);
      return dn < c.r && dn < Math.hypot(oi - c.i, oj - c.j);
    });
  }

  /**
   * Where Pix stands to use an object: right beside it, with room for his whole body, preferably in
   * front of it (so the object never hides him), never on it or inside it. Best spots first.
   */
  private standSpots(it: Interactable): { i: number; j: number }[] {
    const spots: { i: number; j: number; s: number }[] = [];
    const solids = this.solids();
    const maxR = Math.max(1.25, it.r + 0.4);
    for (let rad = 0.95; rad <= maxR + 0.01; rad += 0.15) {
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2;
        const i = it.i + Math.cos(ang) * rad, j = it.j + Math.sin(ang) * rad;
        if (!this.roomy(i, j, 0.5)) continue;
        if (solids.some((c) => Math.hypot(i - c.i, j - c.j) < c.r + 0.25)) continue;
        const behind = i + j < it.i + it.j - 0.3 ? 2.5 : 0;
        // Something standing just in front of the spot would hide Pix: avoid it.
        const ti = Math.floor(i), tj = Math.floor(j);
        const hidden = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [2, 0], [0, 2], [2, 2]].some(([a, b]) => {
          const bk = this.map.tiles[ti + a]?.[tj + b]?.block;
          return bk === 'prop' || bk === 'heap' || bk === 'tall';
        }) ? 1.6 : 0;
        spots.push({ i, j, s: rad * 1.2 + behind + hidden + Math.hypot(i - this.pi, j - this.pj) * 0.15 });
      }
    }
    return spots.sort((a, b) => a.s - b.s);
  }

  /** Is Pix already standing well for this object (close, not on it, room around him, not behind it)? */
  private goodStand(it: Interactable): boolean {
    const d = Math.hypot(it.i - this.pi, it.j - this.pj);
    if (d > it.r || d < 0.75) return false;
    if (this.pi + this.pj < it.i + it.j - 0.6 && this.standSpots(it).length) return false;
    return this.roomy(this.pi, this.pj, 0.38);
  }

  /** Use an object: face it first. */
  private useObject(it: Interactable): void {
    this.faceTowards(it.i, it.j);
    void this.run(() => it.action());
  }

  /** The player pressed the action button for the selected object. */
  private onSelectAction(): void {
    const it = this.selected;
    if (!it || this.busy || controls.modal) return;
    this.deselect();
    if (this.goodStand(it)) {
      this.clearPath();
      this.useObject(it);
      return;
    }
    let path: { i: number; j: number }[] | null = null;
    for (const sp of this.standSpots(it).slice(0, 8)) {
      const p = this.findPath(sp, 0);
      const end = p?.[p.length - 1];
      if (p && end && Math.floor(end.i) === Math.floor(sp.i) && Math.floor(end.j) === Math.floor(sp.j)) {
        p[p.length - 1] = { i: sp.i, j: sp.j };
        path = p;
        break;
      }
    }
    // Nowhere beside it to stand (should not happen): fall back to the nearest free tile.
    if (!path) path = this.findPath({ i: it.i, j: it.j }, Math.max(0.6, it.r - 0.3));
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
    let moving = false;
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
          moving = true;
          this.molPos.i += (di / d) * step;
          this.molPos.j += (dj / d) * step;
          // Face where he walks: front sheet looks down-right, back sheet looks up-left.
          const sx = di - dj, sy = di + dj;
          this.molAway = sy < -0.05 ? true : sy > 0.05 ? false : this.molAway;
          if (Math.abs(sx) > 0.05) this.mol.setFlipX(this.molAway ? sx > 0 : sx < 0);
        }
      }
    } else {
      // Turn towards Pix.
      this.molAway = false;
      const sx = (this.pi - this.molPos.i) - (this.pj - this.molPos.j);
      this.mol.setFlipX(sx < 0);
    }
    // Standing still he turns back to the room (the idle pose faces the camera).
    if (!moving && this.molAway) {
      this.molAway = false;
      this.mol.setFlipX(!this.mol.flipX);
    }
    const mk = moving ? (this.molAway ? 'mol-walkup' : 'mol-walk') : 'mol-idle';
    if (this.mol.anims.currentAnim?.key !== mk) this.mol.play(mk);
    const m = toScreen(this.molPos.i, this.molPos.j);
    this.mol.setPosition(m.x, m.y).setDepth(groundDepth(this.molPos.i, this.molPos.j) + 2);
    if (this.molIt) {
      this.molIt.i = this.molPos.i;
      this.molIt.j = this.molPos.j;
    }
  }

  /** A* over tiles. near > 0 means any free tile within that distance of the goal will do. */
  private findPath(goal: { i: number; j: number }, near: number): { i: number; j: number }[] | null {
    const N = WORLD_N;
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
        : [
            { id: 'hint', key: 'mol.qHint' },
            { id: 'task', key: 'mol.qTask' },
            ...(flag('printerAsked') && !flag('hasPaper') ? [{ id: 'paper', key: 'mol.qPaper' }] : []),
            ...(!flag('catQuest') ? [{ id: 'help', key: 'mol.qHelp' }] : !flag('catsDone') ? [{ id: 'cats', key: 'mol.qCats' }] : []),
            ...(flag('fileFound') && !flag('fileFixed') ? [{ id: 'file', key: 'mol.qFile' }] : []),
            { id: 'optyma', key: 'mol.qOptyma' },
            { id: 'who', key: 'mol.qWho' },
            { id: 'bye', key: 'mol.qBye' },
          ];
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
        lines = [{ sp: 'mol', key: currentHintKey() }];
        if (!flag('containerOpen')) lines.push({ sp: 'mol', key: 'hint.scanner' });
      } else if (pick === 'paper') {
        setFlag('hasPaper');
        saveGame();
        sfx.pickup();
        toast(t('toast.paper'), '#efe8ff');
        this.refreshUI();
        lines = [{ sp: 'mol', key: 'mol.aPaper1' }, { sp: 'mol', key: 'mol.aPaper2' }];
      } else if (pick === 'help') {
        setFlag('catQuest');
        saveGame();
        this.refreshUI();
        toast(t('toast.sideQuest'), '#ffb347');
        lines = [{ sp: 'mol', key: 'mol.cats1' }, { sp: 'mol', key: 'mol.cats2' }, { sp: 'pix', key: 'mol.cats3' }, { sp: 'mol', key: 'mol.cats4' }];
      } else if (pick === 'file') {
        lines = [{ sp: 'mol', key: 'mol.aFile1' }, { sp: 'mol', key: flag('hasModule') ? 'mol.aFile3' : 'mol.aFile2' }];
      } else if (pick === 'cats') {
        lines = [{ sp: 'mol', key: 'mol.catsLeft', vars: { n: 5 - state.catsHome.length } }];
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
      const hitPix = !this.dead && Math.hypot(b.i - this.pi, b.j - this.pj) < 0.42 && !inCave(this.pi, this.pj) && !inRoom(this.pi);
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
    // Pix collapses: hit flash, knees buckle, falls over and his lights go out.
    this.player.setAlpha(1);
    this.player.play(`pix-death-${this.facing}`);
    // The level starts over, so a "Continue" from the menu also starts from the beginning.
    restartLevel();
    this.time.delayedCall(1900, () => bus.emit('gameover'));
  }

  private happy(): void {
    // A happy little hop.
    this.tweens.add({ targets: this.player, scaleY: PIX_SCALE * 1.12, scaleX: PIX_SCALE * 0.94, duration: 110, yoyo: true, repeat: 1, onComplete: () => this.player.setScale(PIX_SCALE) });
  }

  // ------------------------------------------------------------- movement

  private isBlocked(i: number, j: number): boolean {
    const ti = Math.floor(i), tj = Math.floor(j);
    if (ti < 0 || tj < 0 || ti >= WORLD_N || tj >= WORLD_N) return true;
    if (this.officeBlock.has(ti * 1000 + tj) || this.fixedBlock.has(ti * 1000 + tj)) return true;
    return this.map.tiles[ti][tj].block !== null;
  }

  /** Tiles a Scanner may fly over: open floor of the Bin, never walls, junk, furniture or Mól's corner. */
  private flyTile(ti: number, tj: number): boolean {
    if (ti < 0 || tj < 0 || ti >= MAP_N + 4 || tj >= MAP_N + 4) return false;
    const t = this.map.tiles[ti]?.[tj];
    return !!t && t.block === null && !inSafeZone(ti + 0.5, tj + 0.5);
  }

  /** Room for a Scanner's body (radius 0.4) at (i, j). */
  private flyFree(i: number, j: number): boolean {
    const r = 0.4;
    for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) {
      if (!this.flyTile(Math.floor(i + a), Math.floor(j + b))) return false;
    }
    return true;
  }

  /** Can a Scanner fly straight from a to b without touching anything? */
  private flyLine(a: { i: number; j: number }, b: { i: number; j: number }): boolean {
    const d = Math.hypot(b.i - a.i, b.j - a.j);
    const n = Math.ceil(d / 0.1);
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      if (!this.flyFree(a.i + (b.i - a.i) * u, a.j + (b.j - a.j) * u)) return false;
    }
    return true;
  }

  /** A* route for a Scanner round walls and junk. Ends on the free tile nearest to b. */
  private flyRoute(a: { i: number; j: number }, b: { i: number; j: number }): { i: number; j: number }[] | null {
    const N = MAP_N + 4;
    const si = Math.floor(a.i), sj = Math.floor(a.j);
    let gi = -1, gj = -1, best = 1e9;
    for (let i = Math.floor(b.i) - 4; i <= Math.floor(b.i) + 4; i++) {
      for (let j = Math.floor(b.j) - 4; j <= Math.floor(b.j) + 4; j++) {
        if (!this.flyFree(i + 0.5, j + 0.5)) continue;
        const d = Math.hypot(i + 0.5 - b.i, j + 0.5 - b.j);
        if (d < best) { best = d; gi = i; gj = j; }
      }
    }
    if (gi < 0) return null;
    const idx = (i: number, j: number): number => i * N + j;
    const g = new Float32Array(N * N).fill(Infinity);
    const from = new Int32Array(N * N).fill(-1);
    const closed = new Uint8Array(N * N);
    const open: number[] = [idx(si, sj)];
    g[idx(si, sj)] = 0;
    let iter = 0;
    while (open.length && iter++ < 5000) {
      let bk = 0, bf = Infinity;
      for (let k = 0; k < open.length; k++) {
        const n = open[k];
        const f = g[n] + Math.hypot(Math.floor(n / N) - gi, (n % N) - gj);
        if (f < bf) { bf = f; bk = k; }
      }
      const cur = open.splice(bk, 1)[0];
      const ci = Math.floor(cur / N), cj = cur % N;
      if (ci === gi && cj === gj) {
        const out: { i: number; j: number }[] = [];
        for (let n = cur; n !== idx(si, sj) && n >= 0; n = from[n]) out.push({ i: Math.floor(n / N) + 0.5, j: (n % N) + 0.5 });
        return out.reverse();
      }
      closed[cur] = 1;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          if (!this.flyFree(ni + 0.5, nj + 0.5)) continue;
          if (di && dj && (!this.flyFree(ci + di + 0.5, cj + 0.5) || !this.flyFree(ci + 0.5, cj + dj + 0.5))) continue;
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

  private blocksView(i: number, j: number): boolean {
    const ti = Math.floor(i), tj = Math.floor(j);
    if (ti < 0 || tj < 0 || ti >= WORLD_N || tj >= WORLD_N) return true;
    const b = this.map.tiles[ti][tj].block;
    return b !== null && b !== 'cliff';
  }

  private free(i: number, j: number): boolean {
    const r = PLAYER_RADIUS;
    return !this.isBlocked(i - r, j - r) && !this.isBlocked(i + r, j - r) && !this.isBlocked(i - r, j + r) && !this.isBlocked(i + r, j + r);
  }

  /**
   * Keep the viewport within the active room or the Bin's projected scenery.
   */
  private roomCamera(dt: number, snap = false): void {
    const cam = this.cameras.main;
    const t = this.camTarget(this.player.x, this.player.y, roomAt(this.pi, this.pj));
    cam.setZoom(t.zoom);
    this.updateOfficeReach();
    const blend=snap?1:1-Math.exp(-10*dt);
    const midX=cam.scrollX+cam.width/2, midY=cam.scrollY+cam.height/2;
    cam.centerOn(midX+(t.x-midX)*blend,midY+(t.y-midY)*blend);
  }

  /** Where the camera looks for Pix at screen point (px, py): it never leaves the floor and back walls. */
  private camTarget(px: number, py: number, floor: number): { x: number; y: number; hw: number; hh: number; zoom: number } {
    const cam = this.cameras.main;
    const room = POI.rooms[floor];
    const span = room ? ROOM_SIZE + ROOM_MARGIN : MAP_N + 20;
    const corner = room ? toScreen(room.i0,room.j0) : toScreen(1,1);
    // Keep all four viewport corners inside the projected floor and back walls.
    const rise = room ? 676 : 665;
    const zoom = Math.max(1,cam.width/(span*56),cam.height/(span*25));
    const hw=cam.width/(2*zoom), hh=cam.height/(2*zoom);
    const reach=span*HALF_W;
    const lateral=Math.max(0,Math.min(reach-hw-8,reach+rise-hw-2*hh-16));
    const x=Phaser.Math.Clamp(px,corner.x-lateral,corner.x+lateral);
    const upper=corner.y+(Math.abs(x-corner.x)+hw)/2-rise+hh+4;
    const lower=corner.y+reach-(Math.abs(x-corner.x)+hw)/2-hh-4;
    const y=Phaser.Math.Clamp(py-38,upper,Math.max(upper,lower));
    return { x, y, hw, hh, zoom };
  }

  /**
   * In the office Pix may walk on every bit of floor the camera can show him on, and nowhere else:
   * a tile is closed only if the camera, stopped at the edge of the room, would lose Pix there.
   * Depends on the screen size, so it is worked out again when the window changes.
   */
  private updateOfficeReach(): void {
    const cam = this.cameras.main;
    const sig = cam.width + 'x' + cam.height;
    if (sig === this.officeReachSig) return;
    this.officeReachSig = sig;
    this.officeBlock.clear();
    const S = ROOM_SIZE + ROOM_MARGIN;
    POI.rooms.forEach((rm, f) => {
      for (let i = rm.i0; i < rm.i0 + S; i++) {
        for (let j = rm.j0; j < rm.j0 + S; j++) {
          const p = toScreen(i + 0.5, j + 0.5);
          const t = this.camTarget(p.x, p.y, f);
          const seen = Math.abs(p.x - t.x) <= t.hw - 34 && p.y - 100 >= t.y - t.hh && p.y + 18 <= t.y + t.hh;
          if (!seen) this.officeBlock.add(i * 1000 + j);
        }
      }
    });
  }

  private placePlayer(): void {
    const p = toScreen(this.pi, this.pj);
    const depth = groundDepth(this.pi, this.pj) + 3;
    this.player.setPosition(p.x, p.y).setDepth(depth);
    this.outline.setPosition(p.x, p.y);
    this.carried.setPosition(p.x, p.y - 100).setDepth(depth + 1);
  }

  update(_time: number, deltaMs: number): void {
    this.roomCamera(deltaMs / 1000);
    this.updateCulling();
    if (this.riding) return;
    this.updateHeapLeds(this.time.now);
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
          if (it && Math.hypot(it.i - this.pi, it.j - this.pj) <= Math.max(1.25, it.r + 0.4) + 0.3) this.useObject(it);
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
      this.dashAnimT = 0.34;
      sfx.dash();
    }

    let moving = false;
    if (mag > 0.1) {
      const dir = pathDir ?? screenDirToMap(dx, dy);
      // Which way Pix looks on screen.
      const sx = pathDir ? dir.di - dir.dj : dx, sy = pathDir ? (dir.di + dir.dj) / 2 : dy;
      if (Math.abs(sx) > 0.05 || Math.abs(sy) > 0.05) this.facing = Math.abs(sx) > Math.abs(sy) ? (sx < 0 ? 'left' : 'right') : sy < 0 ? 'up' : 'down';
      moving = true;
      const speed = PLAYER_SPEED * mag * (this.dashT > 0 ? 3.2 : 1);
      const oi = this.pi, oj = this.pj;
      const ni = this.pi + dir.di * speed * dt;
      const nj = this.pj + dir.dj * speed * dt;
      if (this.free(ni, this.pj) && !this.bumpsSolid(this.pi, this.pj, ni, this.pj)) this.pi = ni;
      if (this.free(this.pi, nj) && !this.bumpsSolid(this.pi, this.pj, this.pi, nj)) this.pj = nj;
      if (pathDir) {
        const sx = dir.di - dir.dj;
        if (Math.abs(sx) > 0.3) this.facingLeft = sx < 0;
        // Give up if something blocks the way.
        const moved = Math.hypot(this.pi - oi, this.pj - oj);
        this.stuckT = moved < speed * dt * 0.2 ? this.stuckT + dt : 0;
        if (this.stuckT > 0.4) this.clearPath();
      } else if (Math.abs(dx) > 0.2) this.facingLeft = dx < 0;
    }

    // Sprite animation: idle, walk or a one-shot dash, in four directions.
    this.facingLeft = this.facing === 'left';
    this.dashAnimT -= dt;
    if (this.dead) moving = false;
    const animKey = this.dashAnimT > 0 ? `pix-dash-${this.facing}` : moving ? `pix-walk-${this.facing}` : `pix-idle-${this.facing}`;
    if (!this.dead && this.player.anims.currentAnim?.key !== animKey) this.player.play(animKey);
    this.outline.setTexture(this.player.texture.key, this.player.frame.name);
    this.carried.setVisible(!!state.carryingBlock);
    this.placePlayer();

    this.updateCave(dt);
    this.updateMol(dt);
    this.updateCats();
    this.updateWeather(dt);
    if (this.selected) {
      if (!this.selected.prompt()) this.deselect();
      else this.placeSelection();
    }
    if (this.motes) {
      const cam = this.cameras.main;
      this.motes.setPosition(cam.midPoint.x, cam.midPoint.y);
      this.motes.emitting = !inRoom(this.pi);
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
    // Cats walking behind Pix are home once he steps into Mól's cave.
    if (home && state.catsFollow.length && !this.busy && !this.dead) void this.run(() => this.deliverCats());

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
    if (usePressed && best && !locked) this.useObject(best);

    if (this.dead) return;
    state.pos = { i: this.pi, j: this.pj };
    this.lastSave += dt;
    if (this.lastSave > 10) {
      this.lastSave = 0;
      saveGame();
    }
  }

  /** Inside a cave its front wall is cut down to a low stub, so Pix and the room stay in view. */
  private updateCave(dt: number): void {
    const here = caveAt(this.pi, this.pj);
    for (const c of POI.caves) {
      const target = here === c.id ? 0 : 1;
      let a = this.caveAlpha.get(c.id) ?? 1;
      if (Math.abs(a - target) <= 0.001) continue;
      a += (target - a) * Math.min(1, dt * 8);
      if (Math.abs(a - target) < 0.01) a = target;
      this.caveAlpha.set(c.id, a);
      const cut = this.caveCut.get(c.id)!;
      for (const w of cut.walls) {
        w.lo.setAlpha(a);
        w.up?.setAlpha(a);
      }
      for (const d of cut.doors) d.setAlpha(a);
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
        if (i < 0 || j < 0 || i >= WORLD_N || j >= WORLD_N) continue;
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
    if (this.pi > 54.5 && this.pi < MAP_N && this.pj > 7 && this.pj < 18) {
      setFlag('edgeSeen');
      void this.run(() => say([{ sp: 'system', key: 'edge.view' }]));
    }
  }

  private refreshUI(): void {
    bus.emit('hud:refresh');
  }
}
