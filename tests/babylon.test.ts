import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { expect, it } from 'vitest';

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
