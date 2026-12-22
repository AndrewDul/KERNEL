import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { expect, it } from 'vitest';
import { CameraRig, ZOOM } from '../src/game/cameraRig.js';

it('zgodne wersje core i loaders wczytują minimalny dokument glTF 2.0', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const gltf = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'test-node' }],
  });

  try {
    const container = await LoadAssetContainerAsync(`data:${gltf}`, scene, {
      pluginExtension: '.gltf',
    });
    expect(container.transformNodes.map((node) => node.name)).toContain('test-node');
  } finally {
    engine.dispose();
  }
});

it('kamera wraca do domyślnej odległości po przybliżeniu i oddaleniu', () => {
  const engine = new NullEngine();
  try {
    const aspect = 1.5;
    const target = Vector3.Zero();
    const rig = new CameraRig(new Scene(engine), target, aspect);
    const settle = (): number => {
      for (let i = 0; i < 180; i++) {
        rig.update(target, 1 / 60, aspect);
      }
      return rig.view.halfHeight * 2;
    };
    for (const [factor, limit] of [
      [0.01, ZOOM.closest],
      [100, ZOOM.farthest],
    ] as const) {
      rig.zoomBy(factor, aspect);
      expect(settle()).toBeCloseTo(limit);
      rig.resetZoom();
      expect(settle()).toBeCloseTo(ZOOM.start);
    }
  } finally {
    engine.dispose();
  }
});
