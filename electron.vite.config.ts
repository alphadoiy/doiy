import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/main'
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/preload'
    }
  },
  renderer: {
    root: 'src/renderer',
    publicDir: '../../public',
    plugins: [react()],
    build: {
      outDir: '../../out/renderer',
      rollupOptions: {
        input: './src/renderer/index.html'
      }
    }
  }
})
