import { defineConfig } from 'vite';

// 0.0.0.0 + strictPort: binds the Arena live-preview proxy host on :4173.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true, // accept the Arena preview proxy host (*.e2b.app)
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
});
