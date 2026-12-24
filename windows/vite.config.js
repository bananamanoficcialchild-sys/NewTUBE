import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  root: path.resolve(__dirname, 'src/renderer'),
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    assetsInlineLimit: 4096
  },
  publicDir: path.resolve(__dirname, 'assets'),
  server: {
    port: 5173,
    strictPort: true
  }
});
