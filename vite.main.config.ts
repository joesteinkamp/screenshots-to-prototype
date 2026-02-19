import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    // Some ESM-only packages need special handling in the main process
    conditions: ['node'],
  },
  build: {
    rollupOptions: {
      external: ['electron', 'electron-store'],
    },
  },
});
