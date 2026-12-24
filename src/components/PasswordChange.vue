<script setup lang="ts">
import { ref } from 'vue'
import { errorText, me, online, request } from '../users'
import Modal from './Modal.vue'

const emit = defineEmits<{ close: []; changed: [] }>()
const current = ref('')
const next = ref('')
const repeat = ref('')
const error = ref('')
const busy = ref(false)
async function submit() {
  if (!online || busy.value) return
  if (next.value !== repeat.value) { error.value = 'Пароли не совпадают'; return }
  if (current.value === next.value) { error.value = 'Новый пароль совпадает с текущим'; return }
  busy.value = true
  error.value = ''
  try {
    await request('/auth/password','POST',{current_password:current.value,new_password:next.value})
    emit('changed')
  } catch (e) { error.value = errorText(e) }
  finally { busy.value = false; current.value = next.value = repeat.value = '' }
}
</script>
<template>
  <Modal title="Смена пароля" @close="!busy && emit('close')">
    <form @submit.prevent="submit">
      <p>{{ me?.full_name }} ({{ me?.username }})</p>
      <p v-if="!online">В деморежиме паролей нет. Для смены пароля подключите API.</p>
      <fieldset :disabled="busy || !online">
        <label class="field">Текущий пароль<input type="password" autocomplete="current-password" maxlength="256" autofocus required v-model="current"></label>
        <label class="field">Новый пароль<input type="password" autocomplete="new-password" minlength="12" maxlength="256" placeholder="Минимум 12 символов" required v-model="next"></label>
        <label class="field">Повторите пароль<input type="password" autocomplete="new-password" maxlength="256" required v-model="repeat"></label>
      </fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button class="action" :disabled="busy || !online">Сохранить</button>
        <button class="action" type="button" :disabled="busy" @click="emit('close')">Отмена</button>
      </div>
    </form>
  </Modal>
</template>
<style scoped>
form { width:37rem; padding:1.2rem }
fieldset { border:0; margin:.8rem 0; padding:0 }
.field { grid-template-columns:11rem 1fr }
p { margin-bottom:.6rem }
</style>
