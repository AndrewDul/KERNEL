import type { TextKey } from '../../i18n/index.js';
import { MEMORY_COUNT } from './arc.js';

/** Wiersz raportu o ciele Pixa i miejsce na sylwetce, które wtedy się podświetla. */
export interface ScanRow {
  name: TextKey;
  state: TextKey;
  tone: 'good' | 'odd' | 'empty';
  zone: 'head' | 'chest' | 'core' | 'legs' | 'tail' | 'memory';
}

/** Kolejność z raportu gabinetu. Raport opisuje stan i nie mówi, skąd on się wziął. */
export const SCAN_ROWS: readonly ScanRow[] = [
  { name: 'scan.cpu', state: 'scan.ok', tone: 'good', zone: 'head' },
  { name: 'scan.ram', state: 'scan.okF', tone: 'good', zone: 'chest' },
  { name: 'scan.power', state: 'scan.ok', tone: 'good', zone: 'core' },
  { name: 'scan.motion', state: 'scan.ok', tone: 'good', zone: 'legs' },
  { name: 'scan.port', state: 'scan.unknown', tone: 'odd', zone: 'tail' },
  { name: 'scan.memory', state: 'scan.none', tone: 'empty', zone: 'memory' },
];

/** Numery gniazd pamięci, zawsze dwucyfrowe: 01, 02… */
export const SOCKETS: readonly string[] = Array.from({ length: MEMORY_COUNT }, (_, index) =>
  String(index + 1).padStart(2, '0'),
);
