/// <reference types="node" />
/**
 * Kopiuje do gry modele misji drukarki, które zbudował tools/questModels/build.py:
 *
 *   node tools/importQuest.ts <katalog wyników>
 *
 * Trafiają obok drukarki, bo korzystają z tego samego atlasu. Po tools/importTheBin.ts trzeba
 * uruchomić ten plik jeszcze raz, bo tamten zapisuje spis rozmiarów od nowa.
 *
 */
import { copyFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MODELS = ['Quest_Sheet', 'Quest_Pendrive', 'Quest_SSD', 'Quest_Cell', 'Quest_Case'];
const FOLDER = 'the-bin/quality-lab';

const [source] = process.argv.slice(2);
if (source === undefined) {
  throw new Error('Podaj katalog wyników z tools/questModels/build.py.');
}
const target = path.join(import.meta.dirname, '../public/assets/models', FOLDER);
const list = path.join(import.meta.dirname, '../src/game/theBinFiles.json');
const sizes = JSON.parse(readFileSync(list, 'utf8')) as Record<string, number>;
const files = [
  ...MODELS.flatMap((model) =>
    ['LOD0', 'LOD1', 'LOD2'].map((level) => [`${model}_${level}.glb`, `${model}_${level}.glb`]),
  ),
  ['print.webp', 'textures/Print.webp'],
] as const;
for (const [from = '', to = ''] of files) {
  const file = path.join(target, to);
  copyFileSync(path.join(source, 'game', from), file);
  sizes[`${FOLDER}/${to}`] = Math.ceil(statSync(file).size / 1e4) / 100;
}
writeFileSync(list, `${JSON.stringify(sizes, null, 2)}\n`);
