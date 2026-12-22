import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { DeviceModel } from './devices/devices.config.js';
import { parseModel, type ModelFile } from './files.js';
import { shapeOnly } from './glb.js';
import type { Quality, ScrapLevel } from './quality.js';
import { SCRAP_MODELS, type ScrapModel } from './scrap/scrapModels.js';

export type TheBinModel = ScrapModel | DeviceModel | 'Chip';
/** Zestaw tekstur. Oba mają te same nazwy plików, ale inną zawartość i inne UV. */
export type Atlas = 'assets' | 'quality-lab';

/** Zatwierdzone wersje B z paczki KERNEL_The_Bin_Quality_Lab. Reszta jest z paczki Assets. */
const QUALITY_LAB: ReadonlySet<TheBinModel> = new Set(['S_Disc_A', 'NPC_Printer', 'Vending']);
const MODELS: readonly TheBinModel[] = [
  ...SCRAP_MODELS,
  ...(['NPC_Printer', 'NPC_Calculator', 'Vending'] as const),
  ...(['CRT_99', 'CRT_404', 'CRT_Update', 'LCD_Broken', 'Chip'] as const),
];
/** Materiały bez tekstur. Pozostałe korzystają ze wspólnego atlasu. */
const PLAIN = new Set(['Signal', 'Collision', 'Tint', 'Glass', 'Screen']);
/** Najmniejsze modele, z których gra bierze tekstury atlasu. */
const CARRIERS = { assets: 'Chip', 'quality-lab': 'S_Disc_A' } as const;
const TEXTURES = ['BaseColor', 'ORM', 'Normal', 'Emissive'] as const;

export function atlasOf(model: TheBinModel): Atlas {
  return QUALITY_LAB.has(model) ? 'quality-lab' : 'assets';
}

const fileOf = (model: TheBinModel, level: ScrapLevel): ModelFile =>
  `the-bin/${atlasOf(model)}/${model}_${level}.glb` as ModelFile;

/** Pliki potrzebne w danej jakości: wszystkie modele i jeden rozmiar tekstur każdego atlasu. */
export function theBinFiles({ scrap }: Quality): ModelFile[] {
  const size = scrap[0] === 'LOD0' ? '2048' : '1024';
  return [
    ...MODELS.flatMap((model) => scrap.map((level) => fileOf(model, level))),
    ...(['assets', 'quality-lab'] as const).flatMap((atlas) =>
      TEXTURES.map((name) => `the-bin/${atlas}/textures/${name}${size}.png` as ModelFile),
    ),
  ];
}

/** Kształty stert i urządzeń oraz dwa materiały ze wspólnymi teksturami. */
export interface TheBinModels {
  /** Warianty od najdokładniejszego. Ich materiały nie mają tekstur. */
  shapes: ReadonlyMap<TheBinModel, readonly AssetContainer[]>;
  shells: Readonly<Record<Atlas, PBRMaterial>>;
}

export async function parseTheBin(
  scene: Scene,
  { scrap }: Quality,
  bytesOf: (file: ModelFile) => ArrayBuffer,
): Promise<TheBinModels> {
  const loadShell = async (atlas: Atlas): Promise<PBRMaterial> => {
    const file = fileOf(CARRIERS[atlas], scrap[0] ?? 'LOD2');
    const container = await parseModel(new Uint8Array(bytesOf(file)), scene, file);
    const shell = container.materials.find(({ name }) => name === 'Shell');
    if (!(shell instanceof PBRMaterial)) {
      throw new Error(`Plik ${file} nie ma materiału Shell.`);
    }
    return shell;
  };
  const [assets, lab, shapes] = await Promise.all([
    loadShell('assets'),
    loadShell('quality-lab'),
    Promise.all(
      MODELS.map(async (model) => {
        const levels = await Promise.all(
          scrap.map((level) =>
            parseModel(shapeOnly(bytesOf(fileOf(model, level)), true), scene),
          ),
        );
        return [model, levels] as const;
      }),
    ),
  ]);
  return { shapes: new Map(shapes), shells: { assets, 'quality-lab': lab } };
}

/** Osobny materiał z teksturami atlasu, na przykład oczy albo lampa jednego urządzenia. */
export function createMaterial(
  name: string,
  source: Material,
  shell: PBRMaterial,
): PBRMaterial {
  if (!(source instanceof PBRMaterial)) {
    throw new Error(`Materiał ${source.name} nie jest materiałem PBR.`);
  }
  const material = source.clone(name);
  if (!PLAIN.has(source.name)) {
    // Tekstury są wspólne, więc kolejne materiały nie zajmują pamięci karty.
    material.albedoTexture = shell.albedoTexture;
    material.metallicTexture = shell.metallicTexture;
    material.useRoughnessFromMetallicTextureGreen = shell.useRoughnessFromMetallicTextureGreen;
    material.useRoughnessFromMetallicTextureAlpha = shell.useRoughnessFromMetallicTextureAlpha;
    material.useMetallnessFromMetallicTextureBlue = shell.useMetallnessFromMetallicTextureBlue;
    material.metallic = shell.metallic;
    material.roughness = shell.roughness;
    material.bumpTexture = shell.bumpTexture;
    material.invertNormalMapX = shell.invertNormalMapX;
    material.invertNormalMapY = shell.invertNormalMapY;
    material.ambientTexture = shell.ambientTexture;
    material.useAmbientInGrayScale = shell.useAmbientInGrayScale;
    material.emissiveTexture = shell.emissiveTexture;
    material.emissiveColor = shell.emissiveColor.clone();
  }
  return material;
}

/** Siatki widoczne w grze, czyli bez brył kolizji. */
export function visibleMeshes(container: AssetContainer): AbstractMesh[] {
  return container.meshes.filter(
    (mesh) => mesh.getTotalVertices() > 0 && mesh.material?.name !== 'Collision',
  );
}
