export type StartupState = 'starting' | 'ready' | 'error';

export interface EngineReport {
  babylonVersion: string;
  webGLVersion: number;
  gpu: string;
  renderWidth: number;
  renderHeight: number;
  cssWidth: number;
  cssHeight: number;
}

export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim() === '' ? 'Nieznany błąd' : message;
}

export function reportRows(report: EngineReport): [label: string, value: string][] {
  return [
    ['Babylon.js', report.babylonVersion],
    ['API grafiki', `WebGL ${String(report.webGLVersion)}`],
    ['Karta graficzna', report.gpu],
    ['Bufor renderowania', `${String(report.renderWidth)} × ${String(report.renderHeight)} px`],
    ['Rozmiar płótna', `${String(report.cssWidth)} × ${String(report.cssHeight)} px CSS`],
  ];
}
