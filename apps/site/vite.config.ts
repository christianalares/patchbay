import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

const rawPort = process.env.PATCHBAY_DEV_SITE_PORT ?? '3005'
const port = Number(rawPort)

if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
  throw new Error('Set PATCHBAY_DEV_SITE_PORT to an integer from 1 to 65535.')
}

export default defineConfig({
  define: {
    'import.meta.env.OPENPANEL_CLIENT_ID': JSON.stringify(process.env.OPENPANEL_CLIENT_ID ?? ''),
  },
  plugins: [
    tanstackStart(),
    nitro({
      plugins: ['./src/share-video.server.ts'],
      compressPublicAssets: true,
      routeRules: { '/': { prerender: true } },
    }),
    react(),
  ],
  server: { host: '127.0.0.1', port, strictPort: true },
})
