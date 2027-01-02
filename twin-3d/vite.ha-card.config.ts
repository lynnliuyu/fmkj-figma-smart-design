import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Issue #903: 独立构建 Home Assistant 原生 Lovelace Custom Card (`<eevee-3d-card>`)。
 * 输出单文件自包含 ES 模块 `dist-ha-card/eevee-3d-card.js`，免外部 chunk 与 CSS 依赖，
 * 供 `ha-integration/custom_components/eevee_3d/www/eevee-3d-card.js` 直接注册加载。
 */
export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  publicDir: false,
  build: {
    target: 'es2020',
    outDir: 'dist-ha-card',
    emptyOutDir: true,
    minify: 'esbuild',
    assetsInlineLimit: 128 * 1024,
    chunkSizeWarningLimit: 3000,
    cssCodeSplit: false,
    sourcemap: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'src/ha-card/eevee3dCardElement.ts'),
      preserveEntrySignatures: 'allow-extension',
      output: {
        format: 'es',
        entryFileNames: 'eevee-3d-card.js',
        inlineDynamicImports: true,
      },
    },
  },
});
