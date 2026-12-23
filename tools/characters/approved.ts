/// <reference types="node" />
/**
 * Pilnuje, żeby zatwierdzone postacie i ich obrazy zostały takie, jakie zatwierdzono:
 *
 *   node tools/characters/approved.ts          # sprawdza sumy kontrolne
 *   node tools/characters/approved.ts zapisz   # nowy spis, tylko po decyzji reżysera artystycznego
 *
 * Spis leży w docs/art/approved-characters.json. Ścieżki `zrodla:` prowadzą do folderu
 * KERNEL_3D_zrodla obok repozytorium, którego Git nie obejmuje.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../..');
const SOURCES = path.join(ROOT, '../KERNEL_3D_zrodla/postacie');
const LIST = path.join(ROOT, 'docs/art/approved-characters.json');
const MODELS = ['Echo', 'Merchant', 'Innkeeper'];

interface Approved {
  zatwierdzono: string;
  pliki: Record<string, string>;
}

const locate = (name: string): string =>
  name.startsWith('zrodla:') ? path.join(SOURCES, name.slice(7)) : path.join(ROOT, name);
const list = (name: string): string[] =>
  readdirSync(locate(name))
    .sort()
    .map((file) => `${name.endsWith(':') ? name : `${name}/`}${file}`);
const sum = (name: string): string =>
  createHash('sha256').update(readFileSync(locate(name))).digest('hex');

if (process.argv[2] === 'zapisz') {
  const files = [
    'public/assets/models/Pix.glb',
    ...list('public/assets/models/characters'),
    ...list('docs/art/references'),
    ...MODELS.map((model) => `zrodla:${model}.blend`),
    ...MODELS.flatMap((model) => list(`zrodla:tekstury/${model}`)),
    ...list('zrodla:rendery'),
  ];
  const approved: Approved = {
    zatwierdzono: new Date().toISOString().slice(0, 10),
    pliki: Object.fromEntries(files.map((file) => [file, sum(file)])),
  };
  writeFileSync(LIST, `${JSON.stringify(approved, null, 2)}\n`);
  console.log('Zapisano', files.length, 'plików');
} else {
  const { pliki } = JSON.parse(readFileSync(LIST, 'utf8')) as Approved;
  const names = Object.keys(pliki);
  const missing = names.filter((name) => !existsSync(locate(name)));
  const changed = names.filter(
    (name) => !missing.includes(name) && sum(name) !== pliki[name],
  );
  for (const name of missing) {
    console.log('brak     ', name);
  }
  for (const name of changed) {
    console.log('zmieniony', name);
  }
  console.log(
    `${String(names.length - missing.length - changed.length)} z ${String(names.length)} plików bez zmian`,
  );
  process.exitCode = missing.length + changed.length > 0 ? 1 : 0;
}
