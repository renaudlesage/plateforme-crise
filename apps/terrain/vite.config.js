import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { versionApp } from '@plateforme-crise/shared/versionApp.js'

export default defineConfig({
  plugins: [react(), versionApp()],
  server: {
    host: true,
    port: 5175,
  },
})
