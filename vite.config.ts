import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths: the game is served from a sub-path on the web
  // preview, from an intercepted https:// origin inside the Android WebView,
  // and straight off the filesystem if someone opens index.html directly.
  base: './',
  server: { host: true },
  build: {
    // ES2017 + a classic IIFE bundle so the game also runs from file:// and on
    // old Android WebViews. An ES-module build refuses to load over file://,
    // which looks exactly like a black screen.
    target: 'es2017',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    modulePreload: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
})
