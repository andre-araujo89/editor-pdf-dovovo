import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // PDF.js e pdf-lib são grandes; o app é usado localmente, então o aviso não ajuda.
  build: { chunkSizeWarningLimit: 2000 },
})
