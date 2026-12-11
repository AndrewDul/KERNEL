import Phaser from 'phaser';
import { NEON } from '../config';
import { makeCanvas, register, type Ctx } from './canvas';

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
