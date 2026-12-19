import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { computeBuildMeta, createBuildMetaAndSwPlugin } from './src/vendor/web-game-kit/vite-build-meta';

const ROOT_DIR = __dirname;
const INITIAL_META = computeBuildMeta(ROOT_DIR);

export default defineConfig({
  plugins: [
    react(),
    createBuildMetaAndSwPlugin({
      rootDir: ROOT_DIR,
      initialMeta: INITIAL_META,
      pluginName: 'overcontrol-build-meta',
    }) as PluginOption,
  ],
  resolve: {
    dedupe: ['three'],
  },
  define: {
    __OVERCONTROL_BUILD_HASH__: JSON.stringify(INITIAL_META.buildHash),
  },
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    sourcemap: false,
    // Three.js 0.172 的独立渲染包约 548 kB，保留接近实际产物的体积告警线。
    chunkSizeWarningLimit: 560,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/src\/(engine|campaign|content|storage)\//.test(id)) return 'game-core';
          if (id.includes('/node_modules/three/')) return 'three-vendor';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor';
        },
      },
    },
  },
});
