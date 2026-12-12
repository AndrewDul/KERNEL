import Phaser from 'phaser';
import { inSafeZone } from './map';
import { groundDepth, toScreen } from '../iso';

type Mode = 'patrol' | 'pause' | 'chase' | 'search' | 'return' | 'investigate';

export interface ScannerHost {
  blocksView(i: number, j: number): boolean;
  /** Room for the drone's body here (no wall, junk or furniture). */
  flyFree(i: number, j: number): boolean;
  /** Straight flight from a to b touches nothing. */
  flyLine(a: Pt, b: Pt): boolean;
  /** A route round obstacles, ending as close to b as the drone can get. */
  flyRoute(a: Pt, b: Pt): Pt[] | null;
  playerPos(): { i: number; j: number };
  playerHidden(): boolean;
  onSpotted(): void;
  onLost(): void;
  onCaught(): void;
  /** Fire a laser bolt from the drone towards a point. */
  onShoot(fromI: number, fromJ: number, toI: number, toJ: number): void;
}

type Pt = { i: number; j: number };

/** The only enemy type of chapter 1: a flying drone that patrols a loop over the Bin. */
export class Scanner {
  i: number;
  j: number;
  angle = 0;
  mode: Mode = 'patrol';
  boosted = false;
  private wp = 0;
  private timer = 0;
  private baseAngle = 0;
  private lostTimer = 0;
  private target = { i: 0, j: 0 };
  private sprite: Phaser.GameObjects.Image;
  private shadow: Phaser.GameObjects.Image;
  private cone: Phaser.GameObjects.Graphics;
  /** Light beam from the drone's lens down to the ground. */
  private beam: Phaser.GameObjects.Graphics;
  private lastX = 0;
  private tilt = 0;
  private t = 0;
  private chaseFrom = { i: 0, j: 0 };
  /** Waypoints round walls and junk towards the current goal. */
  private route: Pt[] = [];
  private routeGoal = { i: -99, j: -99 };
  private routeT = 0;
  /** Cached answer to "can I fly straight to the goal?", refreshed a few times a second. */
  private lineOk = false;
  private lineT = 0;
  private lineGoal = { i: -99, j: -99 };
  /** Reused points for the vision cone (no new objects every frame). */
  private conePts: Phaser.Math.Vector2[] = Array.from({ length: 16 }, () => new Phaser.Math.Vector2());
  private rayLens = new Float32Array(15);
  private bandPts: Phaser.Math.Vector2[] = Array.from({ length: 15 }, () => new Phaser.Math.Vector2());
  private shootCd = 0;

  constructor(private scene: Phaser.Scene, private host: ScannerHost, private path: Pt[]) {
    const p = path[0];
    this.i = p.i;
    this.j = p.j;
    this.wp = 1;
    this.cone = scene.add.graphics().setDepth(-800000);
    this.beam = scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    this.shadow = scene.add.image(0, 0, 'shadow').setScale(0.8);
    this.sprite = scene.add.image(0, 0, 'scanner').setScale(0.9);
  }

  get speed(): number {
    const chase = this.mode === 'chase';
    const base = chase ? 2.75 : 1.6;
    return base * (this.boosted ? 1.22 : 1);
  }
  get range(): number {
    return this.boosted ? 6.2 : 5;
  }
  get halfAngle(): number {
    return this.boosted ? 0.55 : 0.43;
  }

  get chasing(): boolean {
    return this.mode === 'chase';
  }

  reset(): void {
    const p = this.path[0];
    this.i = p.i;
    this.j = p.j;
    this.wp = 1;
    this.mode = 'patrol';
    this.lostTimer = 0;
    this.route = [];
  }

  investigate(i: number, j: number): void {
    if (this.mode === 'chase') return;
    this.target = { i, j };
    this.mode = 'investigate';
  }

  private canSee(): boolean {
    if (this.host.playerHidden()) return false;
    const p = this.host.playerPos();
    const di = p.i - this.i, dj = p.j - this.j;
    const d = Math.hypot(di, dj);
    if (d > this.range) return false;
    if (d > 0.6) {
      const a = Math.atan2(dj, di);
      if (Math.abs(Phaser.Math.Angle.Wrap(a - this.angle)) > this.halfAngle) return false;
    }
    return this.rayLength(Math.atan2(dj, di), d) >= d - 0.05;
  }

  /** How far the scanner can see in a direction before junk blocks the view. */
  private rayLength(a: number, max: number): number {
    const ci = Math.cos(a), cj = Math.sin(a);
    for (let s = 0.3; s < max; s += 0.25) {
      if (this.host.blocksView(this.i + ci * s, this.j + cj * s)) return s;
    }
    return max;
  }

  private moveTo(ti: number, tj: number, dt: number): boolean {
    const di0 = ti - this.i, dj0 = tj - this.j;
    const d0 = Math.hypot(di0, dj0);
    if (d0 < 0.08) return true;
    // Fly straight when nothing is in the way, otherwise follow a route round walls and junk.
    let ni0 = ti, nj0 = tj, final = true;
    const here = { i: this.i, j: this.j };
    this.lineT -= dt;
    if (this.lineT <= 0 || Math.hypot(ti - this.lineGoal.i, tj - this.lineGoal.j) > 0.5) {
      this.lineOk = this.host.flyLine(here, { i: ti, j: tj });
      this.lineGoal = { i: ti, j: tj };
      this.lineT = 0.12 + Math.random() * 0.08;
    }
    if (!this.lineOk) {
      this.routeT -= dt;
      // Replan only when the goal moved (a chase), never on a fixed timer for a fixed goal; the
      // short random delay keeps the four drones from planning in the same frame.
      const moved = Math.hypot(ti - this.routeGoal.i, tj - this.routeGoal.j) > 0.7;
      if (!this.route.length || (moved && this.routeT <= 0) || this.routeT < -5) {
        this.route = this.host.flyRoute(here, { i: ti, j: tj }) ?? [];
        this.routeGoal = { i: ti, j: tj };
        this.routeT = 0.5 + Math.random() * 0.4;
        if (!this.route.length) return true; // nowhere to go: treat the goal as reached
      }
      while (this.route.length && Math.hypot(this.route[0].i - this.i, this.route[0].j - this.j) < 0.15) this.route.shift();
      while (this.route.length > 1 && this.host.flyLine(here, this.route[1])) this.route.shift();
      // The route ended as close as the drone can get to a goal inside junk.
      if (!this.route.length) return true;
      ni0 = this.route[0].i;
      nj0 = this.route[0].j;
      final = false;
    } else this.route = [];
    const di = ni0 - this.i, dj = nj0 - this.j;
    const d = Math.hypot(di, dj);
    const step = Math.min(d, this.speed * dt);
    if (d > 1e-4) {
      const ni = this.i + (di / d) * step, nj = this.j + (dj / d) * step;
      // Never fly into Mól's corner, a wall or a heap.
      const ok = (a: number, b: number): boolean =>
        (!inSafeZone(a, b) || inSafeZone(this.i, this.j)) && (this.host.flyFree(a, b) || !this.host.flyFree(this.i, this.j));
      if (ok(ni, nj)) { this.i = ni; this.j = nj; }
      // Brushing past a corner: slide along it, or settle back to the middle of the tile.
      else if (ok(ni, this.j)) this.i = ni;
      else if (ok(this.i, nj)) this.j = nj;
      else {
        const ci = Math.floor(this.i) + 0.5, cj = Math.floor(this.j) + 0.5;
        const dc = Math.hypot(ci - this.i, cj - this.j);
        if (dc > 1e-3) {
          const k = Math.min(1, step / dc);
          this.i += (ci - this.i) * k;
          this.j += (cj - this.j) * k;
        }
        this.routeT = Math.min(this.routeT, -5);
        this.lineT = 0;
      }
      const want = Math.atan2(dj, di);
      this.angle += Phaser.Math.Angle.Wrap(want - this.angle) * Math.min(1, dt * 6);
    }
    return final && d - step < 0.08;
  }

  update(dt: number): void {
    this.t += dt;
    const seen = this.canSee();
    const p = this.host.playerPos();

    switch (this.mode) {
      case 'patrol': {
        const w = this.path[this.wp];
        if (this.moveTo(w.i, w.j, dt)) {
          this.mode = 'pause';
          this.timer = 1.8;
          this.baseAngle = this.angle;
        }
        break;
      }
      case 'pause': {
        this.timer -= dt;
        this.angle = this.baseAngle + Math.sin((1.8 - this.timer) * 3.4) * 1.0;
        if (this.timer <= 0) {
          this.wp = (this.wp + 1) % this.path.length;
          this.mode = 'patrol';
        }
        break;
      }
      case 'chase': {
        // Keep some distance and shoot; only ram Pix when he is very close.
        const pd = Math.hypot(p.i - this.i, p.j - this.j);
        if (pd > 2.6) this.moveTo(p.i, p.j, dt);
        this.angle = Math.atan2(p.j - this.j, p.i - this.i);
        if (pd < 0.55) this.host.onCaught();
        this.shootCd -= dt;
        if (seen && this.shootCd <= 0) {
          this.shootCd = this.boosted ? 0.8 : 1.15;
          this.host.onShoot(this.i, this.j, p.i, p.j);
        }
        if (!seen) {
          this.lostTimer += dt;
          if (this.lostTimer > 2.2) {
            this.mode = 'search';
            this.timer = 2.5;
            this.baseAngle = this.angle;
            this.host.onLost();
          }
        } else this.lostTimer = 0;
        break;
      }
      case 'search': {
        this.timer -= dt;
        this.angle = this.baseAngle + Math.sin((2.5 - this.timer) * 2.6) * 1.3;
        if (this.timer <= 0) this.mode = 'return';
        break;
      }
      case 'investigate': {
        if (this.moveTo(this.target.i, this.target.j, dt)) {
          this.mode = 'search';
          this.timer = 2.5;
          this.baseAngle = this.angle;
        }
        break;
      }
      case 'return': {
        let best = 0, bd = 1e9;
        this.path.forEach((w, k) => {
          const d = Math.hypot(w.i - this.i, w.j - this.j);
          if (d < bd) { bd = d; best = k; }
        });
        const w = this.path[best];
        if (this.moveTo(w.i, w.j, dt)) {
          this.wp = (best + 1) % this.path.length;
          this.mode = 'patrol';
        }
        break;
      }
    }
    if (seen && this.mode !== 'chase') {
      this.mode = 'chase';
      this.lostTimer = 0;
      this.chaseFrom = { i: this.i, j: this.j };
      this.shootCd = 0.7; // a short warning before the first shot
      this.host.onSpotted();
    }
    // Give up when Pix reaches Mól's corner or leads the drone too far from its route.
    if (this.mode === 'chase' && (inSafeZone(p.i, p.j) || Math.hypot(this.i - this.chaseFrom.i, this.j - this.chaseFrom.j) > 16)) {
      this.mode = 'return';
      this.host.onLost();
    }
    this.render();
  }

  private render(): void {
    const g = toScreen(this.i, this.j);
    const alert = this.mode === 'chase';
    const bob = Math.sin(this.t * 3) * 4 + Math.sin(this.t * 7.3) * 0.8;
    // Lean into the direction of flight and face where it is going.
    const vx = g.x - this.lastX;
    this.lastX = g.x;
    const lookX = Math.cos(this.angle) - Math.sin(this.angle);
    this.tilt += (Phaser.Math.Clamp(vx * 0.05, -0.18, 0.18) - this.tilt) * 0.12;
    const sx = 0.9 * (1 + Math.sin(this.t * 6) * 0.015);
    this.shadow.setPosition(g.x, g.y).setDepth(groundDepth(this.i, this.j) + 1).setScale(0.8 + bob * 0.01).setAlpha(0.7 - bob * 0.02);
    const dy = -62 + bob;
    this.sprite
      .setPosition(g.x, g.y + dy)
      .setDepth(groundDepth(this.i, this.j) + 6)
      .setTexture(alert ? 'scanner_alert' : 'scanner')
      .setFlipX(lookX > 0.05)
      .setRotation(this.tilt)
      .setScale(sx, 0.9);

    // Vision cone, cut short wherever junk blocks the view.
    // Far off screen there is nothing to draw: skip the cone and the beam.
    const view = this.scene.cameras.main.worldView;
    const onScreen = g.x > view.x - 420 && g.x < view.right + 420 && g.y > view.y - 320 && g.y < view.bottom + 320;
    this.cone.setVisible(onScreen);
    this.beam.setVisible(onScreen);
    if (!onScreen) return;
    const pts = this.conePts;
    pts[0].set(g.x, g.y);
    const n = 14;
    const lens = this.rayLens;
    for (let k = 0; k <= n; k++) {
      const a = this.angle - this.halfAngle + (2 * this.halfAngle * k) / n;
      const len = (lens[k] = this.rayLength(a, this.range));
      const s = toScreen(this.i + Math.cos(a) * len, this.j + Math.sin(a) * len);
      pts[k + 1].set(s.x, s.y);
    }
    this.cone.clear();
    const scanning = this.mode === 'investigate' || this.mode === 'search';
    const colour = alert ? 0xff495b : scanning ? 0xffb351 : 0x5fe5e7;
    // A red safety perimeter matches Mól's recorded warning in both languages.
    this.cone.fillStyle(0xe54e60, alert ? .23 : .11);
    this.cone.fillPoints(pts, true);
    this.cone.lineStyle(1.5, 0xf16575, alert ? .78 : .46);
    this.cone.strokePoints(pts, true);
    // A bright scan line sweeping outwards through the cone.
    const sweep = ((this.t * (alert ? 1.6 : 0.9)) % 1) * this.range;
    const band = this.bandPts;
    for (let k = 0; k <= n; k++) {
      const a = this.angle - this.halfAngle + (2 * this.halfAngle * k) / n;
      const len = Math.min(sweep, lens[k]);
      const s = toScreen(this.i + Math.cos(a) * len, this.j + Math.sin(a) * len);
      band[k].set(s.x, s.y);
    }
    this.cone.lineStyle(2, colour, (alert ? 0.75 : 0.5) * (1 - sweep / this.range));
    this.cone.strokePoints(band, false);

    // The beam: a soft red light from the lens down onto the cone.
    const lx = g.x + (lookX > 0.05 ? 6 : -6), ly = g.y + dy + 8;
    const near = toScreen(this.i + Math.cos(this.angle) * 0.9, this.j + Math.sin(this.angle) * 0.9);
    const side = toScreen(this.i + Math.cos(this.angle + 1.2) * 0.45, this.j + Math.sin(this.angle + 1.2) * 0.45);
    const side2 = toScreen(this.i + Math.cos(this.angle - 1.2) * 0.45, this.j + Math.sin(this.angle - 1.2) * 0.45);
    this.beam.clear().setDepth(groundDepth(this.i, this.j) + 5);
    const flick = 0.75 + 0.25 * Math.sin(this.t * 20);
    const angle=this.angle+Math.sin(this.t*(alert?4:1.8))*this.halfAngle*.94;
    const distance=this.rayLength(angle,this.range);
    const spot=toScreen(this.i+Math.cos(angle)*distance,this.j+Math.sin(angle)*distance);
    this.cone.lineStyle(1,colour,.55).lineBetween(g.x,g.y,spot.x,spot.y);
    this.cone.fillStyle(colour,.62).fillEllipse(spot.x,spot.y,7,3);
    this.beam.fillStyle(colour, (alert ? 0.22 : 0.12) * flick);
    this.beam.fillTriangle(lx, ly, side.x, side.y, near.x, near.y);
    this.beam.fillTriangle(lx, ly, side2.x, side2.y, near.x, near.y);
  }
}
