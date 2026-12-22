<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  dateAt, documents, formatDate, includesText, matches, queries, queryFilter, sections, statuses,
  type Section, type DocumentRow,
} from '../documents'

const props = defineProps<{ path: string[] }>()
defineEmits<{ open: [row: DocumentRow] }>()
const checked = ref<string[]>([])
const sort = ref<keyof Pick<DocumentRow, 'date' | 'due' | 'id' | 'subject'>>('date')
const desc = ref(true)
function sortBy(key: typeof sort.value) {
  desc.value = key === sort.value && !desc.value
  sort.value = key
}
const columns = { id: '№ РК', date: 'Дата рег.', subject: 'Содержание' }
const page = computed(() => props.path[0])
const section = computed<Section>(() => page.value === 'cabinet' ? 'inbox' : props.path[1] as Section)
const filters = computed(() => ['cabinet', 'list'].includes(page.value) ? statuses[section.value] : null)
const tab = computed(() => Number(props.path[2]) || 0)
const search = computed(() => new URLSearchParams(props.path[1]))
const text = computed(() => {
  try { return decodeURIComponent(props.path[1] || '') } catch { return '' }
})
const title = computed(() => {
  switch (page.value) {
    case 'folders': return 'Мои поручения'
    case 'query': return queries[Number(props.path[1])]
    case 'quick': return 'Быстрый поиск «' + text.value + '»'
    case 'results': return 'Результаты поиска'
    case 'events': return 'События за сегодня'
    case 'day': return 'Поручения на ' + formatDate(text.value)
    default: return sections[section.value]
  }
})
function filterDoc(row: DocumentRow) {
  switch (page.value) {
    case 'folders': return row.personal
    case 'query': return queryFilter(row, Number(props.path[1]))
    case 'quick': return [row.id, row.subject, row.sender, row.group, row.resolution, formatDate(row.date)]
      .some(value => includesText(value, text.value))
    case 'events': return row.date === dateAt() || row.due === dateAt()
    case 'day': return row.due === text.value
    case 'results': {
      const term = (key: string) => search.value.get(key) || ''
      return (!term('kind') || row.kind === term('kind')) && row.date >= term('from')
        && (!term('to') || row.date <= term('to'))
        && (['sender', 'subject', 'group', 'id'] as const).every(k => includesText(row[k], term(k)))
    }
    default: return row.section === section.value && matches(row, filters.value?.[tab.value] ?? 'Все')
  }
}
const rows = computed(() => documents.value.filter(filterDoc).sort((a, b) =>
  a[sort.value].localeCompare(b[sort.value], 'ru', { numeric: true }) * (desc.value ? -1 : 1)))
const all = computed({
  get: () => !!rows.value.length && checked.value.length === rows.value.length,
  set: (value) => { checked.value = value ? rows.value.map(row => row.id) : [] },
})
watch(() => props.path, () => { checked.value = [] })
watch(rows, (next) => { checked.value = checked.value.filter(id => next.some(row => row.id === id)) })
function updateSelection(action: 'read' | 'folder') {
  for (const row of rows.value) {
    if (!checked.value.includes(row.id)) continue
    if (action === 'read') row.unread = false
    else row.personal = page.value !== 'folders'
  }
  checked.value = []
}
function printList() { window.print() }
</script>

<template>
  <main class="list">
    <div class="actions">
      <a v-if="page === 'results'" href="#/search" class="action">Изменить критерии</a>
      <button class="action" :disabled="!checked.length" @click="updateSelection('read')">Отметить ознакомление</button>
      <button class="action" :disabled="!checked.length" @click="updateSelection('folder')">
        {{ page === 'folders' ? 'Убрать из личной папки' : 'Добавить в личную папку' }}
      </button>
      <button class="action" @click="printList">Печать</button>
      <button class="action" @click="checked = []; sort = 'date'; desc = true">Обновить</button>
    </div>
    <div class="tabs">
      <span><b>{{ title }}:</b> {{ rows.length }} (отмечено - {{ checked.length }})</span>
      <a v-for="(label, i) in filters" :key="label" :class="{ active: i === tab }"
         :href="'#/list/' + section + '/' + i">{{ label }}</a>
    </div>
    <table>
      <thead>
        <tr>
          <th><input v-model="all" type="checkbox" aria-label="Отметить все" /></th>
          <th>Вид</th><th>К</th>
          <th v-for="(label, key) of columns" :key="key">
            <button @click="sortBy(key)">{{ sort === key ? desc ? '▼ ' : '▲ ' : '' }}{{ label }}</button>
          </th>
          <th>Корр./Подписал</th><th>Исполнитель</th>
          <th><button @click="sortBy('due')">{{ sort === 'due' ? desc ? '▼ ' : '▲ ' : '' }}План</button></th>
          <th>Текст поручения</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id" :class="{ selected: checked.includes(row.id) }" @click="$emit('open', row)">
          <td @click.stop><input v-model="checked" type="checkbox" :value="row.id" :aria-label="'Отметить ' + row.id" /></td>
          <td><b class="type" :class="{ incoming: row.kind === 'Входящие' }">{{ row.kind[0] }}</b></td>
          <td><b v-if="row.section === 'control'" class="type control-flag">К</b></td>
          <td><button class="number">{{ row.id }}</button></td>
          <td>{{ formatDate(row.date) }}</td>
          <td class="subject">{{ row.subject }}</td><td>{{ row.sender }}</td><td>Захаров П.Ф.</td>
          <td :class="{ overdue: row.due < dateAt() }">{{ formatDate(row.due) }}</td><td>{{ row.resolution }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="empty">Документы не найдены</p>
  </main>
</template>

<style scoped>
.list { font: .85rem/1.3 Arial, sans-serif }
.actions { margin: .65rem .5rem 0 }
.tabs { padding: 0 .45rem; flex-wrap: wrap }
.tabs span { margin-right: .4rem; overflow-wrap: anywhere }
.tabs a { padding: .23rem .34rem }
input { margin: 0; width: .9rem; height: .9rem }
tbody tr { cursor: pointer }
td { height: 3.8rem; overflow-wrap: anywhere }
td:nth-child(-n+5), td:nth-child(9) { width: 1%; white-space: nowrap }
td:nth-child(7), td:last-child { width: 19% }
td:nth-child(8) { width: 13% }
.type { display: inline-block; background: #309cdc; color: white; width: 1rem; text-align: center }
.incoming { background: orange }
.control-flag { background: red }
.selected { background: var(--selection) }
.overdue { font-weight: bold; color: red }
.number:hover { text-decoration: underline }
</style>
