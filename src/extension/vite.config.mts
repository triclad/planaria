import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      input: { index: resolve(import.meta.dirname, 'index.html'), worker: resolve(import.meta.dirname, 'worker.ts') },
      output: { entryFileNames: '[name].js' }
    }
  }
})
