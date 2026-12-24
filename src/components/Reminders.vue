<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Bell } from '@lucide/vue'
import DropMenu from './DropMenu.vue'
import { documents, allDocuments, type DocumentRow } from '../documents'
import { myStep, fetchWorkflow } from '../workflow'
import { me, online, pages } from '../users'
import { fromServer } from '../server'

defineEmits<{open:[row:DocumentRow]}>()
const now = ref(Date.now())
const timer = window.setInterval(() => { now.value = Date.now() }, 30000)
const poll = online ? window.setInterval(() => {
  if (!document.hidden && !document.querySelector('dialog[open]')) void load()
},120000) : undefined
onUnmounted(() => {
  clearInterval(timer)
  clearInterval(poll)
})
const failed = ref(false)
const loading = ref(false)
async function load() {
  const account = me.value
  if (!online || !account || loading.value) return
  loading.value = true
  failed.value = false
  try {
    const reviews = await pages('/documents','documents',{section:'review'})
    if (account !== me.value) return
    const known = new Set(allDocuments.value.map(row => row.remoteId))
    const ids = new Set(reviews.map(item => item.id))
    for (const item of reviews) {
      if (!known.has(item.id)) allDocuments.value.push(fromServer(item,account))
    }
    const queue = allDocuments.value.filter(row => ids.has(row.remoteId) || row.section === 'review' ||
      (row.section === 'projects' && row.assignee_id !== account.id) || myStep(row))
    async function worker() {
      while (queue.length && me.value === account) {
        const row = queue.pop()!
        const before = row.flow
        try {
          const flow = await fetchWorkflow(row)
          if (row.flow === before) row.flow = flow
        } catch { failed.value = true }
      }
    }
    await Promise.all(Array.from({length:4},worker))
  } catch { failed.value = true }
  finally { loading.value = false }
}
void load()
const reminders = computed(() => documents.value.flatMap(row => {
  const step = myStep(row)
  if (!step || !Number.isFinite(Date.parse(step.due_at))) return []
  const time = Date.parse(step.due_at)
  const left = time - now.value
  const status = left <= 0 ? 'Просрочено' : left <= 3600000 ? 'Остался час или меньше' :
    left <= 86400000 ? 'Остались сутки или меньше' : 'До'
  return [{row,time,status,urgent:left<=86400000,late:left<=0}]
}).sort((a,b) => a.time-b.time))
const first = computed(() => reminders.value[0])
const urgent = computed(() => reminders.value.filter(r => r.urgent))
const notice = ref<(typeof reminders.value)[number]>()
watch(urgent, (items, old = []) => {
  const changed = items.find(item => !old.some(r => r.row === item.row && r.status === item.status && r.time === item.time))
  notice.value = changed ?? items.find(item => item.row === notice.value?.row)
},{immediate:true})
const format = (time:number) => new Date(time).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})
</script>
<template>
  <div class="reminders">
    <DropMenu label="Напоминания" @click="notice=undefined">
      <template #trigger>
        <Bell :size="19"/>
        <b v-if="reminders.length" :class="{urgent:first?.urgent}">{{ reminders.length }}</b>
      </template>
      <div class="heading">Сроки ознакомления</div>
      <p v-if="loading">Загрузка…</p>
      <p v-else-if="failed">Часть сроков не удалось загрузить</p>
      <p v-else-if="!reminders.length">Нет ожидающих проектов</p>
      <button v-for="r in reminders" :key="r.row.id" @click="$emit('open',r.row)">
        {{ r.row.id }} · {{ r.row.subject }}
        <small :class="{late:r.late,soon:r.urgent}">{{ r.status }} {{ format(r.time) }}</small>
      </button>
      <button v-if="online" :disabled="loading" @click="load">Обновить сроки</button>
    </DropMenu>
    <div v-if="notice" role="status" class="notice panel">
      <button @click="$emit('open',notice.row); notice=undefined">{{ notice.row.id }} · {{ notice.status }}<br>{{ format(notice.time) }}</button>
      <button aria-label="Скрыть напоминание" @click="notice=undefined">×</button>
    </div>
  </div>
</template>
<style scoped>
.reminders { position:relative; height:100% }
.reminders :deep(.choices) { width:22rem; overflow-wrap:anywhere }
.heading, p { padding:.6rem 1rem }
.heading { background:var(--sand) }
small { display:block; margin-top:.28rem; color:var(--blue) }
.soon { color:#986000 }
.late { color:#ac2525 }
b { background:#e2dfd2; font-size:.8rem; padding:.12rem .32rem }
.urgent,.notice { background:var(--selection) }
.notice { position:absolute; top:100%; right:0; z-index:6; width:19rem; padding:.6rem; font-size:.92rem; display:flex; justify-content:space-between }
.notice button { text-align:left }
</style>
