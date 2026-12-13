import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';

function buildCommit() {
  const supplied = process.env.APP_COMMIT;
  if (supplied) {
    if (!/^[a-f0-9]{40}$/.test(supplied)) throw new Error('APP_COMMIT must be a full Git commit SHA');
    return supplied;
  }
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
  }).trim();
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    'import.meta.env.VITE_APP_COMMIT': JSON.stringify(buildCommit()),
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/config.json': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    sourcemap: false,
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
    reportCompressedSize: true,
    chunkSizeWarningLimit: 500,
  },
});
