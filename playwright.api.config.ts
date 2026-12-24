import { defineConfig } from '@playwright/test'
import config from './playwright.config'

const baseURL = 'http://127.0.0.1:4191'
export default defineConfig({
  testDir:'./tests-api',
  timeout:90000,
  use:{...config.use,baseURL},
  webServer:{
    command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4191 --strictPort --bypass-lock',
    env:{VITE_API_BASE_URL:'/api/v1'},
    url:baseURL,
  },
})
