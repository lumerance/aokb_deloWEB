<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import {recordEvent} from './audit'
import AppHeader from './components/AppHeader.vue'
import CalendarView from './components/CalendarView.vue'
import Dashboard from './components/Dashboard.vue'
import DocumentCard from './components/DocumentCard.vue'
import DocumentList from './components/DocumentList.vue'
import Modal from './components/Modal.vue'
import DocumentRegistration from './components/DocumentRegistration.vue'
import IncomingCard from './components/IncomingCard.vue'
import Registration from './components/Registration.vue'
import Reports from './components/Reports.vue'
import Archive from './components/Archive.vue'
import Types from './components/Types.vue'
import Audit from './components/Audit.vue'
import Users from './components/Users.vue'
import Login from './components/Login.vue'
import { admin, online, logout, me, canCreateProject } from './users'
import { allDocuments, canView, visibleSections, sections, type DocumentRow } from './documents'

const signedOut = ref(false)
watch([me,signedOut], ([user,out])=>{if (user && !out) recordEvent('visit')},{immediate:true})
const route = ref(location.hash)
const path = computed(() => route.value.slice(2).split('/'))
const page = computed(() => {
  const [name, section] = path.value
  return name === 'list' && !Object.hasOwn(sections, section) ? '' : name
})
const dialog = ref<'incoming' | 'project' | 'settings' | 'exit' | null>(null)
const prefs = ref<string[]>([])
const current = ref<DocumentRow>()
const notice = ref('')
function created(row: DocumentRow) {
  openCard(row)
  if (!current.value) notice.value = row.warning || 'Проект создан. Доступ предоставлен инициатору и визирующим.'
}
watch(() => current.value && !canView(current.value), denied => {
  if (denied) current.value = undefined
})
watch(me, user => {
  notice.value = ''
  current.value = undefined
  dialog.value = null
  if (online && !user) {
    allDocuments.value = []
    location.hash = "/"
  }
})
const lists = ['mine', 'list', 'quick', 'day']

function updateRoute() {
  notice.value = ''
  route.value = location.hash
  current.value = undefined
  dialog.value = null
  window.scrollTo(0, 0)
}
function openCard(row: DocumentRow) {
  dialog.value = null
  current.value = canView(row) ? row : undefined
  if (current.value) recordEvent('view')
}
function updateCard(row: DocumentRow) {
  if (current.value) Object.assign(current.value, row)
}
function exit() {
  dialog.value = null
  if (online) {
    allDocuments.value = []
    void logout().catch(() => {})
  } else { recordEvent('logout'); signedOut.value = true }
  location.hash = '/'
}
window.addEventListener('hashchange', updateRoute)
onUnmounted(() => window.removeEventListener('hashchange', updateRoute))
</script>

<template>
  <Login v-if="online && !me" />
  <div v-else-if="signedOut" class="session panel">
    <h2>ДелоАОКБ</h2>
    <p>Работа завершена</p>
    <button class="action" @click="signedOut = false">Вернуться на главную страницу</button>
  </div>
  <template v-else>
    <AppHeader :key="me?.id" :page="page" @document="openCard" @open="prefs = [...visibleSections]; dialog = $event" />
    <p v-if="notice" role="status" class="panel notice">{{ notice }} <button @click="notice=''">Закрыть</button></p>
    <Users v-if="page === 'users'" :key="me?.id" />
    <Archive v-else-if="page === 'archive'" :key="me?.id" @open="openCard"/>
    <Types v-else-if="admin && page === 'types'" :key="me?.id"/>
    <Audit v-else-if="admin && (page === 'audit' || page === 'activity')" :key="page+me?.id" :activity="page==='activity'"/>
    <DocumentList v-else-if="lists.includes(page)" :key="me?.id" :path="path" @open="openCard" />
    <CalendarView v-else-if="page === 'calendar'" />
    <Reports v-else-if="page === 'reports'" :report="path[1]" />
    <Dashboard v-else />
  </template>

  <template v-if="me">
  <DocumentRegistration v-if="dialog==='incoming' && canCreateProject" @close="dialog=null" @saved="openCard" />
  <IncomingCard v-else-if="current && canView(current) && (!online || current.incoming) && current.section==='inbox' && (current.incoming || current.kind==='Входящие')"
    :key="current.id" :row="current" @close="current=undefined" @saved="openCard" />
  <DocumentCard v-else-if="current && canView(current)" :row="current" @close="current = undefined" @update="updateCard" />
  <Registration v-else-if="dialog === 'project' && canCreateProject" @close="dialog = null" @created="created" />
  <Modal v-else-if="dialog === 'settings'" title="Настройка главной страницы" @close="dialog = null">
    <div class="options">
      <label v-for="(label, name) in sections" :key="name">
        <input v-model="prefs" type="checkbox" :value="name" /> {{ label }}
      </label>
      <div class="actions">
        <button class="action" @click="visibleSections = prefs; dialog = null">Сохранить</button>
        <button class="action" @click="dialog = null">Отмена</button>
      </div>
    </div>
  </Modal>
  <Modal v-else-if="dialog === 'exit'" title="Выход" @close="dialog = null">
    <div class="options">
      <p>Завершить работу с системой?</p>
      <div class="actions">
        <button class="action" @click="exit">Да</button>
        <button class="action" @click="dialog = null">Нет</button>
      </div>
    </div>
  </Modal>
  </template>
</template>

<style scoped>
.notice { padding:.6rem; text-align:center }
.notice button { color:var(--blue) }
.session { margin: auto; padding: 1.5rem; text-align: center }
.session p { margin: 1rem }
.options { padding: 1.5rem }
.options label { display: block; margin-bottom: .45rem }
.actions { margin-top: 1.4rem }
</style>
