import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  // La build finisce in docs/ così GitHub Pages può pubblicarla da main → /docs.
  build: {
    outDir: 'docs',
  },
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
  },
});
