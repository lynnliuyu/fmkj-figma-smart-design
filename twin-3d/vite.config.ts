import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const SHARED_FONT_PREFIX = '/fonts/harmonyos-sans-sc/';
const SHARED_FONT_DIR = path.resolve(__dirname, '../public/fonts/harmonyos-sans-sc');
const SHARED_BLENDER_PACK_PREFIX = '/models/blender-pack/';
const SHARED_BLENDER_PACK_DIR = path.resolve(__dirname, '../public/models/blender-pack');

function serveSharedStaticDir(
  name: string,
  prefix: string,
  dir: string,
  fileRe: RegExp,
  contentType: string,
): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    if (!rawUrl.startsWith(prefix)) {
      next();
      return;
    }
    const relName = rawUrl.slice(prefix.length);
    if (!fileRe.test(relName)) {
      next();
      return;
    }
    const rootDir = path.resolve(dir);
    const target = path.resolve(rootDir, relName);
    if (!target.startsWith(`${rootDir}${path.sep}`) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      next();
      return;
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(target).pipe(res);
  };

  return {
    name,
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/**
 * Vite dev / preview 中间件：
 * 1. 将同源 `/fonts/harmonyos-sans-sc/*.woff2` 映射至主仓 `public/fonts/harmonyos-sans-sc/`，免复制 14MB 字体进 twin-3d/public/；
 * 2. 将同源 `/models/blender-pack/*.glb` 映射至主仓 `public/models/blender-pack/`，按需外置加载 19 款精模，严守 `public/twin-3d <= 8.0 MiB`。
 */
export default defineConfig({
  base: './',
  plugins: [
    react(),
    serveSharedStaticDir('serve-shared-harmonyos-fonts', SHARED_FONT_PREFIX, SHARED_FONT_DIR, /^[A-Za-z0-9_.-]+\.woff2$/, 'font/woff2'),
    serveSharedStaticDir('serve-shared-blender-pack-glbs', SHARED_BLENDER_PACK_PREFIX, SHARED_BLENDER_PACK_DIR, /^[a-z0-9_]+\.glb$/, 'model/gltf-binary'),
  ],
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
