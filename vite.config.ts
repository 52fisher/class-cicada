import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './', // 相对路径，支持 file:///本地打包（Electron）与任意子目录部署
  plugins: [vue()],
  server: {
    port: 5173,
    open: true,
    // dev 环境代理 /api 到本机 Docker/NAS 服务，方便本地调试跨浏览器同步
    proxy: {
      '/api': { target: 'http://localhost:8080', changeOrigin: true }
    }
  }
})
