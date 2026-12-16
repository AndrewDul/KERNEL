import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages udostępnia projekt z podścieżki /KERNEL/.
  base: '/KERNEL/',
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
