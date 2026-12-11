import Phaser from 'phaser';
import { inSafeZone } from './map';
import { groundDepth, toScreen } from '../iso';

type Mode = 'patrol' | 'pause' | 'chase' | 'search' | 'return' | 'investigate';

export interface ScannerHost {
  blocksView(i: number, j: number): boolean;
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
  private t = 0;
  private chaseFrom = { i: 0, j: 0 };
  private shootCd = 0;

  constructor(scene: Phaser.Scene, private host: ScannerHost, private path: Pt[]) {
    const p = path[0];
    this.i = p.i;
    this.j = p.j;
    this.wp = 1;
    this.cone = scene.add.graphics().setDepth(-800000);
    this.shadow = scene.add.image(0, 0, 'shadow').setScale(0.8);
    this.sprite = scene.add.image(0, 0, 'scanner');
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
    const di = ti - this.i, dj = tj - this.j;
    const d = Math.hypot(di, dj);
    if (d < 0.08) return true;
    const step = Math.min(d, this.speed * dt);
    const ni = this.i + (di / d) * step, nj = this.j + (dj / d) * step;
    // Never fly into Mól's corner.
    if (!inSafeZone(ni, nj) || inSafeZone(this.i, this.j)) {
      this.i = ni;
      this.j = nj;
    }
    const want = Math.atan2(dj, di);
    this.angle += Phaser.Math.Angle.Wrap(want - this.angle) * Math.min(1, dt * 6);
    return d - step < 0.08;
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
    const bob = Math.sin(this.t * 3) * 4;
    this.shadow.setPosition(g.x, g.y).setDepth(groundDepth(this.i, this.j) + 1);
    this.sprite.setPosition(g.x, g.y - 62 + bob).setDepth(groundDepth(this.i, this.j) + 6);
    this.sprite.setTexture(this.mode === 'chase' ? 'scanner_alert' : 'scanner');

    // Vision cone, cut short wherever junk blocks the view.
    const alert = this.mode === 'chase';
    const pts: Phaser.Math.Vector2[] = [new Phaser.Math.Vector2(g.x, g.y)];
    const n = 14;
    for (let k = 0; k <= n; k++) {
      const a = this.angle - this.halfAngle + (2 * this.halfAngle * k) / n;
      const len = this.rayLength(a, this.range);
      const s = toScreen(this.i + Math.cos(a) * len, this.j + Math.sin(a) * len);
      pts.push(new Phaser.Math.Vector2(s.x, s.y));
    }
    this.cone.clear();
    this.cone.fillStyle(0xff2846, alert ? 0.3 : 0.17);
    this.cone.fillPoints(pts, true);
    this.cone.lineStyle(2, 0xff2846, alert ? 0.8 : 0.45);
    this.cone.strokePoints(pts, true);
  }
}
