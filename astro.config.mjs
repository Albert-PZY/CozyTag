import { defineConfig } from 'astro/config';

// CozyTag —— 纯静态、零运行时框架、单文件可分发
export default defineConfig({
  output: 'static',
  compressHTML: true,
  devToolbar: { enabled: false },
  build: {
    // 全部样式内联进 HTML，配合 scripts/bundle-single-file.mjs 产出单文件版本
    inlineStylesheets: 'always',
    assets: 'assets',
  },
  vite: {
    build: {
      target: 'es2022',
      cssTarget: 'es2022',
      assetsInlineLimit: 40960,
      minify: 'esbuild',
      rollupOptions: {
        output: {
          // 全部模块打进单个 chunk，配合 bundle-single-file.mjs 产出自包含 HTML
          manualChunks: () => 'cozytag',
          entryFileNames: 'assets/cozytag.[hash].js',
          chunkFileNames: 'assets/cozytag.[hash].js',
        },
      },
    },
    css: {
      preprocessorOptions: {
        scss: { api: 'modern-compiler' },
      },
    },
  },
});
