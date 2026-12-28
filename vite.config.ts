import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build as esbuild } from 'esbuild';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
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
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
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
          const distDir = path.resolve(__dirname, 'dist');
          const manifestSrc = path.resolve(__dirname, 'manifest.json');
          if (fs.existsSync(manifestSrc) && fs.existsSync(distDir)) {
            fs.copyFileSync(manifestSrc, path.join(distDir, 'manifest.json'));
          }

          await Promise.all([
            esbuild({
              entryPoints: [path.resolve(__dirname, 'src/background/background.ts')],
              outfile: path.join(distDir, 'background.js'),
              bundle: true,
              format: 'esm',
              target: 'es2022',
              platform: 'browser',
              minify: true,
            }),
            esbuild({
              entryPoints: [path.resolve(__dirname, 'src/content/content.ts')],
              outfile: path.join(distDir, 'content.js'),
              bundle: true,
              format: 'iife',
              target: 'es2022',
              platform: 'browser',
              minify: true,
            }),
            esbuild({
              entryPoints: [path.resolve(__dirname, 'src/content/pageGuard.ts')],
              outfile: path.join(distDir, 'pageGuard.js'),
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
          main: path.resolve(__dirname, 'index.html'),
          popup: path.resolve(__dirname, 'src/popup/popup.html'),
          warning: path.resolve(__dirname, 'src/warning/warning.html'),
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
