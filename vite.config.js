import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

let commit = '';
try {
  commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
} catch {
  commit = '';
}

const builtAt = new Date();
const stamp = builtAt.toLocaleString('it-IT', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const buildInfo = `${builtAt.toLocaleString('it-IT', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
 })}${commit ? ` · commit ${commit}` : ''}`;

export default defineConfig({
  base: './',
  // La build finisce in docs/ così GitHub Pages può pubblicarla da main → /docs.
  build: {
    outDir: 'docs',
  },
  define: {
    __APP_VERSION__: JSON.stringify(`${pkg.version} · ${stamp}`),
    __APP_BUILT__: JSON.stringify(buildInfo),
  },
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
  },
});
