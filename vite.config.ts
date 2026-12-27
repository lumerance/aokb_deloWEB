import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({mode}) => ({
  define: mode === 'server' ? {'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1')} : {},
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.sqlite*', '**/data/**'] } },
  // The standalone HTML exporter embeds one self-contained script.
  build: mode === 'server' ? {} : { rolldownOptions: { output: { codeSplitting: false } } },
  plugins: [vue()],
  assetsInclude: ['**/*.docx'],
}))
