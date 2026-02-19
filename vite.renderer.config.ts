import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/renderer',
  resolve: {
    alias: {
      '@': '/src/renderer',
      '@shared': '/src/shared',
    },
  },
});
