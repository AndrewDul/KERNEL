/** Obraz automatu: 256 × 192 piksele. Wszystko, co widać na kineskopie, rysuje się tymi funkcjami. */
export const WIDTH = 256;
export const HEIGHT = 192;

/** Płótno 2D albo jego atrapa w testach. */
export interface Canvas2D {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect: (x: number, y: number, width: number, height: number) => void;
}

/** Znaki 5 × 7. Każdy wiersz to pięć bitów. */
const GLYPHS: Readonly<Record<string, string>> = {
  A: '0e11111f111111', B: '1e11111e11111e', C: '0e11101010110e', D: '1e11111111111e', E: '1f10101e10101f', F: '1f10101e101010', G: '0e11101711110f',
  H: '1111111f111111', I: '0e04040404040e', J: '0702020202120c', K: '11121418141211', L: '1010101010101f', M: '111b1515111111', N: '11191513111111', O: '0e11111111110e',
  P: '1e11111e101010', Q: '0e11111115120d', R: '1e11111e141211', S: '0f10100e01011e', T: '1f040404040404', U: '1111111111110e', V: '11111111110a04', W: '1111111515150a',
  X: '11110a040a1111', Y: '11110a04040404', Z: '1f01020408101f',
  0: '0e11131519110e', 1: '040c040404040e', 2: '0e11010204081f', 3: '1f02040201110e', 4: '02060a121f0202', 5: '1f101e0101110e', 6: '0608101e11110e', 7: '1f010204080808', 8: '0e11110e11110e', 9: '0e11110f01020c',
  '.': '00000000000c0c', ',': '000000000c0408', ':': '000c0c000c0c00', '!': '04040404040004', '?': '0e110102040004', '-': '0000001f000000', '+': '0004041f040400', '/': '00010204081000', '%': '18190204081303',
  '(': '02040808080402', ')': '08040202020408', '×': '00110a040a1100', '>': '08040201020408', '<': '02040810080402', "'": '0c040800000000', '*': '0004150e150400',
};
/** Polskie litery: litera podstawowa i znak nad nią albo pod nią. */
const MARKED: Readonly<Record<string, readonly [string, 'acute' | 'dot' | 'tail' | 'slash']>> = {
  Ą: ['A', 'tail'], Ć: ['C', 'acute'], Ę: ['E', 'tail'], Ł: ['L', 'slash'], Ń: ['N', 'acute'], Ó: ['O', 'acute'], Ś: ['S', 'acute'], Ź: ['Z', 'acute'], Ż: ['Z', 'dot'],
};
const ADVANCE = 6;

/** Obrazek z wierszy znaków. Kropka to przezroczystość, a reszta to klucze palety. */
export interface Sprite {
  width: number;
  height: number;
  rows: readonly string[];
}

export function sprite(...rows: string[]): Sprite {
  return { width: rows[0]?.length ?? 0, height: rows.length, rows };
}

export type Palette = Readonly<Record<string, string>>;

export class Raster {
  readonly #canvas: Canvas2D;

  constructor(canvas: Canvas2D) {
    this.#canvas = canvas;
  }

  clear(colour: string): void {
    this.rect(0, 0, WIDTH, HEIGHT, colour);
  }

  /** Prostokąt w całych pikselach, więc brzegi są zawsze ostre. */
  rect(x: number, y: number, width: number, height: number, colour: string, alpha = 1): void {
    const canvas = this.#canvas;
    canvas.globalAlpha = alpha;
    canvas.fillStyle = colour;
    canvas.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
    canvas.globalAlpha = 1;
  }

  frame(x: number, y: number, width: number, height: number, colour: string): void {
    this.rect(x, y, width, 1, colour);
    this.rect(x, y + height - 1, width, 1, colour);
    this.rect(x, y, 1, height, colour);
    this.rect(x + width - 1, y, 1, height, colour);
  }

  sprite({ rows, width }: Sprite, x: number, y: number, palette: Palette, isFlipped = false, scale = 1): void {
    const left = Math.round(x);
    const top = Math.round(y);
    for (const [row, line] of rows.entries()) {
      // Sąsiednie piksele tej samej barwy rysują się jednym prostokątem.
      for (let start = 0; start < width; ) {
        const key = line[isFlipped ? width - 1 - start : start] ?? '.';
        let end = start + 1;
        while (end < width && (line[isFlipped ? width - 1 - end : end] ?? '.') === key) {
          end++;
        }
        const colour = palette[key];
        if (colour !== undefined) {
          this.rect(left + start * scale, top + row * scale, (end - start) * scale, scale, colour);
        }
        start = end;
      }
    }
  }

  static widthOf(text: string, scale = 1): number {
    return (text.length * ADVANCE - 1) * scale;
  }

  text(text: string, x: number, y: number, colour: string, scale = 1): void {
    let left = Math.round(x);
    for (const letter of text.toUpperCase()) {
      this.#letter(letter, left, Math.round(y), colour, scale);
      left += ADVANCE * scale;
    }
  }

  /** Napis wyśrodkowany wokół `x`, ze zmniejszeniem, gdy nie mieści się w `room`. */
  centred(text: string, x: number, y: number, colour: string, scale = 1, room = WIDTH - 8): void {
    let size = scale;
    while (size > 1 && Raster.widthOf(text, size) > room) {
      size--;
    }
    this.text(text, x - Raster.widthOf(text, size) / 2, y, colour, size);
  }

  /** Napis łamany na wiersze. Zwraca wysokość pod ostatnim wierszem. */
  paragraph(text: string, x: number, y: number, width: number, colour: string): number {
    let line = '';
    let top = y;
    for (const word of text.split(' ')) {
      const longer = line === '' ? word : `${line} ${word}`;
      if (Raster.widthOf(longer) > width && line !== '') {
        this.text(line, x, top, colour);
        top += 11;
        line = word;
      } else {
        line = longer;
      }
    }
    this.text(line, x, top, colour);
    return top + 11;
  }

  #letter(letter: string, x: number, y: number, colour: string, scale: number): void {
    const [base, mark] = MARKED[letter] ?? [letter, undefined];
    const glyph = GLYPHS[base];
    if (glyph === undefined) {
      return;
    }
    const dot = (column: number, row: number): void => {
      this.rect(x + column * scale, y + row * scale, scale, scale, colour);
    };
    for (let row = 0; row < 7; row++) {
      const bits = parseInt(glyph.slice(row * 2, row * 2 + 2), 16);
      for (let column = 0; column < 5; column++) {
        if ((bits >> (4 - column)) % 2 === 1) {
          dot(column, row);
        }
      }
    }
    if (mark === 'acute') {
      dot(3, -2);
      dot(2, -1);
    } else if (mark === 'dot') {
      dot(2, -2);
    } else if (mark === 'tail') {
      dot(4, 7);
      dot(3, 8);
      dot(4, 8);
    } else if (mark === 'slash') {
      dot(2, 2);
      dot(1, 3);
    }
  }
}
