import { ITEM_TEXTS } from './binItems.js';
import { PLAY_TEXTS } from './binPlay.js';
import { STORY_TEXTS } from './binStory.js';
import { WORK_TEXTS } from './binWork.js';
import { VILLAGE_TEXTS } from './villageLife.js';

/** Teksty Kosza mają obie wersje obok siebie, więc nie da się dodać tylko jednej. */
const TEXTS = { ...ITEM_TEXTS, ...WORK_TEXTS, ...PLAY_TEXTS, ...STORY_TEXTS, ...VILLAGE_TEXTS };
type BinKey = keyof typeof TEXTS;

const pick = (index: 0 | 1): Record<BinKey, string> =>
  Object.fromEntries(Object.entries(TEXTS).map(([key, both]) => [key, both[index]])) as Record<
    BinKey,
    string
  >;

export const binPl = pick(0);
export const binEn = pick(1);
