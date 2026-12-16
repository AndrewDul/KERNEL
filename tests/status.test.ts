import { describe, expect, it } from 'vitest';
import { describeError, reportRows } from '../src/status.js';

describe('status strony kontrolnej', () => {
  it('pokazuje treść błędu', () => {
    expect(describeError(new Error('WebGL not supported'))).toBe('WebGL not supported');
    expect(describeError('tekst')).toBe('tekst');
    expect(describeError(new Error(''))).toBe('Nieznany błąd');
  });

  it('opisuje faktycznie użyte API i rozmiary', () => {
    const rows = new Map(
      reportRows({
        babylonVersion: '1.2.3',
        webGLVersion: 2,
        gpu: 'GPU',
        renderWidth: 1920,
        renderHeight: 1080,
        cssWidth: 960,
        cssHeight: 540,
      }),
    );
    expect(rows.get('API grafiki')).toBe('WebGL 2');
    expect(rows.get('Bufor renderowania')).toBe('1920 × 1080 px');
    expect(rows.get('Rozmiar płótna')).toBe('960 × 540 px CSS');
  });
});
