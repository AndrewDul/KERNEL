/// <reference types="node" />
/**
 * Kopiuje do gry modele stert i urządzeń z dwóch paczek. Uruchamia się je ręcznie:
 *
 *   node tools/importTheBin.ts <katalog KERNEL_The_Bin_Assets> <katalog KERNEL_The_Bin_Quality_Lab>
 *
 * Atlasy obu paczek mają te same nazwy, ale inną zawartość i inne UV. Dlatego każda paczka
 * ma własny katalog, a pliki GLB i `textures/` obok nich zostają bez żadnych zmian.
 */
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LEVELS = ['LOD0', 'LOD1', 'LOD2'];
const TEXTURES = ['BaseColor', 'ORM', 'Normal', 'Emissive'].flatMap((name) => [
  `${name}2048.png`,
  `${name}1024.png`,
]);
/** Zatwierdzone wersje B. Ich odpowiedników z pierwszej paczki gra nie używa. */
const QUALITY_LAB = ['S_Disc_A', 'NPC_Printer', 'Vending'];
const ASSETS = [
  ...['S_Disc_B', 'S_Chips_A', 'S_Chips_B', 'S_Wedge_A', 'S_Wedge_B', 'M_Bar_A', 'M_Bar_B'],
  ...['M_Drop_A', 'M_Drop_B', 'M_Elbow_A', 'M_Elbow_B', 'L_Fork_A', 'L_Fork_B'],
  ...['NPC_Calculator', 'CRT_99', 'CRT_404', 'CRT_Update', 'LCD_Broken', 'Chip'],
];

interface Placement {
  zones: {
    id: string;
    origin: number[];
    instances: { id: string; model: string }[];
    colliders: unknown[];
  }[];
}

const [assets, qualityLab] = process.argv.slice(2);
if (assets === undefined || qualityLab === undefined) {
  throw new Error('Podaj katalogi obu rozpakowanych paczek.');
}
const target = path.join(import.meta.dirname, '../public/assets/models/the-bin');

function copy(source: string, folder: string, models: readonly string[]): void {
  mkdirSync(path.join(target, folder, 'textures'), { recursive: true });
  const files = [
    ...models.flatMap((model) => LEVELS.map((level) => `${model}_${level}.glb`)),
    ...TEXTURES.map((file) => `textures/${file}`),
  ];
  for (const file of files) {
    copyFileSync(path.join(source, 'game', file), path.join(target, folder, file));
  }
}
copy(assets, 'assets', ASSETS);
copy(qualityLab, 'quality-lab', QUALITY_LAB);

// Miejsca urządzeń z paczki były propozycją. Obowiązują te z src/game/devices/devices.config.ts.
const { zones } = JSON.parse(
  readFileSync(path.join(assets, 'data/placement.json'), 'utf8'),
) as Placement;
writeFileSync(
  path.join(target, 'zones.json'),
  `${JSON.stringify(
    zones.map(({ id, origin, instances, colliders }) => ({ id, origin, instances, colliders })),
  )}\n`,
);

/** Rozmiary w MB trafiają do kodu gry, bo pasek postępu musi je znać przed pobraniem. */
const sizes = Object.fromEntries(
  (
    [
      ['assets', ASSETS],
      ['quality-lab', QUALITY_LAB],
    ] as const
  ).flatMap(([folder, models]) =>
    [
      ...models.flatMap((model) => LEVELS.map((level) => `${model}_${level}.glb`)),
      ...TEXTURES.map((file) => `textures/${file}`),
    ].map((file) => {
      const { size } = statSync(path.join(target, folder, file));
      return [`the-bin/${folder}/${file}`, Math.ceil(size / 1e4) / 100];
    }),
  ),
);
writeFileSync(
  path.join(import.meta.dirname, '../src/game/theBinFiles.json'),
  `${JSON.stringify(sizes, null, 2)}\n`,
);
