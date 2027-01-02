import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build as esbuild } from 'esbuild';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const rootDir = import.meta.dirname;
  const env = loadEnv(mode, rootDir, 'VITE_');
  const extensionEnv = {
    VITE_WEB_APP_URL: env.VITE_WEB_APP_URL ?? '',
    VITE_API_BASE_URL: env.VITE_API_BASE_URL ?? '',
  };

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
      // Bundles Chrome Extension MV3 scripts (service worker, content script, MAIN world guard)
      // and copies manifest.json into dist/ so dist/ can be loaded unpacked directly.
      {
        name: 'bundle-chrome-extension-mv3',
        apply: 'build',
        async closeBundle(error?: Error): Promise<void> {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const manifestSrc = path.resolve(rootDir, 'manifest.json');
          if (fs.existsSync(manifestSrc) && fs.existsSync(distDir)) {
            fs.copyFileSync(manifestSrc, path.join(distDir, 'manifest.json'));
          }
          const offscreenHtmlSrc = path.resolve(rootDir, 'src/offscreen/offscreen.html');
          if (fs.existsSync(offscreenHtmlSrc) && fs.existsSync(distDir)) {
            fs.copyFileSync(offscreenHtmlSrc, path.join(distDir, 'offscreen.html'));
          }

          await Promise.all([
            esbuild({
              entryPoints: [path.resolve(rootDir, 'src/background/background.ts')],
              outfile: path.join(distDir, 'background.js'),
              bundle: true,
              format: 'esm',
              target: 'es2022',
              platform: 'browser',
              minify: true,
              define: {
                'import.meta.env': JSON.stringify(extensionEnv),
              },
            }),
            esbuild({
              entryPoints: [path.resolve(rootDir, 'src/content/content.ts')],
              outfile: path.join(distDir, 'content.js'),
              bundle: true,
              format: 'iife',
              target: 'es2022',
              platform: 'browser',
              minify: true,
              define: {
                'import.meta': JSON.stringify({ env: extensionEnv }),
              },
            }),
            esbuild({
              entryPoints: [path.resolve(rootDir, 'src/content/pageGuard.ts')],
              outfile: path.join(distDir, 'pageGuard.js'),
              bundle: true,
              format: 'iife',
              target: 'es2022',
              platform: 'browser',
              minify: true,
              define: {
                'import.meta': JSON.stringify({ env: extensionEnv }),
              },
            }),
            esbuild({
              entryPoints: [path.resolve(rootDir, 'src/offscreen/offscreen.ts')],
              outfile: path.join(distDir, 'offscreen.js'),
              bundle: true,
              format: 'iife',
              target: 'es2022',
              platform: 'browser',
              minify: true,
            }),
          ]);
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(rootDir, 'index.html'),
          popup: path.resolve(rootDir, 'src/popup/popup.html'),
          sidepanel: path.resolve(rootDir, 'src/sidepanel/sidepanel.html'),
          warning: path.resolve(rootDir, 'src/warning/warning.html'),
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
