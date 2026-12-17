import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import type { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import type { BinLayout } from './layout.js';

const MODELS = `${import.meta.env.BASE_URL}assets/models/`;

/** Rozmiary plików w MB, potrzebne do wspólnego paska postępu. */
const FILE_SIZES = {
  'The_Bin.glb': 66.3,
  'The_Bin_Lite.glb': 36.3,
  'The_Bin_Collision.glb': 1.7,
  'Pix.glb': 23.2,
  'Mol.glb': 36.4,
  'Cat_01.glb': 7.9,
  'Cat_01_LOD1.glb': 5.2,
  'Cat_01_LOD2.glb': 2.1,
  'Vault_07.glb': 22.9,
  'Vault_07_Lite.glb': 9.5,
  'Restore_Container.glb': 10.3,
  'Restore_Module.glb': 0.9,
  'Medusa.glb': 28.6,
  'Medusa_LOD1.glb': 8.9,
  'Medusa_LOD2.glb': 3.1,
} as const;

export type ModelFile = keyof typeof FILE_SIZES;

/** Pobiera pliki w podanej kolejności i zgłasza wspólny postęp od 0 do 1. */
export function downloadModels(
  files: readonly ModelFile[],
  onProgress: (fraction: number) => void,
): Promise<ArrayBuffer[]> {
  const total = files.reduce((sum, file) => sum + FILE_SIZES[file], 0);
  const loaded = new Map<ModelFile, number>();
  return Promise.all(
    files.map((file) =>
      download(MODELS + file, (bytes) => {
        loaded.set(file, Math.min(FILE_SIZES[file], bytes / 1e6));
        onProgress([...loaded.values()].reduce((sum, size) => sum + size, 0) / total);
      }),
    ),
  );
}

async function download(url: string, onBytes: (bytes: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok || response.body === null) {
    throw new Error(`Nie można wczytać ${url} (HTTP ${String(response.status)}).`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    chunks.push(part.value);
    received += part.value.length;
    onBytes(received);
  }
  const data = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data.buffer;
}

export function parseModel(data: Uint8Array, scene: Scene): Promise<AssetContainer> {
  return LoadAssetContainerAsync(data, scene, {
    pluginExtension: '.glb',
    // Powtarzane siatki rysuje grupowo BinWorld.
    pluginOptions: { gltf: { createInstances: false } },
  });
}

export async function loadLayout(): Promise<BinLayout> {
  const response = await fetch(`${MODELS}The_Bin_layout.json`);
  if (!response.ok) {
    throw new Error(`Nie można wczytać The_Bin_layout.json (HTTP ${String(response.status)}).`);
  }
  return (await response.json()) as BinLayout;
}
