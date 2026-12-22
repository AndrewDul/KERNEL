import { describe, expect, it } from 'vitest';
import {
  AVATAR_CLIPS,
  chooseClip,
  frameAt,
  type AvatarState,
} from '../src/ui/avatarClips.js';

const REST: AvatarState = {
  motion: 'stand',
  isBusy: false,
  isInRain: false,
  gaze: undefined,
  isHurt: false,
  isWaving: false,
};

describe('hologram Pixa', () => {
  it.each([
    [{}, 'idle'],
    [{ isInRain: true }, 'rain'],
    [{ isInRain: true, isWaving: true }, 'wave'],
    [{ isWaving: true, isHurt: true }, 'sad'],
    [{ isHurt: true, motion: 'run' }, 'run'],
    [{ motion: 'walk', isBusy: true }, 'interact'],
    [{ motion: 'run', gaze: 'moves' }, 'moves'],
    [{ isBusy: true, gaze: 'menu' }, 'menu'],
  ] as const)('stan %o daje ruch %s', (state, clip) => {
    expect(chooseClip({ ...REST, ...state })).toBe(clip);
  });

  it('zapętlony ruch wraca na początek, a pozostałe zostają na końcu', () => {
    const { walk, wave } = AVATAR_CLIPS;
    expect(frameAt('walk', (walk.frames + 0.5) / walk.fps)).toBe(0);
    expect(frameAt('wave', 100)).toBe(wave.frames - 1);
  });
});
