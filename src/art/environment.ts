import Phaser from 'phaser';
import { HALF_W, HALF_H, TILE_W, TILE_H, WALL_H, NEON } from '../config';
import { boxCanvas, drawBox, lerp, makeCanvas, poly, register, rng, type Ctx } from './canvas';

const WALL = { top: '#3a2433', left: '#2a1826', right: '#1d101a', edge: 'rgba(255,120,90,0.55)' };

function diamond(ctx: Ctx, cx: number, cy: number, fill: string, stroke?: string): void {
  poly(ctx, [[cx, cy - HALF_H], [cx + HALF_W, cy], [cx, cy + HALF_H], [cx - HALF_W, cy]], fill, stroke, 0, 1);
}

/** Sand floor tiles, dust lines, the cave floor and the cliff at the edge of the Bin. */
export function makeFloor(scene: Phaser.Scene): void {
  const tones = ['#1b1222', '#1e1425', '#21162a', '#18101f'];
  tones.forEach((tone, k) => {
    const { cv, ctx } = makeCanvas(TILE_W + 2, TILE_H + 2);
    diamond(ctx, HALF_W + 1, HALF_H + 1, tone);
    // Pixel specks of digital sand.
    const r = rng(100 + k);
    for (let n = 0; n < 7; n++) {
      const u = r() - 0.5, v = r() - 0.5;
      const x = HALF_W + 1 + (u - v) * HALF_W * 0.9;
      const y = HALF_H + 1 + (u + v) * HALF_H * 0.9;
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,160,120,0.22)' : 'rgba(170,130,255,0.18)';
      ctx.fillRect(x, y, 2, 2);
    }
    register(scene, `floor_${k}`, cv, HALF_W + 1, HALF_H + 1);
  });

  {
    const { cv, ctx } = makeCanvas(TILE_W + 2, TILE_H + 2);
    diamond(ctx, HALF_W + 1, HALF_H + 1, '#33231f', 'rgba(255,170,90,0.12)');
    register(scene, 'floor_cave', cv, HALF_W + 1, HALF_H + 1);
  }

  // Glowing dust ripples laid over the sand (dunes).
  for (let k = 0; k < 3; k++) {
    const w = 220, h = 40;
    const { cv, ctx } = makeCanvas(w, h);
    ctx.save();
    ctx.shadowColor = '#ff8a5c';
    ctx.shadowBlur = 8;
    ctx.strokeStyle = `rgba(255,${130 + k * 20},100,0.22)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 6; x <= w - 6; x += 4) {
      const y = h / 2 + Math.sin(x / (28 + k * 6) + k) * 7 + Math.sin(x / 11) * 1.5;
      const fade = Math.sin(((x - 6) / (w - 12)) * Math.PI);
      if (x === 6) ctx.moveTo(x, y);
      else ctx.lineTo(x, y + (1 - fade) * 2);
    }
    ctx.stroke();
    ctx.restore();
    register(scene, `dust_${k}`, cv, w / 2, h / 2);
  }

  // Cliff tile at the edge of the Bin: floor plus faces dropping into the void.
  {
    const drop = 90;
    const { cv, ctx } = makeCanvas(TILE_W + 20, TILE_H + drop + 20);
    const cx = HALF_W + 10, cy = HALF_H + 10;
    const T: [number, number] = [cx, cy - HALF_H], R: [number, number] = [cx + HALF_W, cy];
    const B: [number, number] = [cx, cy + HALF_H], L: [number, number] = [cx - HALF_W, cy];
    const g = ctx.createLinearGradient(0, cy, 0, cy + drop);
    g.addColorStop(0, '#2a1626');
    g.addColorStop(1, 'rgba(10,5,12,0)');
    poly(ctx, [L, B, [B[0], B[1] + drop], [L[0], L[1] + drop]], g);
    poly(ctx, [B, R, [R[0], R[1] + drop], [B[0], B[1] + drop]], g);
    diamond(ctx, cx, cy, '#1a1020');
    ctx.save();
    ctx.shadowColor = NEON.amber;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(255,170,90,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    ctx.lineTo(B[0], B[1]);
    ctx.lineTo(R[0], R[1]);
    ctx.stroke();
    ctx.restore();
    void T;
    register(scene, 'cliff', cv, cx, cy);
  }
}

/** Bin wall blocks, the cave roof slab and the cave's back-wall light. */
export function makeWalls(scene: Phaser.Scene): void {
  for (let v = 0; v < 3; v++) {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { L, B, R } = drawBox(ctx, ox, oy, 1, 1, WALL_H, WALL);
    // Rock strata on both visible faces.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,140,100,0.16)';
    ctx.lineWidth = 1;
    for (let s = 18 + v * 5; s < WALL_H - 6; s += 24) {
      ctx.beginPath();
      ctx.moveTo(L[0], L[1] - s);
      ctx.lineTo(B[0], B[1] - s - 3);
      ctx.lineTo(R[0], R[1] - s + 2);
      ctx.stroke();
    }
    if (v === 1) {
      // A glowing crack.
      ctx.shadowColor = NEON.pink;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = 'rgba(255,61,242,0.75)';
      ctx.lineWidth = 1.5;
      const a = lerp(L, B, 0.3);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1] - 20);
      ctx.lineTo(a[0] + 8, a[1] - 50);
      ctx.lineTo(a[0] + 3, a[1] - 70);
      ctx.lineTo(a[0] + 12, a[1] - 100);
      ctx.stroke();
    }
    if (v === 2) {
      // Junk stuck in the wall.
      const a = lerp(B, R, 0.45);
      ctx.fillStyle = 'rgba(0,240,255,0.25)';
      ctx.strokeStyle = NEON.cyan;
      ctx.shadowColor = NEON.cyan;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(a[0] - 8, a[1] - 64, 14, 11);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    register(scene, `wall_${v}`, cv, ox, oy, WALL_H);
  }

  // Roof slab (only the top face), used over the cave.
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const T: [number, number] = [ox, oy - WALL_H];
    poly(ctx, [T, [ox + HALF_W, oy + HALF_H - WALL_H], [ox, oy + TILE_H - WALL_H], [ox - HALF_W, oy + HALF_H - WALL_H]], WALL.top, WALL.edge);
    register(scene, 'roof', cv, ox, oy, WALL_H);
  }

  // Front wall piece with a doorway (cave entrance).
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { L, B } = drawBox(ctx, ox, oy, 1, 1, WALL_H, WALL);
    // Dark arch on the front (left) face.
    const a = lerp(L, B, 0.18), b = lerp(L, B, 0.82);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(a[0], a[1] - 62);
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 100, b[0], b[1] - 62);
    ctx.lineTo(b[0], b[1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, a[1] - 90, 0, a[1]);
    g.addColorStop(0, '#0a0508');
    g.addColorStop(1, '#3a2418');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = NEON.amber;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(255,179,71,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    register(scene, 'wall_door', cv, ox, oy, WALL_H);
  }

  // Warm light glow for the inside of the cave.
  {
    const s = 360;
    const { cv, ctx } = makeCanvas(s, s / 2);
    const g = ctx.createRadialGradient(s / 2, s / 4, 4, s / 2, s / 4, s / 2);
    g.addColorStop(0, 'rgba(255,180,90,0.35)');
    g.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s / 2);
    register(scene, 'cave_glow', cv, s / 2, s / 4);
  }
}

const HEAP_COLS = [NEON.pink, NEON.cyan, NEON.green, NEON.amber, NEON.violet];

/** Junk heaps: piles of file icons, folders, cubes, triangles and orbs. */
export function makeHeaps(scene: Phaser.Scene): void {
  const make = (key: string, seed: number, scale: number, tall: boolean): void => {
    const W = 170, H = tall ? 190 : 130;
    const { cv, ctx } = makeCanvas(W, H);
    const cx = W / 2, cy = H - 26;
    const r = rng(seed);
    // Sand mound.
    const mg = ctx.createRadialGradient(cx, cy - 4, 4, cx, cy, 66 * scale);
    mg.addColorStop(0, '#4a3040');
    mg.addColorStop(1, 'rgba(40,25,40,0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 66 * scale, 27 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    const n = Math.round((tall ? 18 : 10) * scale + 3);
    const peak = tall ? 135 : 58;
    const items: { dx: number; dy: number; s: number; type: number; col: string; rot: number }[] = [];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      items.push({
        dx: (r() - 0.5) * 92 * scale * (1 - t * (tall ? 0.85 : 0.7)),
        dy: -t * peak * scale - r() * 6,
        s: (1 - t * 0.45) * (9 + r() * 7) * scale,
        type: Math.floor(r() * 6),
        col: HEAP_COLS[Math.floor(r() * HEAP_COLS.length)],
        rot: (r() - 0.5) * 0.9,
      });
    }
    items.sort((a, b) => b.dy - a.dy);
    for (const it of items) {
      ctx.save();
      ctx.translate(cx + it.dx, cy + it.dy - 6);
      ctx.rotate(it.rot);
      ctx.shadowColor = it.col;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = it.col;
      ctx.lineWidth = 1.6;
      ctx.fillStyle = '#1e1426';
      const s = it.s;
      ctx.beginPath();
      switch (it.type) {
        case 0: // cube face
          ctx.rect(-s, -s, 2 * s, 2 * s);
          break;
        case 1: // triangle
          ctx.moveTo(0, -s * 1.2);
          ctx.lineTo(s * 1.1, s * 0.8);
          ctx.lineTo(-s * 1.1, s * 0.8);
          ctx.closePath();
          break;
        case 2: // file icon
          ctx.moveTo(-s * 0.8, -s);
          ctx.lineTo(s * 0.4, -s);
          ctx.lineTo(s * 0.8, -s * 0.6);
          ctx.lineTo(s * 0.8, s);
          ctx.lineTo(-s * 0.8, s);
          ctx.closePath();
          break;
        case 3: // folder
          ctx.moveTo(-s, -s * 0.5);
          ctx.lineTo(-s * 0.3, -s * 0.5);
          ctx.lineTo(-s * 0.1, -s * 0.8);
          ctx.lineTo(s, -s * 0.8);
          ctx.lineTo(s, s * 0.7);
          ctx.lineTo(-s, s * 0.7);
          ctx.closePath();
          break;
        case 4: // orb
          ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
          break;
        default: // small monitor
          ctx.rect(-s * 1.1, -s * 0.8, s * 2.2, s * 1.5);
      }
      ctx.fill();
      ctx.stroke();
      if (it.type === 2 || it.type === 5) {
        ctx.beginPath();
        ctx.moveTo(-s * 0.4, -s * 0.15);
        ctx.lineTo(s * 0.4, -s * 0.15);
        ctx.moveTo(-s * 0.4, s * 0.3);
        ctx.lineTo(s * 0.4, s * 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }
    register(scene, key, cv, cx, cy, tall ? 130 * scale : 55 * scale);
  };
  for (let k = 0; k < 6; k++) make(`heap_${k}`, 11 + k * 17, 0.85 + (k % 3) * 0.12, false);
  for (let k = 0; k < 3; k++) make(`tall_${k}`, 301 + k * 23, 0.9 + k * 0.05, true);
}

/** Small props: buried monitor, cable, bits, data blocks, plate, note, container, furniture, panel. */
export function makeProps(scene: Phaser.Scene): void {
  // Half-buried monitor.
  {
    const { cv, ctx } = makeCanvas(80, 60);
    ctx.save();
    ctx.translate(40, 44);
    ctx.rotate(-0.22);
    ctx.fillStyle = '#120c1c';
    ctx.strokeStyle = NEON.cyan;
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-22, -32, 44, 30, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,240,255,0.25)';
    ctx.fillRect(-17, -27, 34, 20);
    ctx.fillStyle = NEON.cyan;
    ctx.fillRect(-14, -14, 26, 3);
    ctx.restore();
    register(scene, 'monitor', cv, 40, 46);
  }
  // Loose cable decal.
  {
    const { cv, ctx } = makeCanvas(130, 40);
    ctx.save();
    ctx.strokeStyle = NEON.pink;
    ctx.lineWidth = 2;
    ctx.shadowColor = NEON.pink;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(6, 22);
    ctx.bezierCurveTo(40, 36, 60, 4, 124, 18);
    ctx.stroke();
    ctx.restore();
    register(scene, 'cable', cv, 65, 20);
  }
  // Bit (coin).
  {
    const { cv, ctx } = makeCanvas(28, 34);
    ctx.save();
    ctx.shadowColor = NEON.green;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#b6ff9e';
    ctx.beginPath();
    ctx.moveTo(14, 4);
    ctx.lineTo(22, 15);
    ctx.lineTo(14, 26);
    ctx.lineTo(6, 15);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(12, 11, 3, 5);
    ctx.restore();
    register(scene, 'bit', cv, 14, 30);
  }
  // Ground shadow.
  {
    const { cv, ctx } = makeCanvas(44, 22);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(22, 11, 20, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    register(scene, 'shadow', cv, 22, 11);
  }
  // Data block.
  {
    const { cv, ctx, ox, oy } = boxCanvas(0.4, 0.4, 20, 10);
    drawBox(ctx, ox, oy, 0.4, 0.4, 20, { top: '#1f5d55', left: '#164640', right: '#0e2f2b', edge: NEON.green });
    ctx.save();
    ctx.fillStyle = NEON.green;
    ctx.shadowColor = NEON.green;
    ctx.shadowBlur = 8;
    ctx.fillRect(ox - 6, oy - 4, 3, 3);
    ctx.fillRect(ox - 1, oy - 1, 3, 3);
    ctx.restore();
    register(scene, 'block', cv, ox, oy + 8, 20);
  }
  // Power plate.
  {
    const { cv, ctx } = makeCanvas(TILE_W + 20, TILE_H + 20);
    const cx = HALF_W + 10, cy = HALF_H + 10;
    poly(ctx, [[cx, cy - HALF_H + 6], [cx + HALF_W - 10, cy], [cx, cy + HALF_H - 6], [cx - HALF_W + 10, cy]], 'rgba(0,240,255,0.10)', NEON.cyan, 12);
    register(scene, 'plate', cv, cx, cy);
  }
  // Torn note.
  {
    const { cv, ctx } = makeCanvas(40, 30);
    ctx.save();
    ctx.translate(20, 16);
    ctx.rotate(0.3);
    ctx.shadowColor = NEON.amber;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffe2b3';
    ctx.beginPath();
    ctx.moveTo(-10, -7);
    ctx.lineTo(10, -7);
    ctx.lineTo(8, 0);
    ctx.lineTo(11, 7);
    ctx.lineTo(-10, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7a4a1a';
    ctx.fillRect(-7, -3, 12, 1.5);
    ctx.fillRect(-7, 1, 8, 1.5);
    ctx.restore();
    register(scene, 'note', cv, 20, 22);
  }
  // Restore module (curved arrow icon).
  {
    const { cv, ctx } = makeCanvas(48, 48);
    ctx.save();
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#aaffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(24, 24, 13, Math.PI * 0.15, Math.PI * 1.75);
    ctx.stroke();
    ctx.fillStyle = '#aaffff';
    ctx.beginPath();
    ctx.moveTo(33, 9);
    ctx.lineTo(41, 18);
    ctx.lineTo(29, 21);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    register(scene, 'module', cv, 24, 24);
  }
  // Old container (2 x 1 tiles), closed and open.
  for (const open of [false, true]) {
    const h = 58;
    const { cv, ctx, ox, oy } = boxCanvas(2, 1, h + 20);
    const { L, B } = drawBox(ctx, ox, oy, 2, 1, h, { top: '#5a1e1a', left: '#421511', right: '#2c0d0a', edge: '#ff5a3d' });
    // Ribs on the front face.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,90,61,0.35)';
    ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      const p = lerp(L, B, k / 4);
      ctx.beginPath();
      ctx.moveTo(p[0], p[1] - 4);
      ctx.lineTo(p[0], p[1] - h + 4);
      ctx.stroke();
    }
    // Four lock lights.
    const lights = open ? [true, true, true, true] : [false, false, false, false];
    for (let k = 0; k < 4; k++) {
      const p = lerp(L, B, 0.25 + k * 0.17);
      ctx.shadowColor = lights[k] ? '#ffe14d' : '#000';
      ctx.shadowBlur = lights[k] ? 10 : 0;
      ctx.fillStyle = lights[k] ? '#ffe14d' : '#4a2a20';
      ctx.fillRect(p[0] - 3, p[1] - 34, 7, 9);
    }
    if (open) {
      const a = lerp(L, B, 0.08), b = lerp(L, B, 0.22);
      const g = ctx.createLinearGradient(0, a[1] - h, 0, a[1]);
      g.addColorStop(0, 'rgba(0,240,255,0.6)');
      g.addColorStop(1, 'rgba(0,240,255,0.1)');
      poly(ctx, [[a[0], a[1] - 4], [b[0], b[1] - 4], [b[0], b[1] - h + 6], [a[0], a[1] - h + 6]], g, NEON.cyan);
    }
    ctx.restore();
    register(scene, open ? 'container_open' : 'container', cv, ox, oy, h);
  }
  // Bed (2 x 1 along i).
  {
    const { cv, ctx, ox, oy } = boxCanvas(1.7, 0.95, 26);
    drawBox(ctx, ox, oy, 1.7, 0.95, 12, { top: '#5b3f6e', left: '#43305a', right: '#2f2141', edge: '#c79bff' });
    drawBox(ctx, ox + 4, oy + 2, 0.45, 0.85, 20, { top: '#e8dcff', left: '#b9a8e0', right: '#9a88c4', edge: '#ffffff' });
    drawBox(ctx, ox + 0.55 * HALF_W, oy + 0.55 * HALF_H + 1, 1.1, 0.85, 15, { top: '#7a4fa0', left: '#5d3c7d', right: '#43295c', edge: '#c79bff' });
    register(scene, 'bed', cv, ox, oy, 26);
  }
  // Desk with monitor and cursor lamp.
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 0.6, 90);
    drawBox(ctx, ox, oy, 1, 0.6, 26, { top: '#6b4a2e', left: '#523822', right: '#3a2716', edge: NEON.amber });
    const mx = ox + 2, my = oy - 6;
    ctx.save();
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#062028';
    ctx.strokeStyle = NEON.cyan;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(mx - 14, my - 46, 28, 20, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = NEON.cyan;
    ctx.fillRect(mx - 9, my - 41, 12, 2);
    ctx.fillRect(mx - 9, my - 36, 17, 2);
    // Cursor lamp.
    const lx = ox + 26, ly = oy - 2;
    ctx.fillStyle = '#ffd27a';
    ctx.shadowColor = NEON.amber;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(lx, ly - 64);
    ctx.lineTo(lx + 10, ly - 51);
    ctx.lineTo(lx + 4, ly - 51);
    ctx.lineTo(lx + 7, ly - 42);
    ctx.lineTo(lx + 3, ly - 41);
    ctx.lineTo(lx, ly - 50);
    ctx.lineTo(lx - 5, ly - 45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    register(scene, 'desk', cv, ox, oy, 60);
  }
  // Plug panel (thin box), off and on.
  for (const on of [false, true]) {
    const h = 74;
    const { cv, ctx, ox, oy } = boxCanvas(0.55, 0.35, h);
    const { L, B } = drawBox(ctx, ox, oy, 0.55, 0.35, h, { top: '#24425a', left: '#183247', right: '#0f2233', edge: on ? NEON.cyan : 'rgba(0,240,255,0.35)' });
    const p = lerp(L, B, 0.5);
    ctx.save();
    ctx.fillStyle = on ? NEON.cyan : '#1d4a5a';
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = on ? 14 : 0;
    ctx.fillRect(p[0] - 7, p[1] - 50, 4, 8);
    ctx.fillRect(p[0] + 2, p[1] - 52, 4, 8);
    ctx.restore();
    register(scene, on ? 'panel_on' : 'panel', cv, ox, oy, h);
  }
  // Shelf with junk on the cave back wall.
  {
    const { cv, ctx } = makeCanvas(110, 70);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,180,90,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(6, 60);
    ctx.lineTo(100, 13);
    ctx.stroke();
    [NEON.pink, NEON.cyan, NEON.green, NEON.amber].forEach((col, k) => {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.75;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.fillRect(14 + k * 20, 40 - k * 10, 10, 13);
    });
    ctx.restore();
    register(scene, 'shelf', cv, 55, 66);
  }
}
