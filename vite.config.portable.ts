import { defineConfig } from 'vite'

/**
 * Portable build — used for the Android APK and the downloadable ZIP.
 *
 * The preview runtime builds with `--base=/p/<projectId>/`, which is correct for
 * the hosted preview but produces absolute URLs that 404 inside a WebView or on
 * a filesystem. This config emits a self-contained, relative-path, non-module
 * bundle that runs from anywhere: an https:// WebView origin, a static host, or
 * a plain file:// double-click.
 */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-portable',
    emptyOutDir: true,
    target: 'es2017',
    assetsInlineLimit: 0,
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/game.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
})
