import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Client lives in client/, builds to www/ (served by server/main.ts). No CDNs, no telemetry.
export default defineConfig({
  root: 'client',
  publicDir: 'public',
  plugins: [preact()],
  build: { outDir: '../www', emptyOutDir: true, target: 'safari15', sourcemap: false },
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true } } },
});
