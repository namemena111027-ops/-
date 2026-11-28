import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Project Pages: https://namemena111027-ops.github.io/school-bus-waiting/
// Hash-based routing keeps deep links working after a refresh (no server-side rewrites on Pages).
export default defineConfig({
  base: '/school-bus-waiting/',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, target: 'es2022' },
})
