import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    manifest: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three') && !id.includes('/examples/')) {
            return 'engine-three';
          }
          if (id.includes('node_modules/colyseus.js')) {
            return 'net-colyseus';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'ui-react';
          }
          if (id.includes('node_modules/zustand') || id.includes('node_modules/idb')) {
            return 'core-state';
          }
          return undefined;
        },
      },
    },
  },
});
