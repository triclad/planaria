import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// What people download is not meant to be read: short names, no comments, no source maps. scripts/readable-code.mjs stops a
// package in which that slipped. Method names and texts stay; no tool can take those away without changing the app.
const packed = { minify: 'oxc', sourcemap: false } as const

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      ...packed,
      rollupOptions: {
        external: ['original-fs'],
        // The app, and the planaria_files MCP server that browser tasks start (out/main/planaria-files.js).
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'planaria-files': resolve(__dirname, 'src/main/browser/files-server-main.ts'),
          'planaria-mcp': resolve(__dirname, 'src/main/bridge/client-main.ts'),
          'profile-browser': resolve(__dirname, 'src/main/browser/profile-browser-main.ts')
        }
      }
    }
  },
  preload: { plugins: [externalizeDepsPlugin()], build: packed },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    // React and xterm.js are inside this code. Their licences ask that the texts go along, now that the comments are gone.
    build: { ...packed, license: { fileName: 'licences.txt' }, rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
    plugins: [react()]
  }
})
