import Phaser from 'phaser';
import { NEON } from '../config';
import { makeCanvas, register, type Ctx } from './canvas';

/** Pix: a small robot with a screen for a head and a cable tail ending in a plug. */
function drawPix(ctx: Ctx, cx: number, by: number, frame: number, outline: boolean, face: 'normal' | 'blink' | 'happy'): void {
  const s = 1.45;
  ctx.save();
  ctx.translate(cx, by);
  ctx.scale(s, s);
  const line = outline ? '#d8ffff' : NEON.cyan;
  const fillBody = outline ? 'rgba(0,0,0,0)' : '#10202b';
  const fillHead = outline ? 'rgba(0,0,0,0)' : '#061318';
  const bob = frame === 1 ? -1.5 : 0;
  if (!outline) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowColor = NEON.cyan;
  ctx.shadowBlur = outline ? 6 : 8;
  // Cable tail with plug.
  ctx.strokeStyle = outline ? line : '#00c8d8';
  ctx.lineWidth = outline ? 1.5 : 3;
  ctx.beginPath();
  ctx.moveTo(8, -14 + bob);
  ctx.bezierCurveTo(26, -10, 30, 2, 18, 6);
  ctx.stroke();
  if (!outline) {
    ctx.fillStyle = '#e8ffff';
    ctx.fillRect(12, 3, 8, 6);
    ctx.fillRect(13, 9, 2, 4);
    ctx.fillRect(17, 9, 2, 4);
  }
  // Legs.
  ctx.lineWidth = outline ? 1.5 : 2;
  const lA = frame === 1 ? -2 : 0, lB = frame === 1 ? 0 : -2;
  if (outline) {
    ctx.strokeStyle = line;
    ctx.strokeRect(-8, -8 + lA, 5, 8);
    ctx.strokeRect(3, -8 + lB, 5, 8);
  } else {
    ctx.fillStyle = '#0b2a33';
    ctx.fillRect(-8, -8 + lA, 5, 8 - lA);
    ctx.fillRect(3, -8 + lB, 5, 8 - lB);
  }
  // Body.
  ctx.fillStyle = fillBody;
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.roundRect(-11, -28 + bob, 22, 21, 6);
  ctx.fill();
  ctx.stroke();
  if (!outline) {
    ctx.fillStyle = NEON.cyan;
    ctx.fillRect(-4, -21 + bob, 8, 3);
    ctx.fillRect(-2, -33 + bob, 4, 5);
  }
  // Arms: one line each, with three short finger lines at the end.
  ctx.strokeStyle = line;
  ctx.lineWidth = outline ? 1.5 : 2.2;
  ctx.lineCap = 'round';
  const swing = frame === 1 ? 3 : -1;
  for (const side of [-1, 1]) {
    const sx = side * 11, sy = -24 + bob;
    const hx = side * 17 + (side < 0 ? swing : -swing) * 0.6, hy = -12 + bob + (side < 0 ? -swing : swing) * 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    // Fingers fan out from the hand.
    const a = Math.atan2(hy - sy, hx - sx);
    ctx.beginPath();
    for (const f of [-0.6, 0, 0.6]) {
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + Math.cos(a + f) * 4, hy + Math.sin(a + f) * 4);
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.lineWidth = outline ? 1.5 : 2;
  // Screen head.
  ctx.fillStyle = fillHead;
  ctx.beginPath();
  ctx.roundRect(-17, -58 + bob, 34, 25, 5);
  ctx.fill();
  ctx.stroke();
  if (!outline) {
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#7ffcff';
    if (face === 'blink') {
      ctx.fillRect(-10, -46 + bob, 6, 2);
      ctx.fillRect(4, -46 + bob, 6, 2);
    } else if (face === 'happy') {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#7ffcff';
      ctx.beginPath();
      ctx.arc(-7, -43 + bob, 3.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.moveTo(10.5, -43 + bob);
      ctx.arc(7, -43 + bob, 3.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.roundRect(-10, -50 + bob, 6, 10, 3);
      ctx.roundRect(4, -50 + bob, 6, 10, 3);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Mól: an old moth-like program with punch-card wings. */
function drawMol(ctx: Ctx, cx: number, by: number, frame: number): void {
  const s = 1.4;
  ctx.save();
  ctx.translate(cx, by);
  ctx.scale(s, s);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 15, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  const cy = -34;
  const spread = frame === 1 ? 0.62 : 0.5;
  ctx.shadowColor = NEON.amber;
  ctx.shadowBlur = 16;
  for (const sd of [-1, 1]) {
    ctx.fillStyle = 'rgba(255,170,60,0.45)';
    ctx.strokeStyle = NEON.amber;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(sd * 17, cy - 4, 16, 22, sd * spread, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe2b8';
    for (let r = 0; r < 3; r++) for (let q = 0; q < 2; q++) ctx.fillRect(sd * (10 + q * 8) - 2, cy - 16 + r * 9, 3, 3);
  }
  ctx.fillStyle = '#3a2410';
  ctx.strokeStyle = '#ffcf80';
  ctx.beginPath();
  ctx.ellipse(0, cy, 8, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff1c9';
  ctx.beginPath();
  ctx.arc(-3, cy - 10, 2, 0, Math.PI * 2);
  ctx.arc(3, cy - 10, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffcf80';
  ctx.beginPath();
  ctx.moveTo(-2, cy - 16);
  ctx.quadraticCurveTo(-10, cy - 30, -14, cy - 26);
  ctx.moveTo(2, cy - 16);
  ctx.quadraticCurveTo(10, cy - 30, 14, cy - 26);
  ctx.stroke();
  ctx.restore();
}

/** Scanner drone (hovering, shadow is a separate texture). */
function drawScanner(ctx: Ctx, cx: number, cy: number, alert: boolean): void {
  const col = alert ? '#ff5470' : NEON.red;
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#2a0a12';
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 24, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy - 7, 12, 9, 0, Math.PI, 0);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = alert ? '#ffffff' : '#ff6b80';
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 4.5, 0, Math.PI * 2);
  ctx.fill();
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sd * 22, cy);
    ctx.lineTo(cx + sd * 32, cy - 7);
    ctx.stroke();
  }
  ctx.restore();
}

/** The old Warden robot, sitting slumped in the Forgotten Corner. */
function drawWarden(ctx: Ctx, cx: number, by: number, on: boolean): void {
  const line = on ? NEON.amber : '#7a6a7a';
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, by, 30, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = line;
  ctx.shadowBlur = on ? 14 : 4;
  ctx.strokeStyle = line;
  ctx.lineWidth = 2.5;
  ctx.fillStyle = '#231a24';
  // Legs (sitting).
  ctx.beginPath();
  ctx.roundRect(cx - 26, by - 16, 20, 12, 4);
  ctx.roundRect(cx + 6, by - 16, 20, 12, 4);
  ctx.fill();
  ctx.stroke();
  // Torso.
  ctx.beginPath();
  ctx.roundRect(cx - 20, by - 58, 40, 42, 6);
  ctx.fill();
  ctx.stroke();
  // Chest lights.
  for (let k = 0; k < 3; k++) {
    ctx.fillStyle = on ? (k === 1 ? NEON.green : NEON.amber) : '#3a3038';
    ctx.fillRect(cx - 11 + k * 8, by - 44, 5, 5);
  }
  // Head tilted.
  ctx.save();
  ctx.translate(cx + 2, by - 66);
  ctx.rotate(on ? 0 : 0.35);
  ctx.fillStyle = '#231a24';
  ctx.beginPath();
  ctx.roundRect(-16, -22, 32, 22, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = on ? '#ffe9a8' : '#4a3c48';
  ctx.fillRect(-10, -14, 7, 4);
  ctx.fillRect(3, -14, 7, 4);
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(0, -32);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -34, 3, 0, Math.PI * 2);
  ctx.fillStyle = on ? NEON.red : '#4a3c48';
  ctx.fill();
  ctx.restore();
  // Socket on the side.
  ctx.fillStyle = on ? NEON.cyan : '#2c4a55';
  ctx.fillRect(cx + 21, by - 40, 5, 8);
  ctx.restore();
}

/** Broken robot lying at the Edge, its screen shows a faded picture. */
function drawBrokenBot(ctx: Ctx, cx: number, by: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, by, 28, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = NEON.violet;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = NEON.violet;
  ctx.lineWidth = 2;
  ctx.fillStyle = '#1d1630';
  ctx.beginPath();
  ctx.roundRect(cx - 26, by - 18, 34, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx + 6, by - 28, 26, 22, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,180,90,0.5)';
  ctx.fillRect(cx + 10, by - 24, 18, 14);
  ctx.fillStyle = 'rgba(255,61,242,0.6)';
  ctx.fillRect(cx + 13, by - 16, 4, 4);
  ctx.fillRect(cx + 19, by - 19, 5, 7);
  ctx.restore();
}

export function makeCharacters(scene: Phaser.Scene): void {
  const faces: ['normal' | 'blink' | 'happy', string][] = [['normal', ''], ['blink', '_blink'], ['happy', '_happy']];
  for (const [face, suffix] of faces) {
    for (const frame of [0, 1]) {
      const { cv, ctx } = makeCanvas(90, 110);
      drawPix(ctx, 40, 96, frame, false, face);
      register(scene, `pix_${frame}${suffix}`, cv, 40, 96);
    }
  }
  {
    const { cv, ctx } = makeCanvas(90, 110);
    drawPix(ctx, 40, 96, 0, true, 'normal');
    register(scene, 'pix_outline', cv, 40, 96);
  }
  for (const frame of [0, 1]) {
    const { cv, ctx } = makeCanvas(110, 110);
    drawMol(ctx, 55, 96, frame);
    register(scene, `mol_${frame}`, cv, 55, 96);
  }
  for (const alert of [false, true]) {
    const { cv, ctx } = makeCanvas(90, 50);
    drawScanner(ctx, 45, 28, alert);
    register(scene, alert ? 'scanner_alert' : 'scanner', cv, 45, 28);
  }
  for (const on of [false, true]) {
    const { cv, ctx } = makeCanvas(100, 130);
    drawWarden(ctx, 50, 112, on);
    register(scene, on ? 'warden_on' : 'warden', cv, 50, 112);
  }
  {
    const { cv, ctx } = makeCanvas(90, 50);
    drawBrokenBot(ctx, 45, 40);
    register(scene, 'brokenbot', cv, 45, 40);
  }
}
