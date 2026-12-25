<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { admin, connected, accounts, createUser, errorText, me, online, refreshUsers, roles, storageWarning, updateUser, type Account, type NewUser, type Role } from '../users'
import AccountAction from './AccountAction.vue'
import {recordEvent} from '../audit'
import PasswordChange from './PasswordChange.vue'
import Modal from './Modal.vue'

type Action='edit'|'block'|'remove'|'reset'|'permissions'
const pending=ref<{user:Account;action:Action}>()
const status=ref('all')
const changing = ref(false)
const changed = ref(false)
const filter = ref('')
const error = ref('')
const loading = ref(false)
const adding = ref(false)
const form = reactive<NewUser>({username:'',full_name:'',password:'',role:'user'})
const rows = computed(() => accounts.value.filter(u =>
  (status.value==='all' || (status.value==='active')===u.active) &&
  [u.full_name,u.username,u.position,u.department].join(' ').toLowerCase().includes(filter.value.trim().toLowerCase())))
async function run(action?: () => Promise<void>) {
  loading.value = true
  error.value = ''
  try {
    await action?.()
    if (action) recordEvent('user')
    await refreshUsers()
  } catch (e) { error.value = errorText(e) }
  finally { loading.value = false }
}
onMounted(() => { if (admin.value) run() })
function close() {
  adding.value = false
  Object.assign(form,{username:'',full_name:'',password:'',role:'user',position:'',department:''})
}
function submit() {
  run(async () => {
    await createUser({...form})
    filter.value = ''
    status.value='all'
    close()
  })
}
function changeRole(user: Account, event: Event) {
  const select = event.target as HTMLSelectElement
  const role = select.value as Role
  select.value = user.role
  run(() => updateUser(user,{role}))
}
</script>
<template>
  <main class="workspace panel">
    <h2>Пользователи</h2>
    <div v-if="!admin" class="actions">
      <button class="action" @click="changing=true; changed=false">Сменить пароль</button>
    </div>
    <p v-if="changed" class="note" role="status">Пароль изменён</p>
    <PasswordChange v-if="changing" @close="changing=false" @changed="changed=true; changing=false"/>
    <template v-if="admin">
    <div class="actions">
      <input v-model="filter" class="control" type="search" aria-label="Поиск пользователей" placeholder="ФИО, логин, должность или отдел" />
      <select class="control" v-model="status" aria-label="Статус пользователя">
        <option value="all">Все сотрудники</option><option value="active">Активные</option><option value="blocked">Заблокированные</option>
      </select>
      <button class="action" :disabled="loading" @click="run()">Обновить</button>
      <button class="action" :disabled="loading" @click="error = ''; adding = true">Добавить пользователя</button>
    </div>
    <p v-if="!online" class="note">Демонстрационные записи доступны в этом браузере. {{ storageWarning }}</p>
    <p v-if="!adding && error" role="alert">{{ error }}</p>
    <table>
      <thead><tr><th>ФИО</th><th>Должность и подразделение</th><th>Логин</th><th>Роль</th><th>Статус</th><th>Действие</th></tr></thead>
      <tbody>
        <tr v-for="user in rows" :key="user.id">
          <td><button class="profile" @click="pending={user,action:'edit'}">{{ user.full_name }}</button></td>
          <td>{{[user.position,user.department].filter(Boolean).join(' · ') || '—'}}</td><td>{{ user.username }}</td>
          <td><select class="control" :aria-label="'Роль ' + user.username" :value="user.role" :disabled="loading || me?.id === user.id" @change="changeRole(user,$event)">
            <option v-for="(label,key) in roles" :key="key" :value="key">{{ label }}</option>
          </select></td>
          <td>{{ user.active ? 'Активен' : 'Заблокирован' }}</td>
          <td><button v-if="me?.id === user.id" class="action" @click="changing=true; changed=false">Сменить пароль</button>
          <div v-else class="commands">
            <button class="action" :disabled="loading" @click="pending={user,action:'block'}">{{ user.active ? 'Заблокировать' : 'Активировать' }}</button>
            <button class="action" @click="pending={user,action:'permissions'}">Права регистрации</button>
            <button class="action" @click="pending={user,action:'reset'}">Сбросить пароль</button>
            <button class="action" @click="pending={user,action:'remove'}">Удалить</button>
          </div></td>
        </tr>
      </tbody>
    </table>
    <p class="empty" v-if="!rows.length">{{ loading ? 'Загрузка…' : 'Пользователи не найдены' }}</p>
    <AccountAction v-if="pending" v-bind="pending" @close="pending=undefined" @saved="pending=undefined; run()"/>
    <Modal v-if="adding" title="Добавить пользователя" @close="!loading && close()">
      <form @submit.prevent="submit">
        <label class="field">ФИО<input v-model.trim="form.full_name" maxlength="200" required autofocus /></label>
        <label class="field">Логин<input v-model.trim="form.username" pattern="[A-Za-z0-9_.\-]{3,80}" minlength="3" maxlength="80" title="От 3 до 80 символов. Латинские буквы, цифры, точка, дефис или подчеркивание" required /></label>
        <template v-if="!online || connected">
          <label class="field">Должность<input v-model.trim="form.position" maxlength="160"/></label>
          <label class="field">Подразделение<input v-model.trim="form.department" maxlength="160"/></label>
        </template>
        <label class="field">Роль<select v-model="form.role"><option v-for="(label,key) in roles" :key="key" :value="key">{{ label }}</option></select></label>
        <label v-if="online" class="field">Пароль<input v-model="form.password" type="password" minlength="12" maxlength="256" placeholder="Минимум 12 символов" autocomplete="new-password" required /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button class="action" :disabled="loading || !form.full_name || !/^[a-zA-Z0-9_.-]{3,80}$/.test(form.username)">Создать</button>
          <button type="button" class="action" :disabled="loading" @click="close(); error = ''">Отмена</button>
        </div>
      </form>
    </Modal>
    </template>
    <p v-else class="note">{{ me?.full_name }} · {{ me?.username }}</p>
  </main>
</template>
<style scoped>
.actions,.note { padding: .65rem }
.actions input { margin-right:auto; width:24rem }
form { padding:1.4rem; width:40rem }
.field { grid-template-columns: 10rem 1fr }
.profile { text-align:left; color:var(--blue); text-decoration:underline }
.commands { display:flex; flex-wrap:wrap; gap:.3rem }
.commands button { font-size:.92em; padding:.32rem .55rem }
td:last-child { width:34% }
td { vertical-align: middle; overflow-wrap:anywhere; max-width:24rem }
</style>
