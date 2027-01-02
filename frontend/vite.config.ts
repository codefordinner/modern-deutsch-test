import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Keep shared startup dependencies together without pulling in lazy screens.
            { name: 'core', tags: ['$initial'], minShareCount: 2, priority: 2 },
            // Merge small groups of helpers and icons used by similar sets of screens.
            { name: 'common', minShareCount: 2, entriesAware: true, entriesAwareMergeThreshold: 16_000 },
          ],
        },
      },
    },
  },
})
