<script setup lang="ts">
import { confirmRead, refreshWorkspace } from '../server'
import { acknowledge, unread, incomingStatus } from '../incoming'
import { canCreateProject, errorText, me, online, userName } from '../users'
import { computed, ref, watch } from 'vue'
import {
  dateAt, documents, formatDate, includesText, inSection, inFilter, sections, statuses,
  type Section, type DocumentRow,
} from '../documents'

const props = defineProps<{ path: string[] }>()
defineEmits<{ register: []; open: [row: DocumentRow] }>()
const checked = ref<string[]>([])
const sort = ref<keyof Pick<DocumentRow, 'date' | 'due' | 'id' | 'subject'>>('date')
const desc = ref(true)
function sortBy(key: typeof sort.value) {
  desc.value = key === sort.value && !desc.value
  sort.value = key
}
const columns = { id: '№ РК', date: 'Дата рег.', subject: 'Название / содержание' }
const page = computed(() => props.path[0])
const section = computed<Section>(() => props.path[1] as Section)
const incoming = computed(()=>page.value==='list' && section.value==='incoming')
const filters = computed(() => page.value === 'list' ? statuses[section.value] : null)
const tab = computed(() => Number(props.path[2]) || 0)
const text = computed(() => {
  try { return decodeURIComponent(props.path[1] || '') } catch { return '' }
})
const title = computed(() => {
  switch (page.value) {
    case 'mine': return 'Мои документы'
    case 'quick': return 'Быстрый поиск «' + text.value + '»'
    case 'day': return 'Поручения на ' + formatDate(text.value)
    default: return sections[section.value]
  }
})
function filterDoc(row: DocumentRow) {
  switch (page.value) {
    case 'mine': return inSection(row,'projects') || (!!row.incoming && row.assignee_id===me.value?.id)
    case 'quick': {
      const term = text.value.replace(/^№\s*/, '').trim()
      return !!term && [row.id, row.subject, ...(row.incoming?.correspondents.map(c=>c.outgoingNumber) ?? [])].some(value => includesText(value, term))
    }
    case 'day': return row.due === text.value
    default: return inFilter(row,section.value,filters.value?.[tab.value] ?? 'Все')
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
const marking=ref(false)
const error=ref('')
const selectable=computed(()=>rows.value.some(r=>!r.incoming && r.section==='inbox'))
const pending=computed(()=>rows.value.filter(r=>checked.value.includes(r.id) && !r.incoming && r.section==='inbox' && unread(r)))
async function markRead() {
  if (marking.value) return
  marking.value=true
  error.value=''
  const batch=pending.value
  try {
    if (!online) batch.forEach(acknowledge)
    else for (let i=0;i<batch.length;i+=100) {
      const part=batch.slice(i,i+100)
      await confirmRead(part)
    }
    checked.value=[]
  } catch(e) { error.value=errorText(e) }
  finally { marking.value=false }
}
async function refreshList() {
  checked.value=[]
  sort.value='date'
  desc.value=true
  error.value=''
  try { await refreshWorkspace() }
  catch(e) { error.value=errorText(e) }
}
function printList() { window.print() }
</script>

<template>
  <main class="list">
    <div class="actions">
      <button v-if="incoming && canCreateProject" class="action active" @click="$emit('register')">Входящий документ</button>
      <button v-if="selectable" class="action" :disabled="marking || !pending.length" @click="markRead">Отметить ознакомление</button>
      <button class="action" @click="printList">Печать</button>
      <button class="action" @click="refreshList">Обновить</button>
    </div>
    <p v-if="error" role="alert">{{error}}</p>
    <div class="tabs">
      <span><b>{{ title }}:</b> {{ rows.length }}<template v-if="selectable"> (отмечено - {{ checked.length }})</template></span>
      <a v-for="(label, i) in filters" :key="label" :class="{ active: i === tab }"
         :href="'#/list/' + section + '/' + i">{{ label }}</a>
    </div>
    <table>
      <thead>
        <tr>
          <th v-if="selectable"><input v-model="all" type="checkbox" aria-label="Отметить все" /></th>
          <th>Вид</th>
          <th v-for="(label, key) of columns" :key="key">
            <button @click="sortBy(key)">{{ sort === key ? desc ? '▼ ' : '▲ ' : '' }}{{ label }}</button>
          </th>
          <th>{{incoming || section==='inbox' ? 'Корреспондент' : 'Инициатор / корреспондент'}}</th>
          <th><button @click="sortBy('due')">{{ sort === 'due' ? desc ? '▼ ' : '▲ ' : '' }}План</button></th>
          <th>Статус / поручение</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id" :class="{ selected: checked.includes(row.id) }" @click="$emit('open', row)">
          <td v-if="selectable" @click.stop><input v-model="checked" type="checkbox" :value="row.id" :aria-label="'Отметить ' + row.id" /></td>
          <td><b :class="{type: !row.incoming?.documentType, incoming: row.kind === 'Входящие'}">{{ row.incoming?.documentType || row.kind[0] }}</b></td>
          <td><button class="number">{{ row.id }}</button></td>
          <td>{{ formatDate(row.date) }}</td>
          <td class="subject">{{ row.subject }}</td><td>{{ row.section==='inbox' ? row.sender : userName(row.assignee_id) }}</td>
          <td :class="{ overdue: row.due && row.due < dateAt() && (!row.incoming || unread(row)) }">{{ formatDate(row.due) }}</td><td>{{ row.incoming ? incomingStatus(row) : row.section === 'inbox' ? row.resolution : row.status }}</td>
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
td:nth-last-child(n+5), td:nth-last-child(2) { width: 1%; white-space: nowrap }
td:last-child { width: 19% }
td:nth-last-child(3) { width: 13% }
.type { display: inline-block; background: #309cdc; color: white; width: 1rem; text-align: center }
.type.incoming { background: orange }
.selected { background: var(--selection) }
.overdue { font-weight: bold; color: red }
.number:hover { text-decoration: underline }
</style>
