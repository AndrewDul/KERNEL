import Phaser from 'phaser';
import { HALF_H, HALF_W, NEON, TILE_H, TILE_W, WALL_H } from '../config';
import { boxCanvas, drawBox, lerp, makeCanvas, poly, register, type Ctx } from './canvas';

type P = [number, number];

/** Draw on the front-left face (L to B, faces +j). x: 0..40 across, y: 0 at the floor, negative upwards. */
function onLeftFace(ctx: Ctx, L: P, w: number, fn: () => void): void {
  ctx.save();
  ctx.transform((HALF_W * w) / 40, (HALF_H * w) / 40, 0, 1, L[0], L[1]);
  fn();
  ctx.restore();
}

/** Same for the front-right face (B to R, faces +i). */
function onRightFace(ctx: Ctx, B: P, d: number, fn: () => void): void {
  ctx.save();
  ctx.transform((HALF_W * d) / 40, (-HALF_H * d) / 40, 0, 1, B[0], B[1]);
  fn();
  ctx.restore();
}

function glow(ctx: Ctx, color: string, blur = 8): void {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}

function shadow(ctx: Ctx, cx: number, by: number, rx: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, by, rx, rx * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export const BUILDING_H = 210;
const CONCRETE = { top: '#2b3346', left: '#1f2536', right: '#161b28', edge: 'rgba(120,170,255,0.12)' };
const OFFICE = { top: '#2a3550', left: '#222b42', right: '#1a2135', edge: 'rgba(150,190,255,0.45)' };
const ROCK = { top: '#3a2433', left: '#2a1826', right: '#1d101a', edge: 'rgba(255,120,90,0.55)' };

/** One window of the Old Office: lit, dark or broken. */
function windowPane(ctx: Ctx, x: number, y: number, kind: number): void {
  ctx.save();
  ctx.fillStyle = '#070a12';
  ctx.fillRect(x, y, 12, 16);
  if (kind === 0) {
    glow(ctx, NEON.amber, 8);
    ctx.fillStyle = 'rgba(255,179,71,0.75)';
    ctx.fillRect(x + 1.5, y + 1.5, 9, 13);
  } else if (kind === 1) {
    glow(ctx, NEON.cyan, 6);
    ctx.fillStyle = 'rgba(0,240,255,0.35)';
    ctx.fillRect(x + 1.5, y + 1.5, 9, 13);
  } else if (kind === 3) {
    ctx.strokeStyle = 'rgba(160,200,255,0.6)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + 2);
    ctx.lineTo(x + 7, y + 9);
    ctx.lineTo(x + 4, y + 14);
    ctx.moveTo(x + 7, y + 9);
    ctx.lineTo(x + 11, y + 6);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(120,170,255,0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, 12, 16);
  ctx.restore();
}

/** Building blocks, office rooms, the cracked wall, the chest, stairs, rain and the junk souvenirs. */
export function makeExpansion(scene: Phaser.Scene): void {
  // The Old Office: three storeys of concrete with windows on both visible faces.
  for (let v = 0; v < 4; v++) {
    const door = v === 3;
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, BUILDING_H);
    const { L, B } = drawBox(ctx, ox, oy, 1, 1, BUILDING_H, CONCRETE);
    const floors = [-58, -122, -186];
    const face = (seed: number): void => {
      floors.forEach((y, f) => {
        windowPane(ctx, 7, y, (seed + f * 2) % 4);
        windowPane(ctx, 22, y, (seed + f * 3 + 1) % 4);
      });
      // Floor slabs.
      ctx.fillStyle = 'rgba(120,170,255,0.18)';
      for (const y of [-72, -136]) ctx.fillRect(0, y, 40, 2);
    };
    onLeftFace(ctx, L, 1, () => face(v));
    onRightFace(ctx, B, 1, () => {
      if (!door) {
        face(v + 2);
        return;
      }
      floors.slice(1).forEach((y, f) => {
        windowPane(ctx, 7, y, (f + 1) % 4);
        windowPane(ctx, 22, y, f % 4);
      });
      // Glass door with a neon frame and a flickering sign.
      ctx.save();
      ctx.fillStyle = '#05080e';
      ctx.fillRect(9, -48, 22, 48);
      glow(ctx, NEON.cyan, 10);
      ctx.strokeStyle = NEON.cyan;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(9, -48, 22, 48);
      ctx.beginPath();
      ctx.moveTo(20, -48);
      ctx.lineTo(20, 0);
      ctx.stroke();
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(6, -62, 28, 10);
      glow(ctx, NEON.pink, 8);
      ctx.fillStyle = NEON.pink;
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OFFICE', 20, -54.5);
      ctx.restore();
    });
    // Roof edge details on some tiles.
    if (v === 2) {
      ctx.save();
      glow(ctx, NEON.red, 8);
      ctx.strokeStyle = 'rgba(200,210,230,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ox, oy - BUILDING_H + HALF_H);
      ctx.lineTo(ox, oy - BUILDING_H + HALF_H - 26);
      ctx.stroke();
      ctx.fillStyle = NEON.red;
      ctx.beginPath();
      ctx.arc(ox, oy - BUILDING_H + HALF_H - 27, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    register(scene, door ? 'bwall_door' : `bwall_${v}`, cv, ox, oy, BUILDING_H);
  }

  // Office interior walls (back walls of the rooms).
  for (let v = 0; v < 3; v++) {
    const exit = v === 2;
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { L, B } = drawBox(ctx, ox, oy, 1, 1, WALL_H, OFFICE);
    const stripes = (): void => {
      ctx.fillStyle = 'rgba(150,190,255,0.12)';
      ctx.fillRect(0, -18, 40, 2);
      ctx.fillRect(0, -110, 40, 2);
    };
    onLeftFace(ctx, L, 1, () => {
      stripes();
      if (v === 0) {
        // Window with the night outside.
        ctx.fillStyle = '#04060d';
        ctx.fillRect(8, -96, 24, 40);
        ctx.fillStyle = 'rgba(255,61,242,0.5)';
        for (let k = 0; k < 6; k++) ctx.fillRect(10 + k * 3.5, -62 + (k % 3) * -4, 2, 6 + (k % 3) * 4);
        ctx.strokeStyle = 'rgba(150,190,255,0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(8, -96, 24, 40);
      } else {
        // Faded poster.
        ctx.fillStyle = 'rgba(155,123,255,0.35)';
        ctx.fillRect(11, -92, 18, 26);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = 'bold 5px monospace';
        ctx.fillText('TEAM', 13, -80);
        ctx.fillText('2009', 13, -73);
      }
    });
    onRightFace(ctx, B, 1, () => {
      stripes();
      if (exit) {
        ctx.save();
        ctx.fillStyle = '#05080e';
        ctx.fillRect(9, -52, 22, 52);
        glow(ctx, NEON.green, 10);
        ctx.strokeStyle = NEON.green;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(9, -52, 22, 52);
        ctx.fillStyle = NEON.green;
        ctx.font = 'bold 7px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('EXIT', 20, -58);
        ctx.restore();
      } else if (v === 1) {
        // Whiteboard with a forgotten chart.
        ctx.fillStyle = 'rgba(230,236,255,0.75)';
        ctx.fillRect(6, -98, 28, 20);
        ctx.strokeStyle = NEON.pink;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(8, -82);
        ctx.lineTo(15, -88);
        ctx.lineTo(22, -84);
        ctx.lineTo(31, -95);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#04060d';
        ctx.fillRect(8, -96, 24, 40);
        ctx.fillStyle = 'rgba(0,240,255,0.45)';
        for (let k = 0; k < 6; k++) ctx.fillRect(10 + k * 3.5, -62 + (k % 2) * -5, 2, 6 + (k % 3) * 3);
        ctx.strokeStyle = 'rgba(150,190,255,0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(8, -96, 24, 40);
      }
    });
    register(scene, exit ? 'iwall_exit' : `iwall_${v}`, cv, ox, oy, WALL_H);
  }

  // Lift door in the back wall: steel doors, a floor display and call buttons (faces +i).
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { B } = drawBox(ctx, ox, oy, 1, 1, WALL_H, OFFICE);
    onRightFace(ctx, B, 1, () => {
      ctx.save();
      // Frame.
      ctx.fillStyle = '#3a4560';
      ctx.fillRect(5, -76, 30, 76);
      // Two steel doors with a soft vertical sheen.
      const g = ctx.createLinearGradient(7, 0, 33, 0);
      g.addColorStop(0, '#5b6680');
      g.addColorStop(0.5, '#9aa6c0');
      g.addColorStop(1, '#5b6680');
      ctx.fillStyle = g;
      ctx.fillRect(7, -70, 26, 70);
      ctx.fillStyle = '#20283a';
      ctx.fillRect(19.6, -70, 0.8, 70);
      glow(ctx, NEON.cyan, 10);
      ctx.strokeStyle = NEON.cyan;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(5, -76, 30, 76);
      // Floor display.
      ctx.fillStyle = '#05080e';
      ctx.fillRect(12, -90, 16, 10);
      glow(ctx, NEON.amber, 8);
      ctx.fillStyle = NEON.amber;
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('▲▼', 20, -82.5);
      ctx.restore();
      // Call button on the side.
      ctx.save();
      glow(ctx, NEON.green, 8);
      ctx.fillStyle = NEON.green;
      ctx.beginPath();
      ctx.arc(38, -40, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    register(scene, 'iwall_lift', cv, ox, oy, WALL_H);
  }

  // Office carpet.
  {
    const { cv, ctx } = makeCanvas(TILE_W + 2, TILE_H + 2);
    const cx = HALF_W + 1, cy = HALF_H + 1;
    poly(ctx, [[cx, cy - HALF_H], [cx + HALF_W, cy], [cx, cy + HALF_H], [cx - HALF_W, cy]], '#1b2133', 'rgba(150,190,255,0.12)', 0, 1);
    ctx.fillStyle = 'rgba(150,190,255,0.08)';
    for (let k = -3; k <= 3; k++) {
      const a = lerp([cx - HALF_W, cy], [cx, cy - HALF_H], (k + 3.5) / 7);
      const b = lerp([cx, cy + HALF_H], [cx + HALF_W, cy], (k + 3.5) / 7);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(150,190,255,0.07)';
      ctx.stroke();
    }
    register(scene, 'floor_office', cv, cx, cy);
  }

  // Cracked piece of the west Bin wall: hides the secret cave.
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { B, R } = drawBox(ctx, ox, oy, 1, 1, WALL_H, ROCK);
    ctx.save();
    glow(ctx, NEON.green, 10);
    ctx.strokeStyle = 'rgba(125,255,107,0.8)';
    ctx.lineWidth = 1.6;
    const a = lerp(B, R, 0.5);
    ctx.beginPath();
    ctx.moveTo(a[0] - 4, a[1] - 4);
    ctx.lineTo(a[0] + 4, a[1] - 30);
    ctx.lineTo(a[0] - 6, a[1] - 52);
    ctx.lineTo(a[0] + 5, a[1] - 78);
    ctx.lineTo(a[0] - 2, a[1] - 100);
    ctx.moveTo(a[0] - 6, a[1] - 52);
    ctx.lineTo(a[0] - 16, a[1] - 60);
    ctx.moveTo(a[0] + 4, a[1] - 30);
    ctx.lineTo(a[0] + 15, a[1] - 34);
    ctx.stroke();
    ctx.restore();
    register(scene, 'wall_crack', cv, ox, oy, WALL_H);
  }

  // Old chest with a keypad (faces +i).
  for (const open of [false, true]) {
    const w = 0.62, d = 0.8, h = 34;
    const { cv, ctx, ox, oy } = boxCanvas(w, d, h + 40, 16);
    const base = oy;
    const { B, L } = drawBox(ctx, ox, base, w, d, h, { top: '#3a2a12', left: '#2a1d0c', right: '#20160a', edge: open ? NEON.green : NEON.amber });
    void L;
    onRightFace(ctx, B, d, () => {
      ctx.save();
      ctx.fillStyle = '#0a0d0a';
      ctx.fillRect(14, -28, 12, 18);
      glow(ctx, open ? NEON.green : NEON.amber, 6);
      ctx.fillStyle = open ? NEON.green : NEON.amber;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) ctx.fillRect(15.5 + c * 3.5, -25 + r * 4.5, 2, 2);
      ctx.restore();
    });
    if (open) {
      // Lid tipped back and a glow from inside.
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const top = [ox + ((w - d) * HALF_W) / 2, base + ((w + d) * HALF_H) / 2 - h] as P;
      const g = ctx.createRadialGradient(top[0], top[1], 2, top[0], top[1], 40);
      g.addColorStop(0, 'rgba(125,255,107,0.6)');
      g.addColorStop(1, 'rgba(125,255,107,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.restore();
      poly(ctx, [[ox, base - h], [ox - d * HALF_W, base - h + d * HALF_H], [ox - d * HALF_W, base - h + d * HALF_H - 26], [ox, base - h - 26]], '#3a2a12', NEON.green, 8, 1.5);
    }
    register(scene, open ? 'chest_open' : 'chest', cv, ox, base, h);
  }

  // Stairs up: a small flight of steps with a glowing arrow.
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, 120, 16);
    for (let k = 0; k < 4; k++) {
      const s = 1 - k * 0.22;
      drawBox(ctx, ox + (1 - s) * HALF_W * 0.5 * 0, oy + (1 - s) * HALF_H * 0, s, 1, 18 + k * 18, { top: '#2f3a55', left: '#222b42', right: '#1a2135', edge: 'rgba(0,240,255,0.55)' });
    }
    ctx.save();
    glow(ctx, NEON.cyan, 10);
    ctx.fillStyle = NEON.cyan;
    ctx.beginPath();
    ctx.moveTo(ox, oy - 118);
    ctx.lineTo(ox + 10, oy - 104);
    ctx.lineTo(ox + 4, oy - 104);
    ctx.lineTo(ox + 4, oy - 92);
    ctx.lineTo(ox - 4, oy - 92);
    ctx.lineTo(ox - 4, oy - 104);
    ctx.lineTo(ox - 10, oy - 104);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    register(scene, 'stairs_up', cv, ox, oy, 72);
  }
  // Stairs down: a dark opening in the floor.
  {
    const { cv, ctx } = makeCanvas(TILE_W + 20, TILE_H + 70);
    const cx = HALF_W + 10, cy = HALF_H + 60;
    poly(ctx, [[cx, cy - HALF_H + 4], [cx + HALF_W - 8, cy], [cx, cy + HALF_H - 4], [cx - HALF_W + 8, cy]], '#03040a', 'rgba(0,240,255,0.6)', 8, 1.5);
    ctx.strokeStyle = 'rgba(150,190,255,0.25)';
    ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(cx - HALF_W + 8 + k * 9, cy + k * 2);
      ctx.lineTo(cx + k * 9 - 6, cy + HALF_H - 4 - k * 2.5);
      ctx.stroke();
    }
    ctx.save();
    glow(ctx, NEON.cyan, 10);
    ctx.fillStyle = NEON.cyan;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 20);
    ctx.lineTo(cx + 10, cy - 34);
    ctx.lineTo(cx + 4, cy - 34);
    ctx.lineTo(cx + 4, cy - 46);
    ctx.lineTo(cx - 4, cy - 46);
    ctx.lineTo(cx - 4, cy - 34);
    ctx.lineTo(cx - 10, cy - 34);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    register(scene, 'stairs_down', cv, cx, cy);
  }

  // Rain.
  {
    const { cv, ctx } = makeCanvas(6, 26);
    const g = ctx.createLinearGradient(0, 0, 0, 26);
    g.addColorStop(0, 'rgba(160,220,255,0)');
    g.addColorStop(1, 'rgba(160,220,255,0.75)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(4.5, 0);
    ctx.lineTo(1.5, 26);
    ctx.stroke();
    register(scene, 'raindrop', cv, 3, 13);
  }
  {
    const { cv, ctx } = makeCanvas(36, 16);
    ctx.strokeStyle = 'rgba(170,230,255,0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(18, 8, 16, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
    register(scene, 'ripple', cv, 18, 8);
  }

  // Souvenirs: the Hello World mug and a bent mouse cursor.
  {
    const { cv, ctx } = makeCanvas(50, 56);
    shadow(ctx, 24, 48, 13);
    ctx.save();
    glow(ctx, NEON.cyan, 8);
    ctx.strokeStyle = NEON.cyan;
    ctx.lineWidth = 2;
    ctx.fillStyle = '#e9f2ff';
    ctx.beginPath();
    ctx.roundRect(11, 18, 24, 28, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(37, 31, 6, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1a2a6a';
    ctx.font = 'bold 6px monospace';
    ctx.fillText('Hello', 13, 30);
    ctx.fillText('World', 13, 38);
    ctx.restore();
    register(scene, 'mug', cv, 24, 48);
  }
  {
    const { cv, ctx } = makeCanvas(50, 60);
    shadow(ctx, 25, 52, 13);
    ctx.save();
    glow(ctx, NEON.pink, 10);
    ctx.strokeStyle = NEON.pink;
    ctx.fillStyle = '#f4f0ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    // Classic arrow pointer, bent in the middle.
    ctx.moveTo(16, 8);
    ctx.lineTo(16, 34);
    ctx.lineTo(22, 29);
    ctx.lineTo(30, 44);
    ctx.lineTo(36, 41);
    ctx.lineTo(30, 30);
    ctx.lineTo(37, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    register(scene, 'cursor', cv, 25, 52);
  }
}
