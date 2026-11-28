import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative asset paths: with hash routing the document is always served from the site root folder,
// so ./assets/... resolves correctly under any GitHub Pages path (e.g. /-/ or a renamed repository).
// Hash-based routing keeps deep links working after a refresh (no server-side rewrites on Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, target: 'es2022' },
})
