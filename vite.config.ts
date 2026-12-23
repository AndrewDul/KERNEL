import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Tu trafiają wyniki przysłane z telefonu. */
const REPORTS = 'incoming/Graphics_Overhaul/08_Mobile_Benchmarks';
const REPORT_LIMIT = 1_000_000;

/** Zapisuje na komputerze raport, który studio graficzne wysyła po pomiarze. Tylko w `npm run bench`. */
function reportReceiver(): Plugin {
  return {
    name: 'raporty-z-pomiarow',
    configurePreviewServer: ({ middlewares }) => {
      middlewares.use('/KERNEL/pomiar', (request, response) => {
        const parts: Buffer[] = [];
        let size = 0;
        request.on('data', (part: Buffer) => {
          size += part.length;
          if (size > REPORT_LIMIT) {
            request.destroy();
            return;
          }
          parts.push(part);
        });
        request.on('end', () => {
          const save = async (): Promise<void> => {
            const report: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'));
            await mkdir(REPORTS, { recursive: true });
            const name = `pomiar-${new Date().toISOString().replaceAll(':', '-').slice(0, 19)}.json`;
            await writeFile(join(REPORTS, name), JSON.stringify(report, null, 1));
            response.end(name);
          };
          save().catch(() => {
            response.statusCode = 400;
            response.end();
          });
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isBench = mode === 'bench';
  return {
    // GitHub Pages udostępnia projekt z podścieżki /KERNEL/.
    base: '/KERNEL/',
    plugins: isBench ? [reportReceiver()] : [],
    server: { port: 5173, strictPort: true },
    preview: { port: isBench ? 5180 : 4173, strictPort: true },
    // Wersja pomiarowa ma w sobie studio graficzne, więc nie może nadpisać wersji dla graczy.
    build: { target: 'es2022', outDir: isBench ? 'dist-bench' : 'dist' },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
    },
  };
});
