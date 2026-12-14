import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve('src/renderer'),
  envDir: resolve('.'),
  envPrefix: ['VITE_', 'BB_'],
  define: {
    'import.meta.env.VITE_WEB': JSON.stringify(true)
  },
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src'),
      '@shared': resolve('src/shared')
    }
  },
  plugins: [react()],
  build: {
    outDir: resolve('dist/web'),
    emptyOutDir: true
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3847', changeOrigin: true },
      '/events': { target: 'http://localhost:3847', changeOrigin: true }
    }
  }
})
