import type { TextKey } from '../../i18n/index.js';
import type { ArcScenes } from './story.js';
import type { LegsScene } from './legsScene.js';
import type { StoryState } from './state.js';
import type { Choice, Line, StoryUi } from './storyUi.js';

export interface MolWorld {
  state: StoryState;
  legs: LegsScene;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'>;
  learn: () => void;
  /** Patch wychodzi z domu razem z Pixem. */
  takeOut: () => void;
}

const says = (speaker: Line['speaker'], key: TextKey): Line => ({ speaker, key });
const OWN = ['memory', 'frame', 'legs', 'go'];

/** Rozmowy z Patchem, które należą do wątków pamięci, ramy i nóg. */
export function molTalk({ state, legs, ui, learn, takeOut }: MolWorld): ArcScenes['mol'] {
  const { arc } = state;
  const answer = async (id: string): Promise<readonly Line[] | undefined> => {
    switch (id) {
      case 'memory':
        await ui.say([says('pix', 'memory.pix1'), says('mol', 'memory.mol'), says('pix', 'memory.pix2')]);
        arc.scan = 'talked';
        learn();
        ui.toast('toast.mainTask', 'quest');
        return undefined;
      case 'frame':
        await ui.say([
          says('mol', 'legs.1'),
          says('mol', 'legs.2'),
          says('pix', 'legs.3'),
          says('mol', 'legs.4'),
          says('mol', 'legs.5'),
        ]);
        arc.legs.isAsked = true;
        learn();
        ui.toast('toast.mainTask', 'quest');
        return undefined;
      case 'legs':
        if (await legs.consider()) {
          await legs.run();
          return undefined;
        }
        return [says('mol', 'mol.hub')];
      default:
        await ui.say([says('mol', 'mol.go')]);
        takeOut();
        return undefined;
    }
  };
  return {
    choices: () => {
      const list: Choice[] = [];
      if (arc.scan === 'done') {
        list.push({ id: 'memory', key: 'mol.qMemory' });
      }
      if (arc.triedAlone && !arc.legs.isAsked && !state.hasModule) {
        list.push({ id: 'frame', key: 'mol.qFrame' });
      }
      if (arc.legs.isAsked && !arc.legs.isDone) {
        list.push({ id: 'legs', key: 'mol.qLegs' });
      }
      if (arc.legs.isDone && !arc.mol.isOut) {
        list.push({ id: 'go', key: 'mol.qGo' });
      }
      return list;
    },
    answer,
    handles: (id) => OWN.includes(id),
  };
}
