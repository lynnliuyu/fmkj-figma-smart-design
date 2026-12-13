import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const SHARED_FONT_PREFIX = '/fonts/harmonyos-sans-sc/';
const SHARED_FONT_DIR = path.resolve(__dirname, '../public/fonts/harmonyos-sans-sc');

/**
 * Vite dev / preview 中间件：将同源 `/fonts/harmonyos-sans-sc/*.woff2`
 * 直接映射至主仓 `public/fonts/harmonyos-sans-sc/`，无需复制 14MB 字体进 twin-3d/public/。
 * 生产部署（Next.js 静态托管 `/twin-3d/`）同样走同源 `/fonts/harmonyos-sans-sc/`。
 */
function serveSharedHarmonyFonts(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    if (!rawUrl.startsWith(SHARED_FONT_PREFIX)) {
      next();
      return;
    }
    const relName = rawUrl.slice(SHARED_FONT_PREFIX.length);
    if (!/^[A-Za-z0-9_.-]+\.woff2$/.test(relName)) {
      next();
      return;
    }
    const target = path.join(SHARED_FONT_DIR, relName);
    if (!fs.existsSync(target)) {
      next();
      return;
    }
    res.setHeader('Content-Type', 'font/woff2');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(target).pipe(res);
  };

  return {
    name: 'serve-shared-harmonyos-fonts',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), serveSharedHarmonyFonts()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          return undefined;
        },
      },
    },
  },
});
