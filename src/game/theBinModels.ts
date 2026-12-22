import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { DeviceModel } from './devices/devices.config.js';
import { parseModel, shareTextures, type ModelFile } from './files.js';
import { shapeOnly } from './glb.js';
import type { Quality, ScrapLevel } from './quality.js';
import { SCRAP_MODELS, type ScrapModel } from './scrap/scrapModels.js';

/** Rzeczy z misji drukarki. Zbudowane w tools/questModels z atlasem paczki Quality Lab. */
const QUEST_MODELS = [
  ...(['Quest_Sheet', 'Quest_Pendrive', 'Quest_SSD', 'Quest_Cell', 'Quest_Case'] as const),
] as const;
export type QuestModel = (typeof QUEST_MODELS)[number];
export type TheBinModel = ScrapModel | DeviceModel | QuestModel | 'Chip';
/** Zestaw tekstur. Oba mają te same nazwy plików, ale inną zawartość i inne UV. */
export type Atlas = 'assets' | 'quality-lab';

/** Zatwierdzone wersje B z paczki KERNEL_The_Bin_Quality_Lab. Reszta jest z paczki Assets. */
const QUALITY_LAB: ReadonlySet<TheBinModel> = new Set<TheBinModel>([
  ...['S_Disc_A', 'NPC_Printer', 'Vending'] as const,
  ...QUEST_MODELS,
]);
const MODELS: readonly TheBinModel[] = [
  ...SCRAP_MODELS,
  ...(['NPC_Printer', 'NPC_Calculator', 'Vending'] as const),
  ...(['CRT_99', 'CRT_404', 'CRT_Update', 'LCD_Broken', 'Chip'] as const),
  ...QUEST_MODELS,
];
/** Materiały bez tekstur. Pozostałe korzystają ze wspólnego atlasu. */
const PLAIN = new Set(['Signal', 'Collision', 'Tint', 'Glass', 'Screen', 'Print']);
/** Kartki i etykiety mają własny obraz, wspólny dla wszystkich jakości. */
const PRINT: ModelFile = 'the-bin/quality-lab/textures/Print.webp';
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
    PRINT,
  ];
}

/** Kształty stert i urządzeń oraz dwa materiały ze wspólnymi teksturami. */
export interface TheBinModels {
  /** Warianty od najdokładniejszego. Ich materiały nie mają tekstur. */
  shapes: ReadonlyMap<TheBinModel, readonly AssetContainer[]>;
  shells: Readonly<Record<Atlas, PBRMaterial>>;
  /** Obraz materiału Print. */
  print: Texture;
}

export async function parseTheBin(
  scene: Scene,
  { scrap }: Quality,
  bytesOf: (file: ModelFile) => Promise<ArrayBuffer>,
): Promise<TheBinModels> {
  const loadShell = async (atlas: Atlas): Promise<PBRMaterial> => {
    const file = fileOf(CARRIERS[atlas], scrap[0] ?? 'LOD2');
    const container = await parseModel(new Uint8Array(await bytesOf(file)), scene, file);
    const shell = container.materials.find(({ name }) => name === 'Shell');
    if (!(shell instanceof PBRMaterial)) {
      throw new Error(`Plik ${file} nie ma materiału Shell.`);
    }
    return shell;
  };
  const loadPrint = async (): Promise<Texture> => {
    const url = URL.createObjectURL(new Blob([await bytesOf(PRINT)], { type: 'image/webp' }));
    return new Promise((resolve, reject) => {
      const texture = new Texture(url, scene, {
        invertY: false,
        onLoad: () => {
          URL.revokeObjectURL(url);
          resolve(texture);
        },
        onError: () => {
          reject(new Error(`Nie można wczytać ${PRINT}.`));
        },
      });
      texture.name = 'Print';
      texture.anisotropicFilteringLevel = 8;
    });
  };
  const [assets, lab, print, shapes] = await Promise.all([
    loadShell('assets'),
    loadShell('quality-lab'),
    loadPrint(),
    Promise.all(
      MODELS.map(async (model) => {
        const levels = await Promise.all(
          scrap.map(async (level) =>
            parseModel(shapeOnly(await bytesOf(fileOf(model, level)), true), scene),
          ),
        );
        return [model, levels] as const;
      }),
    ),
  ]);
  return { shapes: new Map(shapes), shells: { assets, 'quality-lab': lab }, print };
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
    shareTextures(shell, material);
  }
  return material;
}

/** Siatki widoczne w grze, czyli bez brył kolizji. */
export function visibleMeshes(container: AssetContainer): AbstractMesh[] {
  return container.meshes.filter(
    (mesh) => mesh.getTotalVertices() > 0 && mesh.material?.name !== 'Collision',
  );
}
