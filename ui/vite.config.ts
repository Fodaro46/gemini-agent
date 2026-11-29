import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
        ws: true,
      },
      '/login': 'http://127.0.0.1:8765',
      '/logout': 'http://127.0.0.1:8765',
      '/entra': 'http://127.0.0.1:8765',
      '/icona.svg': 'http://127.0.0.1:8765',
      '/manifest.json': 'http://127.0.0.1:8765',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
