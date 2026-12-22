import { readFileSync } from 'node:fs';
import type { ScrapZone } from '../src/game/scrap/zones.js';

/** Strefy stert z tego samego pliku, z którego korzysta gra. */
export const ZONES = JSON.parse(
  readFileSync(new URL('../public/assets/models/the-bin/zones.json', import.meta.url), 'utf8'),
) as ScrapZone[];
