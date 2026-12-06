import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5280, host: true },
  preview: { port: 5281 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    assetsInlineLimit: 0,
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
