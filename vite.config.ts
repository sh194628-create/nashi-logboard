import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const basePath = process.env.VITE_BASE_PATH || (mode === 'production' ? './' : '/');
  return {
    base: basePath,
    publicDir: 'public',
    esbuild: {
      // Three.js (MIT License) 等の @license コメントをバンドル末尾に保持
      legalComments: 'eof',
    },
    build: {
      outDir: 'dist',
      assetsInlineLimit: 0, // ロゴ画像等のインライン化・加工を防止
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        output: {
          banner(chunk) {
            if (chunk.name === 'vendor-three') {
              return '/*! three@0.173.0 | MIT License | Copyright (c) 2010-2025 three.js authors | See THIRD-PARTY-NOTICES.txt */';
            }
            return '';
          },
          manualChunks(id) {
            // Three.js は Slope:梨 Edition 起動時のみ遅延ロードされる専用チャンクへ分離
            if (id.includes('node_modules/three') || id.includes('node_modules\\three')) {
              return 'vendor-three';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
  };
});
