import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en.js';
import { pl } from '../src/i18n/pl.js';

/** Dawne nazwy robocze ze wszystkimi odmianami. Liczebniki „szóstka” i „six” pisane małą literą są w porządku. */
const OLD = /(?<!\p{L})(?:M[óÓ][lL](?:a|owi|em|u|e|A|OWI|EM|U|E)?|Mol(?=['’ .,!?]|$)|Moth|Szóst(?:ka|ki|ce|kę|ką)|SZÓSTK[AI]|Six(?=['’]s))(?!\p{L})/u;

describe('oficjalne imiona', () => {
  it.each([['polski', pl], ['angielski', en]] as const)('język %s: nie ma dawnych nazw roboczych', (_, texts) => {
    expect(Object.entries(texts).filter(([, text]) => OLD.test(text))).toEqual([]);
  });

  it('Patch i Hex mają te same imiona w obu językach', () => {
    for (const texts of [pl, en]) {
      expect(texts['name.mol']).toBe('Patch');
      expect(texts['sp.mol']).toBe('PATCH');
      expect(texts['name.merchant']).toBe('Hex');
      expect(texts['sp.merchant']).toBe('HEX');
    }
    expect(pl['map.shop']).toBe('Sklep Hex');
    expect(pl['obj.talkMol']).toBe('Porozmawiaj z Patchem');
    expect(en['map.home']).toBe('Patch’s cave');
  });

  it('pliki z tekstami nie mają dawnych imion także poza słownikami', () => {
    for (const name of readdirSync('src/i18n')) {
      const lines = readFileSync(`src/i18n/${name}`, 'utf8').split('\n');
      expect(lines.filter((line) => /M[óÓ][lL]|Szóst(?!a\b)|SZÓST/u.test(line))).toEqual([]);
    }
  });

  it('identyfikatory zapisów zostają stare, więc wcześniejszy postęp się wczytuje', () => {
    expect(readFileSync('src/game/village/life/boatState.ts', 'utf8')).toContain("'mol'");
  });
});
