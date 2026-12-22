<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import AppHeader from './components/AppHeader.vue'
import CalendarView from './components/CalendarView.vue'
import Dashboard from './components/Dashboard.vue'
import DocumentCard from './components/DocumentCard.vue'
import DocumentList from './components/DocumentList.vue'
import Modal from './components/Modal.vue'
import Registration from './components/Registration.vue'
import Reports from './components/Reports.vue'
import SearchForm from './components/SearchForm.vue'
import { visibleSections, sections, remember, queries, type DocumentRow } from './documents'

const route = ref(location.hash)
const path = computed(() => route.value.slice(2).split('/'))
const page = computed(() => path.value[0])
const dialog = ref<'registration' | 'settings' | 'exit' | null>(null)
const signedOut = ref(false)
const prefs = ref<string[]>([])
const current = ref<DocumentRow>()
const lists = ['cabinet', 'list', 'folders', 'quick', 'query', 'results', 'events', 'day']

function updateRoute() {
  route.value = location.hash
  if (page.value === 'query' && queries[Number(path.value[1])]) remember(Number(path.value[1]))
  current.value = undefined
  dialog.value = null
  window.scrollTo(0, 0)
}
function runSearch(filters: Record<string, string>) {
  location.hash = '/results/' + new URLSearchParams(filters)
}
function openCard(row: DocumentRow) {
  dialog.value = null
  current.value = row
}
function updateCard(row: DocumentRow) {
  if (current.value) Object.assign(current.value, row)
}
function exit() {
  dialog.value = null
  signedOut.value = true
  location.hash = '/'
}
window.addEventListener('hashchange', updateRoute)
onUnmounted(() => window.removeEventListener('hashchange', updateRoute))
</script>

<template>
  <div v-if="signedOut" class="session panel">
    <h2>ДЕЛО-WEB</h2>
    <p>Работа завершена</p>
    <button class="action" @click="signedOut = false">Вернуться на главную страницу</button>
  </div>
  <template v-else>
    <AppHeader :page="page" @open="prefs = [...visibleSections]; dialog = $event" />
    <KeepAlive>
      <SearchForm v-if="page === 'search'" @search="runSearch" />
    </KeepAlive>
    <DocumentList v-if="lists.includes(page)" :path="path" @open="openCard" />
    <CalendarView v-else-if="page === 'calendar'" />
    <Reports v-else-if="page === 'reports'" :report="path[1]" />
    <Dashboard v-else-if="page !== 'search'" />
    <footer>
      <span>© Электронные Офисные Системы. Все права защищены, <a href="https://www.eos.ru/" target="_blank" rel="noopener">http://www.eos.ru</a></span>
      <span>версия 19.6</span>
    </footer>
  </template>

  <DocumentCard v-if="current" :row="current" @close="current = undefined" @update="updateCard" />
  <Registration v-else-if="dialog === 'registration'" @close="dialog = null" @created="openCard" />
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

<style scoped>
.session { margin: auto; padding: 1.5rem; text-align: center }
.session p { margin: 1rem }
.options { padding: 1.5rem }
.options label { display: block; margin-bottom: .45rem }
.actions { margin-top: 1.4rem }
</style>
