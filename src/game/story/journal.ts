import type { TextKey } from '../../i18n/index.js';
import type { StoryState } from './state.js';

/** Wpis Pixa w dzienniku: tytuł i jego własne słowa. */
export interface JournalEntry {
  title: TextKey;
  text: TextKey;
}

/** Wpisy, na które Pix już zapracował, od najstarszego. */
export function journal(story: StoryState): JournalEntry[] {
  return story.catsDone ? [{ title: 'quest.random', text: 'journal.random' }] : [];
}
