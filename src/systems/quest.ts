import { flag, state } from './state';
import { t } from '../i18n';
import { POI } from '../world/map';

/** Number of code fragments found so far (0 to 2). */
export function fragments(): number {
  return (flag('frag1') ? 1 : 0) + (flag('frag2') ? 1 : 0);
}

/** Short text for the current objective shown on the Missions tile. */
export function currentObjective(): string {
  if (!flag('talkedMol')) return t('obj.talkMol');
  if (!flag('containerOpen')) {
    if (fragments() < 2) return t('obj.findCode', { n: fragments() });
    return t('obj.openContainer');
  }
  if (!flag('returned')) return t('obj.returnMol');
  return t('obj.plugPanel');
}

export interface TaskLine {
  text: string;
  done: boolean;
  sub?: boolean;
}

/** Full mission list for the Missions panel. */
export function taskList(): TaskLine[] {
  // Tasks appear one by one as the story hands them out.
  const list: TaskLine[] = [{ text: t('task.talkMol'), done: flag('talkedMol') }];
  if (flag('talkedMol')) {
    list.push({ text: t('task.frag1'), done: flag('frag1') });
    list.push({ text: t('task.frag2'), done: flag('frag2') });
    if (!flag('frag2') && state.wardenBlocks > 0) list.push({ text: t('task.blocks', { n: state.wardenBlocks }), done: state.wardenBlocks >= 3, sub: true });
    if ((flag('frag1') && flag('frag2')) || flag('containerOpen')) list.push({ text: t('task.open'), done: flag('containerOpen') });
    if (flag('containerOpen')) list.push({ text: t('task.return'), done: flag('returned') });
    if (flag('returned')) list.push({ text: t('task.escape'), done: flag('escaped') });
  }
  if (flag('fileFound')) {
    list.push({ text: t('task.file'), done: true });
    list.push({ text: t('task.fileFix'), done: flag('fileFixed') });
  }
  return list;
}

/** Mól's hint for whatever the player is stuck on right now. */
export function currentHintKey(): string {
  if (!flag('frag1')) return 'hint.frag1';
  if (!flag('frag2')) return state.wardenBlocks < 3 ? 'hint.frag2a' : 'hint.frag2b';
  if (!flag('containerOpen')) return flag('lockHint1') ? 'hint.lock2' : 'hint.lock1';
  if (!flag('returned')) return 'hint.return';
  return 'hint.panel';
}

export function currentHint(): string {
  return t(currentHintKey());
}

/** Where the current goal is on the map (for the minimap marker). */
export function objectiveTarget(): { i: number; j: number } {
  const P = POI;
  if (!flag('talkedMol') || (flag('hasModule') && !flag('returned'))) return { i: 10, j: 2.5 };
  if (!flag('frag1')) return { i: P.note.i, j: P.note.j };
  if (!flag('frag2')) {
    if (state.carryingBlock || state.wardenBlocks >= 3) return state.wardenBlocks >= 3 ? { i: P.warden.i, j: P.warden.j } : { i: P.plate.i, j: P.plate.j };
    const next = P.blocks.find((b) => !state.placedBlocks.includes(b.id));
    return next ? { i: next.i, j: next.j } : { i: P.warden.i, j: P.warden.j };
  }
  if (!flag('containerOpen')) return { i: P.lock.i, j: P.lock.j };
  return { i: P.panel.i, j: P.panel.j + 1 };
}

/** Optional side quests, listed under the main mission once they have started. */
export function sideTasks(): TaskLine[] {
  const list: TaskLine[] = [];
  if (flag('printerAsked')) {
    list.push({ text: t('side.printer'), done: flag('chestOpen') });
    if (!flag('chestOpen')) {
      list.push({ text: t('side.paper'), done: flag('hasPaper'), sub: true });
      list.push({ text: t('side.map'), done: flag('gotMap'), sub: true });
      list.push({ text: t('side.secret'), done: flag('secretOpen'), sub: true });
      list.push({ text: t('side.chest'), done: flag('chestOpen'), sub: true });
    }
  }
  if (flag('catQuest')) {
    list.push({ text: t('side.cats', { n: state.catsHome.length }), done: flag('catsDone') });
    if (state.catsFollow.length) list.push({ text: t('side.catsFollow', { n: state.catsFollow.length }), done: false, sub: true });
  }
  if (flag('calcTaken')) {
    list.push({ text: t('side.calcBin'), done: flag('calcBin') });
    list.push({ text: t('side.calcHex'), done: flag('calcHex') });
  }
  return list;
}
