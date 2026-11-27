import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Version de l'application (package.json) : affichée sur l'écran de démarrage, y compris en mode navigateur.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:5174' } },
  build: { outDir: 'dist', emptyOutDir: true },
});
