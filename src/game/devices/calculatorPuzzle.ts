import type { Choice, Line, StoryUi } from '../story/storyUi.js';

/** Numer jednorazowej nagrody w księdze urządzeń i liczba zwykłych baterii. */
export const CALCULATOR_REWARD = { id: 'calculator puzzle', batteries: 5 } as const;

/** Trzy krótkie zadania z cyframi 0 i 1. Poprawna odpowiedź jest zawsze jedna. */
export const PUZZLE = [
  { key: 'calc.q1', answers: ['8', '10', '12'], right: '10' },
  { key: 'calc.q2', answers: ['101', '110', '111'], right: '110' },
  { key: 'calc.q3', answers: ['32', '30', '24'], right: '32' },
] as const;

const says = (key: Line['key']): Line => ({ speaker: 'calculator', key });

export interface PuzzleWorld {
  ui: Pick<StoryUi, 'say' | 'ask'>;
  /** Kalkulator liczy i miga ekranem. */
  think: () => Promise<void>;
  isSolved: () => boolean;
  /** Oddaje nagrodę. Zwraca false, gdy ktoś już ją odebrał. */
  reward: () => boolean;
}

/** Zagadka kalkulatora. Pomyłka niczego nie zabiera, a rozmowę można przerwać w każdej chwili. */
export async function playPuzzle({ ui, think, isSolved, reward }: PuzzleWorld): Promise<void> {
  if (isSolved()) {
    await think();
    await ui.say([says('calc.done')]);
    return;
  }
  const start = await ui.ask(
    [says('calc.hello')],
    [
      { id: 'yes', key: 'calc.play' },
      { id: 'no', key: 'office.notNow' },
    ],
  );
  if (start !== 'yes') {
    return;
  }
  for (const { key, answers, right } of PUZZLE) {
    let lines: Line[] = [says(key)];
    for (;;) {
      const choices: Choice[] = answers.map((x) => ({ id: x, key: 'calc.answer', values: { x } }));
      const pick = await ui.ask(lines, [...choices, { id: 'leave', key: 'calc.leave' }]);
      if (pick === 'leave') {
        return;
      }
      await think();
      if (pick === right) {
        break;
      }
      lines = [says('calc.wrong'), says(key)];
    }
  }
  if (reward()) {
    await ui.say([says('calc.win')]);
  }
}
