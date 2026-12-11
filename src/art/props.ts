import Phaser from 'phaser';
import { HALF_H, HALF_W, NEON, TILE_H, TILE_W, WALL_H } from '../config';
import { boxCanvas, drawBox, lerp, makeCanvas, register, type Ctx } from './canvas';

/** Shared look: dark body, glowing neon outline. */
function neon(ctx: Ctx, color: string, blur = 8, width = 2): void {
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.lineWidth = width;
}

function shadow(ctx: Ctx, cx: number, by: number, rx: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, by, rx, rx * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
}

/** Each prop is drawn with its ground point at (cx, by). */
const PROPS: Record<string, { w: number; h: number; draw: (ctx: Ctx, cx: number, by: number) => void }> = {
  printer: {
    w: 100, h: 90,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 34);
      neon(ctx, NEON.violet);
      box(ctx, cx - 32, by - 34, 64, 30, 5, '#191230');
      box(ctx, cx - 26, by - 46, 52, 14, 4, '#140e26');
      ctx.fillStyle = '#efe8ff';
      ctx.shadowBlur = 4;
      ctx.fillRect(cx - 18, by - 62, 36, 18);
      ctx.fillStyle = 'rgba(80,60,140,0.8)';
      for (let k = 0; k < 3; k++) ctx.fillRect(cx - 14, by - 58 + k * 5, 22 - k * 6, 2);
      ctx.fillStyle = NEON.green;
      ctx.fillRect(cx + 20, by - 26, 5, 5);
    },
  },
  paper: {
    w: 50, h: 40,
    draw(ctx, cx, by) {
      ctx.fillStyle = '#efe8ff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 6;
      ctx.fillRect(cx - 14, by - 30, 28, 22);
      ctx.fillStyle = 'rgba(80,60,140,0.9)';
      ctx.shadowBlur = 0;
      ctx.fillRect(cx - 10, by - 25, 20, 2);
      ctx.fillRect(cx - 10, by - 20, 14, 2);
    },
  },
  vending: {
    w: 90, h: 130,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 34);
      neon(ctx, NEON.pink);
      box(ctx, cx - 28, by - 112, 56, 108, 6, '#1d0f24');
      ctx.fillStyle = 'rgba(255,61,242,0.12)';
      ctx.fillRect(cx - 22, by - 104, 34, 64);
      const cols = [NEON.cyan, NEON.green, NEON.amber, NEON.violet];
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = cols[(r + c) % 4];
          ctx.shadowColor = cols[(r + c) % 4];
          ctx.shadowBlur = 6;
          ctx.fillRect(cx - 19 + c * 11, by - 100 + r * 15, 7, 8);
        }
      }
      ctx.shadowBlur = 4;
      ctx.fillStyle = '#0a0610';
      ctx.fillRect(cx - 20, by - 30, 30, 12);
      ctx.fillStyle = NEON.amber;
      ctx.fillRect(cx + 16, by - 98, 6, 4);
      ctx.fillRect(cx + 16, by - 88, 6, 10);
      ctx.strokeRect(cx - 20, by - 30, 30, 12);
    },
  },
  speaker: {
    w: 90, h: 100,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 28);
      neon(ctx, NEON.amber);
      box(ctx, cx - 24, by - 78, 48, 74, 6, '#21140c');
      for (const [y, r] of [[-56, 12], [-24, 15]] as const) {
        ctx.fillStyle = '#100a06';
        ctx.beginPath();
        ctx.arc(cx, by + y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, by + y, r * 0.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Crack.
      ctx.strokeStyle = 'rgba(255,179,71,0.6)';
      ctx.beginPath();
      ctx.moveTo(cx + 18, by - 76);
      ctx.lineTo(cx + 10, by - 66);
      ctx.lineTo(cx + 15, by - 60);
      ctx.stroke();
    },
  },
  hourglass: {
    w: 80, h: 100,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 24);
      ctx.save();
      ctx.translate(cx, by - 38);
      ctx.rotate(0.25);
      neon(ctx, NEON.cyan, 10);
      ctx.fillStyle = '#0b1c24';
      ctx.fillRect(-20, -36, 40, 6);
      ctx.strokeRect(-20, -36, 40, 6);
      ctx.fillRect(-20, 30, 40, 6);
      ctx.strokeRect(-20, 30, 40, 6);
      ctx.beginPath();
      ctx.moveTo(-15, -30);
      ctx.lineTo(15, -30);
      ctx.lineTo(3, 0);
      ctx.lineTo(15, 30);
      ctx.lineTo(-15, 30);
      ctx.lineTo(-3, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,240,255,0.08)';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd27a';
      ctx.shadowColor = '#ffd27a';
      ctx.beginPath();
      ctx.moveTo(-10, -26);
      ctx.lineTo(10, -26);
      ctx.lineTo(0, -6);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-12, 28);
      ctx.lineTo(12, 28);
      ctx.lineTo(0, 16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    },
  },
  recycle: {
    w: 70, h: 70,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 18);
      neon(ctx, NEON.green);
      ctx.fillStyle = '#0f1f12';
      ctx.beginPath();
      ctx.moveTo(cx - 13, by - 36);
      ctx.lineTo(cx + 13, by - 36);
      ctx.lineTo(cx + 10, by - 4);
      ctx.lineTo(cx - 10, by - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(cx - 16, by - 42, 32, 5);
      ctx.beginPath();
      for (const x of [-5, 0, 5]) {
        ctx.moveTo(cx + x, by - 31);
        ctx.lineTo(cx + x * 0.8, by - 9);
      }
      ctx.stroke();
    },
  },
  cat: {
    w: 70, h: 70,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 16);
      neon(ctx, NEON.pink, 10);
      ctx.fillStyle = 'rgba(255,61,242,0.25)';
      // Pixel cat: body, head, ears, tail.
      const px = (x: number, y: number, w: number, h: number): void => {
        ctx.fillRect(cx + x, by + y, w, h);
        ctx.strokeRect(cx + x, by + y, w, h);
      };
      px(-12, -18, 22, 12);
      px(4, -30, 14, 13);
      ctx.beginPath();
      ctx.moveTo(cx + 4, by - 30);
      ctx.lineTo(cx + 6, by - 37);
      ctx.lineTo(cx + 9, by - 30);
      ctx.moveTo(cx + 13, by - 30);
      ctx.lineTo(cx + 16, by - 37);
      ctx.lineTo(cx + 18, by - 30);
      ctx.moveTo(cx - 12, by - 14);
      ctx.lineTo(cx - 20, by - 24);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + 8, by - 26, 2, 3);
      ctx.fillRect(cx + 13, by - 26, 2, 3);
      ctx.fillStyle = 'rgba(255,61,242,0.5)';
      ctx.fillRect(cx - 10, by - 6, 3, 5);
      ctx.fillRect(cx + 4, by - 6, 3, 5);
    },
  },
  calc: {
    w: 80, h: 100,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 22);
      neon(ctx, NEON.green);
      ctx.fillStyle = '#0c1a10';
      ctx.fillRect(cx - 12, by - 8, 4, 8);
      ctx.fillRect(cx + 8, by - 8, 4, 8);
      box(ctx, cx - 20, by - 70, 40, 62, 6, '#12241a');
      ctx.fillStyle = '#b6ff9e';
      ctx.fillRect(cx - 14, by - 64, 28, 13);
      ctx.fillStyle = '#12241a';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'right';
      ctx.shadowBlur = 0;
      ctx.fillText('1001', cx + 12, by - 54);
      ctx.fillStyle = 'rgba(125,255,107,0.7)';
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) ctx.fillRect(cx - 13 + c * 10, by - 45 + r * 10, 6, 6);
    },
  },
  folder: {
    w: 80, h: 60,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 26);
      neon(ctx, NEON.amber);
      ctx.fillStyle = '#2a1d08';
      ctx.beginPath();
      ctx.moveTo(cx - 26, by - 30);
      ctx.lineTo(cx - 10, by - 30);
      ctx.lineTo(cx - 6, by - 26);
      ctx.lineTo(cx + 26, by - 26);
      ctx.lineTo(cx + 26, by - 4);
      ctx.lineTo(cx - 26, by - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,179,71,0.25)';
      ctx.fillRect(cx - 22, by - 20, 44, 12);
    },
  },
  shield: {
    w: 80, h: 90,
    draw(ctx, cx, by) {
      shadow(ctx, cx, by, 22);
      neon(ctx, NEON.cyan, 10);
      ctx.fillStyle = '#0b1c24';
      ctx.beginPath();
      ctx.moveTo(cx, by - 70);
      ctx.lineTo(cx + 22, by - 62);
      ctx.lineTo(cx + 20, by - 30);
      ctx.quadraticCurveTo(cx + 14, by - 14, cx, by - 6);
      ctx.quadraticCurveTo(cx - 14, by - 14, cx - 20, by - 30);
      ctx.lineTo(cx - 22, by - 62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = NEON.red;
      ctx.shadowColor = NEON.red;
      ctx.beginPath();
      ctx.moveTo(cx + 2, by - 68);
      ctx.lineTo(cx - 5, by - 50);
      ctx.lineTo(cx + 4, by - 40);
      ctx.lineTo(cx - 3, by - 22);
      ctx.stroke();
    },
  },
};

/** Extra interactive props scattered over the Bin. */
export function makeExtraProps(scene: Phaser.Scene): void {
  for (const [key, def] of Object.entries(PROPS)) {
    const { cv, ctx } = makeCanvas(def.w, def.h);
    ctx.save();
    def.draw(ctx, def.w / 2, def.h - 12);
    ctx.restore();
    register(scene, key, cv, def.w / 2, def.h - 12);
  }
  // Glitch frame of the pet program: shifted colour copies.
  {
    const def = PROPS.cat;
    const { cv, ctx } = makeCanvas(def.w, def.h);
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.translate(-4, 0);
    def.draw(ctx, def.w / 2, def.h - 12);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6;
    ctx.translate(4, -2);
    def.draw(ctx, def.w / 2, def.h - 12);
    ctx.restore();
    register(scene, 'cat_glitch', cv, def.w / 2, def.h - 12);
  }
  // Laser bolt fired by the Scanners (points to the right; rotated in game).
  {
    const { cv, ctx } = makeCanvas(48, 16);
    ctx.save();
    ctx.shadowColor = NEON.red;
    ctx.shadowBlur = 10;
    ctx.fillStyle = 'rgba(255,40,70,0.9)';
    ctx.beginPath();
    ctx.roundRect(4, 5, 40, 6, 3);
    ctx.fill();
    ctx.fillStyle = '#ffd6dc';
    ctx.beginPath();
    ctx.roundRect(14, 7, 28, 2, 1);
    ctx.fill();
    ctx.restore();
    register(scene, 'laser', cv, 24, 8);
  }
  // Light pillar that marks data blocks lying on the ground.
  {
    const { cv, ctx } = makeCanvas(40, 220);
    const g = ctx.createLinearGradient(0, 220, 0, 0);
    g.addColorStop(0, 'rgba(125,255,107,0.95)');
    g.addColorStop(1, 'rgba(125,255,107,0)');
    ctx.fillStyle = g;
    ctx.fillRect(8, 0, 24, 220);
    ctx.fillStyle = 'rgba(220,255,210,0.85)';
    ctx.fillRect(18, 20, 4, 200);
    register(scene, 'beam', cv, 20, 214);
  }
  // Tap-to-move target marker.
  {
    const { cv, ctx } = makeCanvas(70, 40);
    ctx.save();
    neon(ctx, NEON.cyan, 8, 2.5);
    ctx.beginPath();
    ctx.ellipse(35, 20, 24, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(35, 20, 10, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    register(scene, 'move_marker', cv, 35, 20);
  }
}

type P = [number, number];

/**
 * Draw on the front-left face of an iso box. Inside `fn`, x runs 0..40 along the face
 * (left to right) and y runs upward as negative numbers from the floor (0) to -h.
 */
function onLeftFace(ctx: Ctx, L: P, w: number, fn: () => void): void {
  ctx.save();
  ctx.transform((HALF_W * w) / 40, (HALF_H * w) / 40, 0, 1, L[0], L[1]);
  fn();
  ctx.restore();
}

/** Same for the front-right face (from B to R). */
function onRightFace(ctx: Ctx, B: P, d: number, fn: () => void): void {
  ctx.save();
  ctx.transform((HALF_W * d) / 40, (-HALF_H * d) / 40, 0, 1, B[0], B[1]);
  fn();
  ctx.restore();
}

const STEEL = { top: '#2a3f55', left: '#1a2b3d', right: '#111d2a' };

/** Server cabinet with lights, a screen and two sockets: the panel Pix and Mól plug into. */
function drawCabinet(scene: Phaser.Scene, key: string, on: boolean): void {
  const w = 0.8, d = 0.8, h = 132;
  const { cv, ctx, ox, oy } = boxCanvas(w, d, h, 20);
  const { L, B } = drawBox(ctx, ox, oy, w, d, h, { ...STEEL, edge: on ? NEON.cyan : 'rgba(0,240,255,0.45)' });
  onLeftFace(ctx, L, w, () => {
    // Screen.
    ctx.fillStyle = '#04080c';
    ctx.fillRect(5, -120, 30, 18);
    ctx.shadowColor = on ? NEON.green : NEON.red;
    ctx.shadowBlur = 8;
    ctx.fillStyle = on ? NEON.green : NEON.red;
    ctx.font = 'bold 6px monospace';
    ctx.fillText('RESTORE', 7, -112);
    ctx.fillText(on ? 'ONLINE' : 'OFFLINE', 7, -105);
    // Rows of status lights.
    const cols = [NEON.cyan, NEON.green, NEON.amber, NEON.pink];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 4; c++) {
        const lit = on || (r * 4 + c) % 3 === 0;
        const col = on ? cols[(r + c) % 2] : cols[(r * 3 + c) % 4];
        ctx.shadowColor = col;
        ctx.shadowBlur = lit ? 6 : 0;
        ctx.fillStyle = lit ? col : '#1d2a36';
        ctx.fillRect(6 + c * 5, -94 + r * 6, 3, 2);
      }
    }
    // Vent slots.
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0a121b';
    for (let r = 0; r < 6; r++) ctx.fillRect(28, -94 + r * 6, 8, 2);
    // Two sockets: one for Pix, one for Mól.
    for (const sx of [8, 23]) {
      ctx.fillStyle = '#05090d';
      ctx.strokeStyle = on ? NEON.cyan : 'rgba(0,240,255,0.6)';
      ctx.shadowColor = NEON.cyan;
      ctx.shadowBlur = on ? 10 : 4;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(sx, -44, 10, 12, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = on ? '#e8ffff' : '#2a4a5a';
      ctx.fillRect(sx + 2.5, -40, 1.5, 4);
      ctx.fillRect(sx + 6, -40, 1.5, 4);
    }
    // Brand plate.
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(155,123,255,0.5)';
    ctx.fillRect(10, -20, 20, 3);
  });
  onRightFace(ctx, B, d, () => {
    ctx.fillStyle = '#0a121b';
    for (let r = 0; r < 12; r++) ctx.fillRect(6, -118 + r * 9, 28, 3);
    // Cables running down to the floor.
    ctx.lineWidth = 2;
    for (const [x, col] of [[10, NEON.pink], [18, NEON.cyan], [26, NEON.amber]] as const) {
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = on ? 8 : 3;
      ctx.beginPath();
      ctx.moveTo(x, -20);
      ctx.bezierCurveTo(x, -6, x + 10, 0, x + 22, 6);
      ctx.stroke();
    }
  });
  if (on) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(L[0] + 20, L[1] - 60, 4, L[0] + 20, L[1] - 60, 70);
    g.addColorStop(0, 'rgba(0,240,255,0.25)');
    g.addColorStop(1, 'rgba(0,240,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
  }
  register(scene, key, cv, ox, oy, h);
}

/** Server rack for the Old Server Room. */
function drawRack(scene: Phaser.Scene, key: string, seed: number): void {
  const w = 0.85, d = 0.85, h = 146;
  const { cv, ctx, ox, oy } = boxCanvas(w, d, h, 16);
  const { L, B } = drawBox(ctx, ox, oy, w, d, h, { ...STEEL, edge: 'rgba(0,240,255,0.5)' });
  const cols = [NEON.cyan, NEON.green, NEON.cyan, NEON.amber];
  onLeftFace(ctx, L, w, () => {
    for (let u = 0; u < 9; u++) {
      const y = -136 + u * 14;
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0c1620';
      ctx.fillRect(4, y, 32, 11);
      for (let k = 0; k < 5; k++) {
        const col = cols[(u + k + seed) % 4];
        const lit = (u * 7 + k * 3 + seed) % 4 !== 0;
        ctx.shadowColor = col;
        ctx.shadowBlur = lit ? 5 : 0;
        ctx.fillStyle = lit ? col : '#1d2a36';
        ctx.fillRect(7 + k * 4, y + 4, 2, 2);
      }
      ctx.fillStyle = '#05090d';
      ctx.fillRect(28, y + 2, 6, 7);
    }
  });
  onRightFace(ctx, B, d, () => {
    ctx.fillStyle = '#0a121b';
    for (let r = 0; r < 14; r++) ctx.fillRect(6, -136 + r * 9, 28, 3);
  });
  register(scene, key, cv, ox, oy, h);
}

/** Collectable items and extra decorations (second batch). */
export function makeDetails(scene: Phaser.Scene): void {
  // Doorway in a wall that faces +i (Old Server Room).
  {
    const { cv, ctx, ox, oy } = boxCanvas(1, 1, WALL_H);
    const { B, R } = drawBox(ctx, ox, oy, 1, 1, WALL_H, { top: '#3a2433', left: '#2a1826', right: '#1d101a', edge: 'rgba(255,120,90,0.55)' });
    const a = lerp(B, R, 0.18), b = lerp(B, R, 0.82);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(a[0], a[1] - 62);
    ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 100, b[0], b[1] - 62);
    ctx.lineTo(b[0], b[1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, a[1] - 90, 0, a[1]);
    g.addColorStop(0, '#04080c');
    g.addColorStop(1, '#0d2a33');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = NEON.cyan;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(0,240,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    register(scene, 'wall_door_r', cv, ox, oy, WALL_H);
  }
  // Metal floor of the Old Server Room.
  {
    const { cv, ctx } = makeCanvas(TILE_W + 2, TILE_H + 2);
    const cx = HALF_W + 1, cy = HALF_H + 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - HALF_H);
    ctx.lineTo(cx + HALF_W, cy);
    ctx.lineTo(cx, cy + HALF_H);
    ctx.lineTo(cx - HALF_W, cy);
    ctx.closePath();
    ctx.fillStyle = '#14212c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,240,255,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - HALF_W / 2, cy - HALF_H / 2);
    ctx.lineTo(cx + HALF_W / 2, cy + HALF_H / 2);
    ctx.moveTo(cx + HALF_W / 2, cy - HALF_H / 2);
    ctx.lineTo(cx - HALF_W / 2, cy + HALF_H / 2);
    ctx.stroke();
    register(scene, 'floor_server', cv, cx, cy);
  }
  // Cool light for the server room.
  {
    const sz = 360;
    const { cv, ctx } = makeCanvas(sz, sz / 2);
    const g = ctx.createRadialGradient(sz / 2, sz / 4, 4, sz / 2, sz / 4, sz / 2);
    g.addColorStop(0, 'rgba(0,200,255,0.32)');
    g.addColorStop(1, 'rgba(0,200,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, sz, sz / 2);
    register(scene, 'server_glow', cv, sz / 2, sz / 4);
  }
  drawCabinet(scene, 'panel', false);
  drawCabinet(scene, 'panel_on', true);
  drawRack(scene, 'rack_0', 0);
  drawRack(scene, 'rack_1', 2);

  // Energy drink can.
  {
    const { cv, ctx } = makeCanvas(40, 56);
    shadow(ctx, 20, 48, 11);
    neon(ctx, NEON.green, 10);
    ctx.fillStyle = '#0f2a12';
    ctx.beginPath();
    ctx.roundRect(11, 14, 18, 32, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b6ff9e';
    ctx.fillRect(13, 12, 14, 3);
    ctx.fillStyle = NEON.green;
    ctx.beginPath();
    ctx.moveTo(22, 19);
    ctx.lineTo(15, 31);
    ctx.lineTo(20, 31);
    ctx.lineTo(17, 41);
    ctx.lineTo(25, 27);
    ctx.lineTo(20, 27);
    ctx.closePath();
    ctx.fill();
    register(scene, 'drink', cv, 20, 48);
  }
  // Battery.
  {
    const { cv, ctx } = makeCanvas(56, 48);
    shadow(ctx, 28, 40, 18);
    neon(ctx, NEON.amber, 10);
    ctx.fillStyle = '#2a1b08';
    ctx.beginPath();
    ctx.roundRect(10, 14, 34, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = NEON.amber;
    ctx.fillRect(44, 20, 4, 10);
    for (let k = 0; k < 3; k++) ctx.fillRect(14 + k * 9, 18, 6, 14);
    register(scene, 'battery', cv, 28, 40);
  }
  // Glowing data puddle (flat).
  {
    const { cv, ctx } = makeCanvas(100, 50);
    const g = ctx.createRadialGradient(50, 25, 2, 50, 25, 40);
    g.addColorStop(0, 'rgba(0,240,255,0.55)');
    g.addColorStop(1, 'rgba(0,240,255,0)');
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(50, 50, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(200,255,255,0.6)';
    for (let k = 0; k < 6; k++) ctx.fillRect(30 + k * 7, 22 + (k % 2) * 4, 3, 1);
    register(scene, 'puddle', cv, 50, 25);
  }
  // Broken screen shards (flat).
  {
    const { cv, ctx } = makeCanvas(90, 50);
    const cols = [NEON.pink, NEON.cyan, NEON.violet];
    for (let k = 0; k < 7; k++) {
      const x = 12 + ((k * 37) % 66), y = 12 + ((k * 23) % 26);
      ctx.save();
      neon(ctx, cols[k % 3], 6, 1.2);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 9, y + 2);
      ctx.lineTo(x + 3, y + 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    register(scene, 'shards', cv, 45, 25);
  }
  // Sign post stuck in the sand.
  {
    const { cv, ctx } = makeCanvas(70, 100);
    shadow(ctx, 35, 88, 12);
    ctx.fillStyle = '#3a2a20';
    ctx.fillRect(33, 40, 4, 48);
    neon(ctx, NEON.amber, 8);
    ctx.fillStyle = '#1e140c';
    ctx.save();
    ctx.translate(35, 32);
    ctx.rotate(-0.1);
    ctx.beginPath();
    ctx.roundRect(-26, -16, 52, 26, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = NEON.amber;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('404', 0, 3);
    ctx.restore();
    register(scene, 'sign', cv, 35, 88);
  }
  // A big window icon half-buried in the sand.
  {
    const { cv, ctx } = makeCanvas(80, 80);
    shadow(ctx, 40, 68, 22);
    ctx.save();
    ctx.translate(40, 50);
    ctx.rotate(0.3);
    neon(ctx, NEON.violet, 8);
    ctx.fillStyle = '#151027';
    ctx.fillRect(-22, -30, 44, 34);
    ctx.strokeRect(-22, -30, 44, 34);
    ctx.fillStyle = NEON.violet;
    ctx.fillRect(-22, -30, 44, 7);
    ctx.fillStyle = NEON.red;
    ctx.fillRect(13, -28, 5, 4);
    ctx.restore();
    register(scene, 'winicon', cv, 40, 68);
  }
  // Cables hanging down a wall.
  for (const [k, col] of [[0, NEON.pink], [1, NEON.cyan]] as const) {
    const { cv, ctx } = makeCanvas(60, 150);
    ctx.save();
    ctx.lineWidth = 2;
    for (let n = 0; n < 2; n++) {
      const c = n === 0 ? col : NEON.amber;
      ctx.strokeStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      const x = 16 + n * 22 + k * 4;
      ctx.moveTo(x, 4);
      ctx.bezierCurveTo(x + 10, 50, x - 12, 90, x + 4, 126 - n * 20);
      ctx.stroke();
      ctx.fillStyle = '#e8ffff';
      ctx.fillRect(x + 1, 126 - n * 20, 6, 6);
    }
    ctx.restore();
    register(scene, `wallcable_${k}`, cv, 30, 140);
  }
  // Floating mote for ambient particles.
  {
    const { cv, ctx } = makeCanvas(8, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 2, 4, 4);
    register(scene, 'mote', cv, 4, 4);
  }
  // Selection ring under the selected object.
  {
    const { cv, ctx } = makeCanvas(110, 60);
    ctx.save();
    neon(ctx, NEON.amber, 10, 3);
    ctx.beginPath();
    ctx.ellipse(55, 30, 44, 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    register(scene, 'select_ring', cv, 55, 30);
  }
  // Arrow above the selected object.
  {
    const { cv, ctx } = makeCanvas(40, 40);
    ctx.save();
    neon(ctx, NEON.amber, 10);
    ctx.fillStyle = NEON.amber;
    ctx.beginPath();
    ctx.moveTo(8, 8);
    ctx.lineTo(32, 8);
    ctx.lineTo(20, 30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    register(scene, 'select_arrow', cv, 20, 34);
  }
}
