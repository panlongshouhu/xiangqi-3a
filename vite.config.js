import { defineConfig } from 'vite';

// 相对 base：既能在本地根路径运行，也能部署到 GitHub Pages 的项目子路径
export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 1000,
  },
});
