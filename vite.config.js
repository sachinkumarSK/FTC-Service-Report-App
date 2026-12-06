import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { headersFile } from './api/headers.js';

// Writes dist/_headers: Cloudflare serves the app's files with these security headers.
const securityHeaders = () => ({
  name: 'security-headers',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile() });
  },
});

export default defineConfig({
  plugins: [react(), securityHeaders()],
  base: './',
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:3200' },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 }, // the PDF part (fonts) loads only when a PDF is made
});
