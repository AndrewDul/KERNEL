import { create } from './dom.js';

/** Czas zamykania i otwierania powiek w milisekundach. */
const LID_TIME = 170;

/** Mrugnięcie Pixa. Gdy powieki są zamknięte, `change` podmienia widok, więc nie widać przeskoku. */
export async function blink(change: () => void): Promise<void> {
  const lids = create('div', 'blink', create('i'), create('i'));
  document.querySelector('#ui')?.prepend(lids);
  const pause = (time: number): Promise<void> =>
    new Promise((done) => {
      window.setTimeout(done, time);
    });
  await pause(20);
  lids.classList.add('shut');
  await pause(LID_TIME + 30);
  change();
  await pause(90);
  lids.classList.remove('shut');
  await pause(LID_TIME + 40);
  lids.remove();
}
