import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

import { clearSession, me, online, restoreAccount } from './users'
import { loadDocuments } from './server'

async function start() {
  if (online) {
    try {
      const current = await restoreAccount()
      if (current) {
        await loadDocuments(current)
        me.value = current
      }
    } catch {
      clearSession()
    }
  }
  createApp(App).mount('#app')
}
void start()
