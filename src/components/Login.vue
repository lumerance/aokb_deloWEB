<script setup lang="ts">
import { ref } from 'vue'
import { login, clearSession, me, errorText } from '../users'
import { loadDocuments } from '../server'
const username = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
async function submit() {
  error.value = ''
  busy.value = true
  try {
    const current = await login(username.value,password.value)
    await loadDocuments(current)
    me.value = current
  } catch (e) {
    clearSession()
    error.value = errorText(e)
  } finally { busy.value = false; password.value = '' }
}
</script>
<template>
  <form class="panel" @submit.prevent="submit">
    <img src="/delo-aokb.svg" alt="ДелоАОКБ" width="180" />
    <label class="field">Логин<input required autocomplete="username" maxlength="80" v-model.trim="username" /></label>
    <label class="field">Пароль<input required autocomplete="current-password" maxlength="256" type="password" v-model="password" /></label>
    <p v-if="error" role="alert">{{ error }}</p>
    <button class="action" :disabled="busy">Войти</button>
  </form>
</template>
<style scoped>
form { margin:auto; padding:2rem; text-align:center; width:32rem }
img { margin-bottom:2rem }
.field { grid-template-columns:5rem 1fr }
button { margin-top:1rem }
</style>
