/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { takeClips, type ClipLibrary } from '../src/game/animation/clips.js';
import { ClipMixer } from '../src/game/animation/clipMixer.js';
import { editGlb, shapeOnly } from '../src/game/glb.js';
import { nodesByName } from '../src/game/models.js';
import { PATCHED_CATS } from '../src/game/npc/catBodies.js';
import { LodSwitch } from '../src/game/sharedBody.js';

const MODELS = new URL('../public/assets/models/', import.meta.url);

async function read(file: string): Promise<ArrayBuffer> {
  return new Uint8Array(await readFile(new URL(file, MODELS))).buffer;
}

let scene: Scene;
let clips: ClipLibrary;
let nodes: ReadonlyMap<string, TransformNode>;

async function load(bytes: Uint8Array): Promise<AssetContainer> {
  return LoadAssetContainerAsync(bytes, scene, { pluginExtension: '.glb' });
}

beforeAll(async () => {
  scene = new Scene(new NullEngine());
  scene.useRightHandedSystem = true;
  // Bez tekstur, których środowisko testów nie potrafi zdekodować.
  const source = editGlb(await read('Cat_01_LOD2.glb'), (document) => {
    document.materials = document.materials?.map(() => ({})) ?? [];
  });
  const cat = await load(source);
  clips = takeClips(cat);
  nodes = nodesByName(cat.rootNodes);
}, 30_000);

/** Obroty wszystkich kości po 0,5 s ruchu z nałożonym ruchem części ciała albo bez niego. */
function pose(clip: string, overlay?: string): Map<string, number[]> {
  const mixer = new ClipMixer(clips, nodes);
  mixer.play(clip, { fade: 0 });
  if (overlay !== undefined) {
    mixer.overlay(overlay);
  }
  mixer.advance(0.2);
  mixer.apply();
  return new Map(
    [...nodes].map(([name, node]) => [
      name,
      [...(node.rotationQuaternion?.asArray() ?? []), ...node.scaling.asArray()],
    ]),
  );
}

describe('animacje kotów', () => {
  it('model ma wszystkie jedenaście klipów', () => {
    expect([...clips.keys()].sort()).toEqual([
      'BLINK',
      'IDLE',
      'LIE_DOWN',
      'RUN',
      'SIT_DOWN',
      'SIT_IDLE',
      'SLEEP',
      'STAND_UP',
      'TAIL_WAG',
      'WAKE_UP',
      'WALK',
    ]);
  });

  it.each([
    ['BLINK', /lid/i, ['IDLE', 'WALK', 'RUN', 'SIT_IDLE']],
    ['TAIL_WAG', /^Tail0\d/, ['IDLE', 'WALK']],
  ] as const)('%s nakłada się na ruch ciała i nie zmienia innych kości', (name, own, bases) => {
    for (const base of bases) {
      const plain = pose(base);
      const mixed = pose(base, name);
      const changed = [...mixed].filter(([bone, values]) =>
        values.some((value, i) => Math.abs(value - (plain.get(bone)?.[i] ?? 0)) > 1e-4),
      );
      expect(changed.length).toBeGreaterThan(0);
      for (const [bone] of changed) {
        expect(bone).toMatch(own);
      }
    }
  });
});

const CAT_IDS = ['CAT_01', 'CAT_02', 'CAT_03', 'CAT_04', 'CAT_05', 'CAT_06'] as const;

it.each(['LOD1', 'LOD2'])('koty %s mają kształt, z którego korzystają w grze', async (lod) => {
  /** Dane wszystkich wierzchołków pancerza i szkieletu potrzebne materiałowi kota. */
  const shape = async (file: string, withPatches: boolean): Promise<Map<string, string>> => {
    const container = await load(shapeOnly(await read(file)));
    const data = new Map<string, string>();
    const hash = (values: ArrayLike<number> | null | undefined): string =>
      createHash('md5')
        .update(new Float32Array(values ?? []))
        .digest('hex');
    for (const mesh of container.meshes) {
      const material = mesh.material?.name;
      if (material === undefined) {
        continue;
      }
      const kinds = ['position', 'normal', 'uv', 'matricesIndices', 'matricesWeights'];
      for (const kind of withPatches ? [...kinds, 'uv2'] : kinds) {
        data.set(`${material} ${kind}`, hash(mesh.getVerticesData(kind)));
      }
    }
    for (const bone of container.skeletons[0]?.bones ?? []) {
      data.set(bone.name, hash(bone.getAbsoluteInverseBindMatrix().asArray()));
    }
    return data;
  };
  for (const id of CAT_IDS) {
    const used = PATCHED_CATS.has(id) ? 'Cat_04' : 'Cat_02';
    // Tylko biały kot koloruje pancerz pierwszym zestawem współrzędnych.
    const withPatches = id !== 'CAT_01';
    const own = `Cat_${id.slice(-2)}_${lod}.glb`;
    expect(await shape(own, withPatches)).toEqual(
      await shape(`${used}_${lod}.glb`, withPatches),
    );
  }
});

it('wariant modelu zależy od wielkości na ekranie i nie miga na granicy', () => {
  const high = new LodSwitch([[], [], []], [110, 45]);
  const levels = [200, 100, 90, 100, 50, 40, 37, 44, 46, 120].map((pixels) => {
    high.update(pixels);
    return high.level;
  });
  expect(levels).toEqual([0, 0, 1, 1, 1, 1, 2, 2, 1, 0]);
  const phone = new LodSwitch([[]], [110, 45]);
  phone.update(500);
  expect(phone.level).toBe(0);
});
