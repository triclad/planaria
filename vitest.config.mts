import { defineConfig } from 'vitest/config'

// The question panel takes its colors, controls and materials from the app's stylesheets.
export default defineConfig({ test: { environment: 'node', include: ['tests/**/*.test.ts'], css: { include: /ui\/(theme|controls|materials)\.css/ } } })
