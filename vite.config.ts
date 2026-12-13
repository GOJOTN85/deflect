import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths: the game is served from a sub-path on the web
  // preview and from an intercepted https:// origin inside the Android WebView.
  base: './',
  server: { host: true },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
})
