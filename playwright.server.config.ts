import {defineConfig} from '@playwright/test'
import config from './playwright.config'

export default defineConfig({
  testDir:'./tests-server',
  timeout:150000,
  expect:{timeout:12000},
  use:{...config.use,actionTimeout:14000},
})
