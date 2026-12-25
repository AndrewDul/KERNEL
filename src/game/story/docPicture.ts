import { t, type TextKey } from '../../i18n/index.js';
import { RECIPES } from '../items/recipes.js';
import type { DocId } from './arc.js';

/** Rozmiar arkusza w jednostkach rysunku. Ten sam ma kartka w drukarce i powiększenie w dzienniku. */
export const SHEET = { width: 512, height: 676 } as const;

const PAPER = '#ead7b3';
const INK = '#3a284a';
const RED = '#c42f1b';

type Point = readonly [x: number, y: number];
type Paint = CanvasRenderingContext2D;

/** Jak daleko doszedł wydruk: gotowy, przerwany w połowie albo jeszcze pusty. */
export type DocStage = 'done' | 'half' | 'blank';

/**
 * Rysuje wydruk w prostokącie SHEET od punktu (0, 0). Przerwany arkusz ma u dołu coraz bledsze i
 * poszarpane linie, więc widać, w którym miejscu skończył się tusz.
 */
export function drawDoc(paint: Paint, doc: DocId, stage: DocStage = 'done'): void {
  const { width, height } = SHEET;
  paint.save();
  paint.beginPath();
  paint.rect(0, 0, width, height);
  paint.clip();
  paint.fillStyle = PAPER;
  paint.fillRect(0, 0, width, height);
  drawEdges(paint);
  if (stage !== 'blank') {
    paint.lineJoin = 'round';
    paint.lineCap = 'round';
    PICTURES[doc](paint);
    if (stage === 'half') {
      fade(paint);
    }
  }
  paint.restore();
}

/** Dziurki prowadnicy i perforacja po obu stronach papieru do drukarki. */
function drawEdges(paint: Paint): void {
  const { width, height } = SHEET;
  paint.strokeStyle = 'rgb(140 110 80 / 45%)';
  paint.lineWidth = 1.2;
  paint.setLineDash([5, 5]);
  for (const x of [32, width - 32]) {
    line(paint, [[x, 0], [x, height]]);
  }
  paint.setLineDash([]);
  paint.fillStyle = '#4a3a42';
  for (let y = 22; y < height; y += 40) {
    for (const x of [16, width - 16]) {
      paint.beginPath();
      paint.arc(x, y, 7, 0, 2 * Math.PI);
      paint.fill();
    }
  }
}

/** Papier wraca na wierzch pasami coraz grubszymi ku dołowi, tak jak przy wysychającej głowicy. */
function fade(paint: Paint): void {
  const { width, height } = SHEET;
  paint.fillStyle = PAPER;
  for (let y = 250; y < height; y += 6) {
    const lost = Math.min(1, (y - 250) / 150);
    paint.globalAlpha = Math.min(1, 0.25 + lost);
    paint.fillRect(40, y, width - 80, 1.5 + 4.6 * lost);
  }
  paint.globalAlpha = 1;
  paint.fillRect(40, 392, width - 80, height - 392);
}

function line(paint: Paint, points: readonly Point[], isClosed = false): void {
  paint.beginPath();
  for (const [index, [x, y]] of points.entries()) {
    if (index === 0) {
      paint.moveTo(x, y);
    } else {
      paint.lineTo(x, y);
    }
  }
  if (isClosed) {
    paint.closePath();
  }
  paint.stroke();
}

const PICTURES: Readonly<Record<DocId, (paint: Paint) => void>> = {
  mountainMap: drawMountains,
  empPlan: (paint) => {
    drawPlan(paint, 'inv.empPlan', drawEmitter, 'emp');
  },
  focusPlan: (paint) => {
    drawPlan(paint, 'inv.focusPlan', drawCap, 'focus');
  },
};

/** Bez słów: grzbiet, dwa szczyty, zakole strumienia, samotne drzewo, kamienny krąg i krzyżyk. */
function drawMountains(paint: Paint): void {
  paint.strokeStyle = INK;
  paint.lineWidth = 4;
  line(paint, [[52, 330], [104, 262], [132, 284], [196, 150], [226, 196], [248, 180], [292, 250], [322, 226], [382, 96], [420, 178], [440, 168], [466, 236]]);
  paint.lineWidth = 2;
  // Cienie na zboczach i niższy grzbiet w głębi.
  for (const [x, y, size] of [[196, 150, 1], [382, 96, 1.25]] as const) {
    for (let i = 0; i < 6; i++) {
      const top = y + 14 + i * 13 * size;
      line(paint, [[x + 6 + i * 3, top], [x + 14 + i * 9 * size, top + 26 * size]]);
    }
    line(paint, [[x - 16 * size, y + 34 * size], [x - 4, y + 24 * size], [x + 5, y + 38 * size], [x + 16 * size, y + 26 * size]]);
  }
  line(paint, [[48, 250], [86, 214], [118, 236], [158, 196]]);
  line(paint, [[424, 150], [446, 128], [468, 150]]);
  // Las u stóp grzbietu.
  for (const [x, y] of [[74, 380], [98, 396], [122, 378], [58, 412], [86, 426], [116, 418], [146, 402]] as const) {
    line(paint, [[x, y - 24], [x - 11, y], [x + 11, y]], true);
    line(paint, [[x, y], [x, y + 7]]);
  }
  // Strumień z zakolem i mostek.
  paint.lineWidth = 3;
  for (const shift of [0, 12]) {
    paint.beginPath();
    paint.moveTo(300 + shift, 262);
    paint.bezierCurveTo(262 + shift, 330, 372 + shift, 352, 330 + shift, 420);
    paint.bezierCurveTo(286 + shift, 486, 196 + shift, 452, 178 + shift, 540);
    paint.bezierCurveTo(172 + shift, 584, 200 + shift, 604, 192 + shift, 640);
    paint.stroke();
  }
  paint.lineWidth = 2;
  line(paint, [[196, 470], [240, 500]]);
  line(paint, [[206, 460], [250, 490]]);
  // Samotne drzewo.
  line(paint, [[96, 548], [96, 508]]);
  paint.beginPath();
  paint.arc(96, 490, 24, 0, 2 * Math.PI);
  paint.stroke();
  // Kamienny krąg na przełęczy.
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * 2 * Math.PI;
    paint.beginPath();
    paint.ellipse(388 + 34 * Math.cos(angle), 462 + 18 * Math.sin(angle), 7, 10, 0, 0, 2 * Math.PI);
    paint.stroke();
  }
  // Ścieżka z kropek prowadzi pod wyższy szczyt.
  paint.fillStyle = INK;
  for (const [x, y] of [[130, 610], [146, 580], [150, 548], [232, 520], [268, 510], [304, 498], [340, 482], [402, 432], [418, 404], [424, 374], [420, 344], [410, 316]] as const) {
    paint.beginPath();
    paint.arc(x, y, 3.6, 0, 2 * Math.PI);
    paint.fill();
  }
  // Wejście jaskini i krzyżyk.
  paint.lineWidth = 3;
  paint.beginPath();
  paint.arc(398, 282, 17, Math.PI, 2 * Math.PI);
  paint.stroke();
  paint.strokeStyle = RED;
  paint.lineWidth = 8;
  line(paint, [[380, 252], [416, 292]]);
  line(paint, [[416, 252], [380, 292]]);
  // Róża wiatrów bez liter.
  paint.strokeStyle = INK;
  paint.lineWidth = 2;
  line(paint, [[440, 560], [448, 596], [440, 632], [432, 596]], true);
  line(paint, [[408, 596], [472, 596]]);
  line(paint, [[440, 560], [440, 542]]);
}

/** Miejsca numerów na rysunku w kolejności składników z przepisu. */
type Marks = readonly (readonly [part: Point, label: Point])[];

function drawPlan(paint: Paint, title: TextKey, draw: (paint: Paint) => Marks, recipe: 'emp' | 'focus'): void {
  const { width } = SHEET;
  paint.fillStyle = INK;
  paint.strokeStyle = INK;
  paint.textBaseline = 'middle';
  paint.textAlign = 'center';
  fit(paint, t(title), width - 120, 27, 700);
  paint.fillText(t(title), width / 2, 42);
  paint.lineWidth = 3;
  line(paint, [[60, 66], [width - 60, 66]]);
  const marks = draw(paint);
  for (const [index, [part, label]] of marks.entries()) {
    paint.lineWidth = 1.6;
    line(paint, [label, part]);
    paint.fillStyle = PAPER;
    paint.beginPath();
    paint.arc(label[0], label[1], 14, 0, 2 * Math.PI);
    paint.fill();
    paint.lineWidth = 2.4;
    paint.stroke();
    paint.fillStyle = INK;
    paint.font = font(18, 700);
    paint.fillText(String(index + 1), label[0], label[1] + 1);
  }
  const { needs, base } = RECIPES[recipe];
  const rows = [
    ...needs.map(({ any: [first = 'cables'], n }) => `${String(n)} × ${t(`item.${first}`)}`),
    ...(base === undefined ? [] : [`+ ${t(`item.${base}`)}`]),
  ];
  paint.textAlign = 'left';
  paint.lineWidth = 3;
  line(paint, [[60, 412], [width - 60, 412]]);
  const step = Math.min(36, 236 / rows.length);
  for (const [index, text] of rows.entries()) {
    const y = 436 + index * step;
    const isPart = index < needs.length;
    paint.font = font(18, 700);
    paint.fillText(isPart ? `${String(index + 1)}.` : '', 62, y);
    fit(paint, text, width - 156, 20, 600);
    paint.fillText(text, 92, y);
  }
}

const font = (size: number, weight: number): string => `${String(weight)} ${String(size)}px Consolas, "Courier New", monospace`;

/** Zmniejsza pismo, dopóki wiersz nie zmieści się na papierze. */
function fit(paint: Paint, text: string, width: number, size: number, weight: number): void {
  for (let now = size; now > 10; now--) {
    paint.font = font(now, weight);
    if (paint.measureText(text).width <= width) {
      return;
    }
  }
}

/** Walec widziany z boku pod lekkim kątem: dwie elipsy i boki. */
function drum(paint: Paint, x: number, y: number, length: number, radius: number): void {
  const flat = radius * 0.34;
  paint.beginPath();
  paint.ellipse(x + length, y, flat, radius, 0, 0, 2 * Math.PI);
  paint.stroke();
  paint.beginPath();
  paint.ellipse(x, y, flat, radius, 0, Math.PI / 2, (3 * Math.PI) / 2);
  paint.stroke();
  line(paint, [[x, y - radius], [x + length, y - radius]]);
  line(paint, [[x, y + radius], [x + length, y + radius]]);
}

/** Rozłożony EMP: wszystkie części na wspólnej osi, w kolejności montażu. */
function drawEmitter(paint: Paint): Marks {
  const y = 232;
  paint.lineWidth = 1.4;
  paint.setLineDash([10, 5, 2, 5]);
  line(paint, [[48, y], [466, y]]);
  paint.setLineDash([]);
  paint.lineWidth = 2.6;
  // Rdzeń: szeroka stopa, trzpień i soczewka.
  drum(paint, 74, y, 30, 58);
  drum(paint, 112, y, 52, 30);
  paint.beginPath();
  paint.ellipse(174, y, 10, 34, 0, 0, 2 * Math.PI);
  paint.stroke();
  // Dwa zwoje stabilizatora.
  for (const x of [212, 236]) {
    paint.beginPath();
    paint.ellipse(x, y, 20, 60, 0, 0, 2 * Math.PI);
    paint.stroke();
    paint.beginPath();
    paint.ellipse(x, y, 13, 42, 0, 0, 2 * Math.PI);
    paint.stroke();
  }
  // Moduł energetyczny i kontroler po obu stronach osi.
  paint.strokeRect(282, y - 92, 56, 42);
  paint.strokeRect(290, y - 84, 16, 20);
  paint.beginPath();
  paint.arc(322, y - 72, 9, 0, 2 * Math.PI);
  paint.stroke();
  paint.strokeRect(282, y + 50, 56, 42);
  paint.strokeRect(298, y + 60, 24, 20);
  for (let i = 0; i < 4; i++) {
    line(paint, [[302 + i * 5.5, y + 80], [302 + i * 5.5, y + 86]]);
  }
  // Ogniwo na osi i dwie wiązki.
  paint.strokeRect(286, y - 14, 44, 28);
  paint.strokeRect(330, y - 6, 6, 12);
  for (const side of [-1, 1]) {
    for (const shift of [0, 6]) {
      paint.beginPath();
      paint.moveTo(268, y + side * (26 + shift));
      paint.bezierCurveTo(284, y + side * (46 + shift), 322, y + side * (12 + shift), 350, y + side * (32 + shift));
      paint.stroke();
    }
  }
  // Obudowa z płytami i uchwytem.
  drum(paint, 388, y, 44, 66);
  paint.beginPath();
  paint.ellipse(432, y, 15, 46, 0, 0, 2 * Math.PI);
  paint.stroke();
  for (const shift of [-44, -14, 16]) {
    paint.strokeRect(384, y + shift, 26, 22);
  }
  line(paint, [[392, y - 66], [392, y - 96], [404, y - 106], [424, y - 106], [434, y - 96], [434, y - 66]]);
  return [
    [[92, y + 48], [92, 360]],
    [[300, y - 88], [262, 104]],
    [[224, y + 54], [200, 360]],
    [[310, y + 86], [310, 372]],
    [[344, y + 30], [368, 340]],
    [[414, y + 60], [432, 360]],
    [[326, y - 10], [358, 124]],
  ];
}

/** Rozłożona nasadka nad głowicą EMP: pierścień, matryca z trzema listkami, układ i uchwyt. */
function drawCap(paint: Paint): Marks {
  const y = 236;
  paint.lineWidth = 1.4;
  paint.setLineDash([10, 5, 2, 5]);
  line(paint, [[48, y], [470, y]]);
  paint.setLineDash([]);
  paint.lineWidth = 2.6;
  // Głowica istniejącego EMP, narysowana cieniej, bo to tylko baza.
  paint.globalAlpha = 0.6;
  drum(paint, 58, y, 46, 64);
  line(paint, [[64, y - 64], [64, y - 92], [98, y - 92], [98, y - 64]]);
  paint.globalAlpha = 1;
  // Pierścień z nacięciami.
  drum(paint, 156, y, 24, 72);
  paint.beginPath();
  paint.ellipse(180, y, 17, 54, 0, 0, 2 * Math.PI);
  paint.stroke();
  for (let i = -3; i <= 3; i++) {
    line(paint, [[144, y + i * 17], [154, y + i * 17]]);
  }
  // Matryca: trzy listki wokół świecącego środka.
  const center: Point = [274, y];
  paint.beginPath();
  paint.ellipse(center[0], center[1], 50, 64, 0, 0, 2 * Math.PI);
  paint.stroke();
  for (let i = 0; i < 3; i++) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
    paint.save();
    paint.translate(center[0] + 26 * Math.cos(angle), center[1] + 34 * Math.sin(angle));
    paint.rotate(angle + 0.5);
    paint.beginPath();
    paint.ellipse(0, 0, 12, 28, 0, 0, 2 * Math.PI);
    paint.stroke();
    paint.restore();
  }
  paint.beginPath();
  paint.arc(center[0], center[1], 9, 0, 2 * Math.PI);
  paint.fill();
  // Mikrokontroler.
  paint.strokeRect(344, y - 22, 34, 44);
  paint.strokeRect(353, y - 11, 16, 22);
  for (let i = 0; i < 4; i++) {
    line(paint, [[338, y - 16 + i * 11], [344, y - 16 + i * 11]]);
    line(paint, [[378, y - 16 + i * 11], [384, y - 16 + i * 11]]);
  }
  // Uchwyt z trzema uszami.
  paint.beginPath();
  paint.ellipse(430, y, 22, 60, 0, 0, 2 * Math.PI);
  paint.stroke();
  paint.beginPath();
  paint.ellipse(430, y, 15, 48, 0, 0, 2 * Math.PI);
  paint.stroke();
  for (const [dx, dy] of [[0, -68], [-22, 34], [22, 34]] as const) {
    paint.strokeRect(430 + dx - 10, y + dy - 9, 20, 18);
    paint.beginPath();
    paint.arc(430 + dx, y + dy, 4, 0, 2 * Math.PI);
    paint.stroke();
  }
  return [
    [[274, y + 58], [262, 366]],
    [[168, y - 70], [168, 112]],
    [[361, y - 20], [350, 124]],
    [[430, y + 58], [426, 366]],
  ];
}
