/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// `base: './'` keeps every asset URL relative so the build works from any
// GitHub Pages sub-path (e.g. https://tinymana.github.io/Capycafe/).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 15000,
  },
});
