import { describe, expect, it } from 'vitest';
import { tilePages } from '../src/ui/tilePages.js';

const space = { width: 300, gap: 10, lines: 2, more: 40 };

describe('strony kafelków', () => {
  it('kafelki, które się mieszczą, są na jednej stronie', () => {
    expect(tilePages([], space)).toEqual([[]]);
    expect(tilePages([90, 90, 90, 90, 90, 90], space)).toEqual([[0, 1, 2, 3, 4, 5]]);
  });

  it('nadmiar trafia na następne strony i żaden kafelek nie ginie', () => {
    const pages = tilePages(Array.from({ length: 11 }, () => 90), space);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat()).toEqual(Array.from({ length: 11 }, (_, index) => index));
  });

  it('kafelek szerszy niż miejsce też ma swoją stronę', () => {
    expect(tilePages([500, 500, 500], space)).toEqual([[0], [1], [2]]);
  });
});
