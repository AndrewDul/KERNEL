import { expect, it } from 'vitest';
import { describeError } from '../src/status.js';

it('pokazuje treść błędu', () => {
  expect(describeError(new Error('WebGL not supported'))).toBe('WebGL not supported');
  expect(describeError('tekst')).toBe('tekst');
  expect(describeError(new Error(''))).toBe('Nieznany błąd');
});
