import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ModelFile } from '../src/game/files.js';
import { Blinking } from '../src/game/npc/characters/blinking.js';
import { CAST, clipFile, modelFiles } from '../src/game/npc/characters/cast.js';
import {
  EMOTIONS,
  FACES,
  faceOf,
  lensOf,
  type Look,
} from '../src/game/npc/characters/expressions.js';
import { Gaze } from '../src/game/npc/characters/gaze.js';
import { holds, type ClipInfo } from '../src/game/npc/characters/storyCharacter.js';
import { postsOf } from '../src/game/village/villagers.js';
import type { VillageWorld } from '../src/game/village/world.js';

const MODELS = 'public/assets/models/';

interface Gltf {
  accessors: { count: number }[];
  animations?: { name: string }[];
  images?: { mimeType: string }[];
  materials: { name: string }[];
  meshes: { name: string; primitives: { indices: number }[] }[];
  nodes: { name: string }[];
  skins: { joints: number[] }[];
}

function readGltf(file: ModelFile): Gltf {
  const bytes = readFileSync(MODELS + file);
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
}

const triangles = ({ meshes, accessors }: Gltf): number =>
  meshes
    .flatMap(({ primitives }) => primitives)
    .reduce((sum, { indices }) => sum + (accessors[indices]?.count ?? 0) / 3, 0);

/** Budżety z docs/art/CHARACTER_ART_DIRECTION.md: trójkąty LOD0–LOD2 i kości. */
const BUDGETS = {
  echo: { triangles: [[50, 90], [25, 45], [8, 15]], bones: [55, 80] },
  merchant: { triangles: [[65, 110], [30, 55], [10, 20]], bones: [65, 95] },
  innkeeper: { triangles: [[70, 120], [35, 60], [12, 22]], bones: [60, 90] },
} as const;

/** Ruchy wymagane od każdej postaci. */
const CLIPS = {
  echo: 'Idle Idle_LookAround Idle_AdjustLantern Idle_LookAtSky Walk WalkWithStaff FollowPlayer TurnLeft TurnRight Talk Listen Greet PointDirection InviteFollow RaiseLantern InspectObject Think Surprised Sad Happy WaveGoodbye Blink FocusEyes',
  merchant:
    'Idle Idle_TailSwing Idle_EarTwitch Idle_LookAround Walk TurnLeft TurnRight Greet Talk Listen Smile Wink Laugh Think Suspicious Annoyed Surprised HandsOnHips ShowItem OfferItem ReceiveItem InspectItem CountBits ReceiveBits RejectOffer AcceptOffer WaveGoodbye',
  innkeeper:
    'Idle Idle_LookAround Walk TurnLeft TurnRight Greet Talk Listen Laugh Think LeanOnCounter PickUpMug PutDownMug RemoveTowel ReturnTowel CleanMug PourBeer PositionMug OpenTap CloseTap ServeBeer CleanCounter CheckTap FixLeakingTap WaveGoodbye',
} as const;

describe.each(Object.values(CAST))('pliki postaci $model', (member) => {
  const { id, model } = member;
  const files = modelFiles(model, 'high').map(readGltf);
  const info = (
    JSON.parse(readFileSync(`${MODELS}characters/${model}.json`, 'utf8')) as {
      clips: Record<string, ClipInfo>;
    }
  ).clips;

  it('mieści się w budżecie trójkątów i kości', () => {
    const { triangles: limits, bones } = BUDGETS[id];
    for (const [level, [least, most]] of limits.entries()) {
      const count = triangles(files[level] as Gltf) / 1000;
      expect(count).toBeGreaterThanOrEqual(least);
      expect(count).toBeLessThanOrEqual(most);
    }
    const joints = files[0]?.skins[0]?.joints.length ?? 0;
    expect(joints).toBeGreaterThanOrEqual(bones[0]);
    expect(joints).toBeLessThanOrEqual(bones[1]);
  });

  it('ma te same kości we wszystkich wariantach', () => {
    const bones = files.map(({ skins, nodes }) =>
      skins[0]?.joints.map((joint) => nodes[joint]?.name),
    );
    expect(bones[1]).toEqual(bones[0]);
    expect(bones[2]).toEqual(bones[0]);
  });

  it('ma wszystkie wymagane ruchy z opisem', () => {
    const wanted = CLIPS[id].split(' ').map((name) => `${model}_${name}`);
    const names = readGltf(clipFile(model)).animations?.map(({ name }) => name) ?? [];
    expect([...names].sort()).toEqual([...wanted].sort());
    expect(Object.keys(info).sort()).toEqual([...wanted].sort());
    for (const name of [...member.idles, ...member.near]) {
      expect(info[name]?.loop).toBe(false);
      // Bez lady postać nie może się na niej opierać.
      expect(info[name]?.counter).toBeUndefined();
    }
  });

  it('ma znaczniki w czasie trwania ruchu i po kolei', () => {
    for (const { duration, markers = [] } of Object.values(info)) {
      const times = markers.map(([at]) => at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times.every((at) => at >= 0 && at <= duration)).toBe(true);
    }
  });

  it('nie waży więcej niż 4 MB w pełnej jakości', () => {
    expect(statSync(`${MODELS}characters/${model}.glb`).size).toBeLessThan(4.2e6);
  });
});

describe('nalewanie piwa', () => {
  it('ma czynności we właściwej kolejności', () => {
    const { clips } = JSON.parse(
      readFileSync(`${MODELS}characters/Innkeeper.json`, 'utf8'),
    ) as { clips: Record<string, ClipInfo> };
    const pour = clips['Innkeeper_PourBeer'];
    expect(pour?.duration).toBeGreaterThanOrEqual(7);
    expect(pour?.duration).toBeLessThanOrEqual(10);
    expect(pour?.markers?.map(([, name]) => name)).toEqual([
      'grab',
      'mug_under_tap',
      'lever_grip',
      'tap_open',
      'stream_start',
      'beer_in_mug',
      'foam',
      'tap_close',
      'stream_stop',
      'last_drop',
      'mug_lift',
      'serve',
    ]);
  });
});

describe('mimika', () => {
  it('ma każdą emocję na każdej twarzy', () => {
    for (const kind of ['merchant', 'innkeeper'] as const) {
      const faces = EMOTIONS.map((emotion) => JSON.stringify(faceOf(kind, emotion)));
      // Karczmarz mówi samymi oczami, więc jego Talking zaczyna się od zwykłej miny.
      expect(new Set(faces).size).toBeGreaterThanOrEqual(EMOTIONS.length - 1);
      expect(Object.keys(FACES[kind].looks)).toHaveLength(EMOTIONS.length + 2);
    }
    const lenses = EMOTIONS.map((emotion: Look) => JSON.stringify(lensOf(emotion)));
    expect(new Set(lenses).size).toBe(EMOTIONS.length);
  });

  it('mruga nieregularnie i domyka oczy do końca', () => {
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const blinking = new Blinking(4, random);
    const starts: number[] = [];
    let before = 1;
    let least = 1;
    for (let frame = 0; frame < 60 * 120; frame++) {
      const open = blinking.update(1 / 60);
      least = Math.min(least, open);
      if (open < 1 && before === 1) {
        starts.push(frame / 60);
      }
      before = open;
    }
    const gaps = starts.slice(1).map((at, index) => at - (starts[index] ?? 0));
    expect(least).toBe(0);
    expect(starts.length).toBeGreaterThan(15);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1.5);
  });

  it('chowa towar po oddaniu', () => {
    expect(holds([])).toBe(false);
    expect(holds(['item_show'])).toBe(true);
    expect(holds(['item_show', 'item_give'])).toBe(false);
    expect(holds(['bits_take', 'bits_hide'])).toBe(false);
  });
});

describe('wzrok', () => {
  const style = CAST.echo.gaze;
  const look = (gaze: Gaze, yaw: number, distance: number, seconds: number): void => {
    for (let i = 0; i < seconds * 60; i++) {
      gaze.update(1 / 60, { yaw, pitch: 0.2, distance });
    }
  };

  it('nie przekracza naturalnego zakresu i nie skacze', () => {
    const gaze = new Gaze(style, () => 0.5);
    gaze.isAttentive = true;
    let largest = 0;
    let before = 0;
    for (let i = 0; i < 240; i++) {
      gaze.update(1 / 60, { yaw: 1.1, pitch: 0.9, distance: 2 });
      largest = Math.max(largest, Math.abs(gaze.yaw - before));
      before = gaze.yaw;
      expect(Math.abs(gaze.yaw)).toBeLessThanOrEqual(style.side + 0.001);
      expect(Math.abs(gaze.pitch)).toBeLessThanOrEqual(style.height + 0.001);
    }
    expect(gaze.yaw).toBeCloseTo(style.side, 1);
    expect(largest).toBeLessThan(0.035);
  });

  it('wraca do neutralnej pozycji, gdy Pix odejdzie albo stanie z tyłu', () => {
    const gaze = new Gaze(style, () => 0.5);
    gaze.isAttentive = true;
    look(gaze, 0.6, 2, 3);
    expect(gaze.yaw).toBeCloseTo(0.6, 1);
    look(gaze, 0.6, 30, 4);
    expect(gaze.yaw).toBeCloseTo(0, 2);
    look(gaze, 3, 2, 4);
    expect(gaze.yaw).toBeCloseTo(0, 2);
  });

  it('robi przerwy w patrzeniu', () => {
    const gaze = new Gaze(style, () => 0.5);
    let looking = 0;
    for (let i = 0; i < 60 * 60; i++) {
      gaze.update(1 / 60, { yaw: 0.5, pitch: 0, distance: 2 });
      looking += gaze.isLooking ? 1 : 0;
    }
    expect(looking / 3600).toBeGreaterThan(0.3);
    expect(looking / 3600).toBeLessThan(0.85);
  });
});

describe('miejsca postaci we wsi', () => {
  const world = JSON.parse(
    readFileSync('public/assets/village/swiat.json', 'utf8'),
  ) as VillageWorld;

  it('stawia karczmarza w gospodzie, handlarkę w sklepie, a Echo przed domem', () => {
    const posts = postsOf(world);
    expect(posts.map(({ id }) => id).sort()).toEqual(['echo', 'innkeeper', 'merchant']);
    for (const { house, x, z } of posts) {
      if (house !== undefined) {
        const [minX, minZ, maxX, maxZ] =
          world.budynki.find(({ id }) => id === house)?.interior ?? [0, 0, 0, 0];
        expect(x > minX + 0.6 && x < maxX - 0.6 && z > minZ + 0.6 && z < maxZ - 0.6).toBe(
          true,
        );
      }
    }
  });
});
