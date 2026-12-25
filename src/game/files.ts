import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import { shapeOnly } from './glb.js';
import type { BinLayout } from './layout.js';
import type { ClipInfo } from './npc/characters/storyCharacter.js';
import type { ScrapZone } from './scrap/zones.js';
import SALVAGE_FILES from './salvage/files.json';
import THE_BIN_FILES from './theBinFiles.json';

const MODELS = `${import.meta.env.BASE_URL}assets/models/`;

/** Rozmiary plików w MB, potrzebne do wspólnego paska postępu. */
const FILE_SIZES = {
  'The_Bin.glb': 66.3,
  'The_Bin_Lite.glb': 36.3,
  'The_Bin_Collision.glb': 1.7,
  'Pix.glb': 23.2,
  'Mol.glb': 36.4,
  'Pix_Lite.glb': 6.6,
  'Mol_Lite.glb': 9.9,
  'Cat_01_LOD1.glb': 5.2,
  'Cat_01_LOD2.glb': 2.1,
  'Cat_02.glb': 8.2,
  'Cat_02_LOD1.glb': 5.2,
  'Cat_02_LOD2.glb': 2.1,
  'Cat_03_LOD1.glb': 5.5,
  'Cat_03_LOD2.glb': 2.2,
  'Cat_04.glb': 8.5,
  'Cat_04_LOD1.glb': 5.6,
  'Cat_04_LOD2.glb': 2.2,
  'Cat_05_LOD1.glb': 5.4,
  'Cat_05_LOD2.glb': 2.2,
  'Cat_06_LOD1.glb': 5.4,
  'Cat_06_LOD2.glb': 2.2,
  'MH_Desk.glb': 5.1,
  'MH_Chair.glb': 0.85,
  'MH_Computer.glb': 0.98,
  'MH_Lamp.glb': 0.51,
  'MH_Mug.glb': 0.05,
  'home/Mol_Home.glb': 13.5,
  'home/Mol_Home_Lite.glb': 5.3,
  'home/Plants.glb': 4.5,
  'home/Plants_Lite.glb': 1.95,
  'Vault_07.glb': 22.9,
  'Vault_07_Lite.glb': 9.5,
  'Restore_Container.glb': 10.3,
  'Restore_Module.glb': 0.9,
  'Medusa.glb': 28.6,
  'Medusa_LOD1.glb': 8.9,
  'Medusa_LOD2.glb': 3.1,
  'ui/HoloEmitter.glb': 0.77,
  'characters/Bit.glb': 0.12,
  'characters/Echo.glb': 4,
  'characters/Echo_LOD1.glb': 1.6,
  'characters/Echo_LOD2.glb': 0.4,
  'characters/Echo_Clips.glb': 0.7,
  'characters/Merchant.glb': 4,
  'characters/Merchant_LOD1.glb': 1.6,
  'characters/Merchant_LOD2.glb': 0.4,
  'characters/Merchant_Clips.glb': 0.7,
  'characters/Innkeeper.glb': 3.8,
  'characters/Innkeeper_LOD1.glb': 1.7,
  'characters/Innkeeper_LOD2.glb': 0.45,
  'characters/Innkeeper_Clips.glb': 0.75,
  ...THE_BIN_FILES,
  ...SALVAGE_FILES,
} as const;

export type ModelFile = keyof typeof FILE_SIZES;

/** Pliki pobierane przez interfejs, zanim zacznie się wczytywać świat. */
const early = new Map<ModelFile, Promise<ArrayBuffer>>();

/** Pobiera jeden plik. Świat użyje potem tych samych bajtów zamiast pobierać je drugi raz. */
export function downloadEarly(file: ModelFile): Promise<ArrayBuffer> {
  const started = early.get(file);
  if (started !== undefined) {
    return started;
  }
  const bytes = download(MODELS + file, () => undefined);
  early.set(file, bytes);
  bytes.catch(() => {
    // Świat spróbuje pobrać plik jeszcze raz i sam zgłosi błąd.
    early.delete(file);
  });
  return bytes;
}

/**
 * Pobiera pliki i zgłasza wspólny postęp od 0 do 1. Każdy plik ma osobną obietnicę, więc
 * gra przygotowuje jedne modele, gdy inne jeszcze się pobierają.
 */
export function downloadModels(
  files: Iterable<ModelFile>,
  onProgress: (fraction: number) => void,
): (file: ModelFile) => Promise<ArrayBuffer> {
  const wanted = new Set(files);
  const total = [...wanted].reduce((sum, file) => sum + FILE_SIZES[file], 0);
  const loaded = new Map<ModelFile, number>();
  const start = async (file: ModelFile): Promise<ArrayBuffer> => {
    const report = (bytes: number): void => {
      loaded.set(file, Math.min(FILE_SIZES[file], bytes / 1e6));
      onProgress([...loaded.values()].reduce((sum, size) => sum + size, 0) / total);
    };
    const started = early.get(file);
    if (started === undefined) {
      return download(MODELS + file, report);
    }
    const data = await started;
    early.delete(file);
    report(data.byteLength);
    return data;
  };
  const downloads = new Map(
    [...wanted].map((file) => {
      const bytes = start(file);
      // Błąd zgłasza dopiero to miejsce, które czeka na plik.
      bytes.catch(() => undefined);
      return [file, bytes];
    }),
  );
  return (file) => downloads.get(file) ?? Promise.reject(new Error(`Brakuje modelu ${file}.`));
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

/**
 * Wczytuje model z bajtów pliku. `file` jest potrzebny modelom, które mają tekstury w osobnych
 * plikach, bo ich ścieżki liczą się od katalogu modelu.
 */
export function parseModel(
  data: Uint8Array,
  scene: Scene,
  file?: ModelFile,
): Promise<AssetContainer> {
  return LoadAssetContainerAsync(data, scene, {
    pluginExtension: '.glb',
    ...(file === undefined
      ? {}
      : { rootUrl: MODELS + file.slice(0, file.lastIndexOf('/') + 1) }),
    // Powtarzane siatki rysuje grupowo BinWorld.
    pluginOptions: { gltf: { createInstances: false } },
  });
}

/** Pierwszy wczytany Pix. Druga scena bierze z niego gotowe tekstury. */
let firstPix: Promise<AssetContainer> | undefined;

/**
 * Wczytuje Pixa do sceny gry albo interfejsu. Tekstury 2048 rozpakowują się i zajmują pamięć
 * karty tylko raz, bo obie sceny mają ten sam silnik.
 */
export async function parsePix(bytes: ArrayBuffer, scene: Scene): Promise<AssetContainer> {
  if (firstPix === undefined) {
    firstPix = parseModel(new Uint8Array(bytes), scene);
    return firstPix;
  }
  const [source, copy] = await Promise.all([
    firstPix,
    parseModel(shapeOnly(bytes, true), scene),
  ]);
  for (const material of copy.materials) {
    const from = source.materials.find(({ name }) => name === material.name);
    if (from instanceof PBRMaterial && material instanceof PBRMaterial) {
      shareTextures(from, material, (texture) => shareTexture(texture, scene));
    }
  }
  return copy;
}

function shareTexture(texture: BaseTexture, scene: Scene): BaseTexture {
  const data = texture.getInternalTexture();
  data?.incrementReferences();
  const copy = new BaseTexture(scene, data);
  copy.name = texture.name;
  copy.wrapU = texture.wrapU;
  copy.wrapV = texture.wrapV;
  copy.coordinatesIndex = texture.coordinatesIndex;
  copy.gammaSpace = texture.gammaSpace;
  copy.hasAlpha = texture.hasAlpha;
  copy.anisotropicFilteringLevel = texture.anisotropicFilteringLevel;
  return copy;
}

/** Przepisuje tekstury razem z ustawieniami, które loader dobrał do ich kanałów. */
export function shareTextures(
  from: PBRMaterial,
  to: PBRMaterial,
  pick: (texture: BaseTexture) => BaseTexture = (texture) => texture,
): void {
  const of = (texture: BaseTexture | null): BaseTexture | null =>
    texture === null ? null : pick(texture);
  to.albedoTexture = of(from.albedoTexture);
  to.metallicTexture = of(from.metallicTexture);
  to.useRoughnessFromMetallicTextureGreen = from.useRoughnessFromMetallicTextureGreen;
  to.useRoughnessFromMetallicTextureAlpha = from.useRoughnessFromMetallicTextureAlpha;
  to.useMetallnessFromMetallicTextureBlue = from.useMetallnessFromMetallicTextureBlue;
  to.metallic = from.metallic;
  to.roughness = from.roughness;
  to.bumpTexture = of(from.bumpTexture);
  to.invertNormalMapX = from.invertNormalMapX;
  to.invertNormalMapY = from.invertNormalMapY;
  to.ambientTexture = of(from.ambientTexture);
  to.useAmbientInGrayScale = from.useAmbientInGrayScale;
  to.emissiveTexture = of(from.emissiveTexture);
  to.emissiveColor = from.emissiveColor.clone();
}

export async function loadLayout(): Promise<BinLayout> {
  return (await loadJson('The_Bin_layout.json')) as BinLayout;
}

/** Strefy Z01–Z17: ułożenie elementów stert i ich bryły kolizji. */
export async function loadZones(): Promise<ScrapZone[]> {
  return (await loadJson('the-bin/zones.json')) as ScrapZone[];
}

/** Opis ruchów postaci: pętle, znaczniki, emocje i rekwizyty. */
export async function loadCharacterClips(
  model: string,
): Promise<Readonly<Record<string, ClipInfo>>> {
  const file = (await loadJson(`characters/${model}.json`)) as {
    clips: Record<string, ClipInfo>;
  };
  return file.clips;
}

async function loadJson(file: string): Promise<unknown> {
  const response = await fetch(MODELS + file);
  if (!response.ok) {
    throw new Error(`Nie można wczytać ${file} (HTTP ${String(response.status)}).`);
  }
  return response.json();
}
