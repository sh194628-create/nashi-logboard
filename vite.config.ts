import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function readDisplayVersion(): string {
  try {
    const src = fs.readFileSync('src/config/version.ts', 'utf8');
    const m = src.match(/SYSTEM_VERSION\s*=\s*'(\d+\.\d+\.\d+)'/);
    if (m) return `v${m[1]}`;
  } catch {
    // ignore
  }
  return 'v3.0.0';
}

function emitBuildMetaPlugin(buildId: string): Plugin {
  const version = readDisplayVersion();
  const payload = JSON.stringify({
    version,
    buildId,
    builtAt: new Date().toISOString(),
  });
  return {
    name: 'nashi-emit-build-meta',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-meta.json',
        source: payload,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const basePath = process.env.VITE_BASE_PATH || (mode === 'production' ? './' : '/');
  const buildId =
    mode === 'production'
      ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      : 'dev';

  return {
    base: basePath,
    publicDir: 'public',
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [emitBuildMetaPlugin(buildId)],
    esbuild: {
      // Three.js (MIT License) 等の @license コメントをバンドル末尾に保持
      legalComments: 'eof',
    },
    build: {
      outDir: 'dist',
      assetsInlineLimit: 0, // ロゴ画像等のインライン化・加工を防止
      sourcemap: false,
      target: ['es2020', 'safari15'],
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          steampunk: path.resolve(__dirname, 'steampunk-pixel-automaton.html'),
        },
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
