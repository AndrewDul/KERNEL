import { flag, state } from './state';
import { t } from '../i18n';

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
  const list: TaskLine[] = [{ text: t('task.talkMol'), done: flag('talkedMol') }];
  if (!flag('talkedMol')) return list;
  list.push({ text: t('task.frag1'), done: flag('frag1') });
  list.push({ text: t('task.frag2'), done: flag('frag2') });
  if (!flag('frag2')) list.push({ text: t('task.blocks', { n: state.wardenBlocks }), done: state.wardenBlocks >= 3, sub: true });
  list.push({ text: t('task.open'), done: flag('containerOpen') });
  list.push({ text: t('task.return'), done: flag('returned') });
  list.push({ text: t('task.escape'), done: flag('escaped') });
  return list;
}

/** Mól's hint for whatever the player is stuck on right now. */
export function currentHint(): string {
  if (!flag('frag1')) return t('hint.frag1');
  if (!flag('frag2')) return state.wardenBlocks < 3 ? t('hint.frag2a') : t('hint.frag2b');
  if (!flag('containerOpen')) return flag('lockHint1') ? t('hint.lock2') : t('hint.lock1');
  if (!flag('returned')) return t('hint.return');
  return t('hint.panel');
}
