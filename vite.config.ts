import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const basePath = process.env.VITE_BASE_PATH || (mode === 'production' ? './' : '/');
  return {
    base: basePath,
    publicDir: 'public',
    build: {
      outDir: 'dist',
      assetsInlineLimit: 0, // ロゴ画像等のインライン化・加工を防止
      sourcemap: false,
      target: 'es2022',
    },
    server: {
      port: 5173,
      strictPort: true,
    },
  };
});
