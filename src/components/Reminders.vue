<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Bell } from '@lucide/vue'
import DropMenu from './DropMenu.vue'
import { documents, formatDate, now, allDocuments, type DocumentRow } from '../documents'
import { myStep, fetchWorkflow, owner, pending } from '../workflow'
import { accessLost, me, online, pages, subscribeToChanges } from '../users'
import { unread } from '../incoming'
import { fromServer, refreshWorkspace } from '../server'

defineEmits<{open:[row:DocumentRow]}>()
now.value = Date.now()
const timer = window.setInterval(() => { now.value = Date.now() }, 30000)
const poll = online && !me.value?.delo_backend ? window.setInterval(() => {
  if (!document.hidden && !document.querySelector('dialog[open]')) void load()
},120000) : undefined
function onVisible() {
  if (me.value?.delo_backend && !document.hidden) void load()
}
document.addEventListener('visibilitychange',onVisible)
onUnmounted(() => {
  document.removeEventListener('visibilitychange',onVisible)
  clearInterval(timer)
  clearInterval(poll)
  disposed = true
  unsubscribe?.()
  clearTimeout(retry)
})
const failed = ref(false)
const loading = ref(false)
let retry: number | undefined
let disposed = false
let pendingRefresh = false
async function load() {
  const account = me.value
  if (!online || !account || disposed) return
  clearTimeout(retry)
  if (loading.value) { pendingRefresh = true; return }
  loading.value = true
  failed.value = false
  try {
    if (account.delo_backend) {
      if (await refreshWorkspace() === false) pendingRefresh = true
      return
    }
    const reviews = await pages('/documents','documents',{section:'review'})
    if (account !== me.value) return
    const known = new Set(allDocuments.value.map(row => row.remoteId))
    const ids = new Set(reviews.map(item => item.id))
    for (const item of reviews) {
      if (!known.has(item.id)) allDocuments.value.push(fromServer(item,account))
    }
    const queue = allDocuments.value.filter(row => ids.has(row.remoteId) || row.section === 'review' ||
      row.section === 'projects' || myStep(row))
    async function worker() {
      while (queue.length && me.value === account) {
        const row = queue.pop()!
        const before = row.flow
        try {
          const flow = await fetchWorkflow(row)
          if (row.flow === before && !before?.draft) row.flow = flow
        } catch (e) {
          if (accessLost(e) && me.value===account) {
            allDocuments.value=allDocuments.value.filter(r=>r!==row)
          } else failed.value = true
        }
      }
    }
    await Promise.all(Array.from({length:4},worker))
  } catch {
    failed.value = true
    if (!disposed && account.delo_backend) retry = window.setTimeout(load, 3000)
  }
  finally {
    loading.value = false
    if (pendingRefresh && account === me.value) {
      pendingRefresh = false
      void load()
    }
  }
}
const unsubscribe = me.value?.delo_backend ? subscribeToChanges(load) : undefined
if (!unsubscribe) void load()
const reminders = computed(() => documents.value.flatMap(row => {
  const step = myStep(row)
  if (!step && owner(row) && row.flow) {
    const late = pending(row.flow).filter(s => Date.parse(s.due_at) <= now.value)
    if (late.length) return [{row,time:Date.parse(late[0].due_at),status:'Просрочено · без ответа: ' + late.length,urgent:true,late:true}]
  }
  if (!step || !Number.isFinite(Date.parse(step.due_at))) return []
  const time = Date.parse(step.due_at)
  const left = time - now.value
  const status = left <= 0 ? 'Просрочено' : left <= 3600000 ? 'Остался час или меньше' :
    left <= 86400000 ? 'Остались сутки или меньше' : 'До'
  return [{row,time,status,urgent:left<=86400000,late:left<=0}]
}).sort((a,b) => a.time-b.time))
const mail = computed(()=>documents.value.filter(r=>r.incoming && unread(r)))
const first = computed(() => reminders.value[0])
const urgent = computed(() => reminders.value.filter(r => r.urgent))
const notice = ref<(typeof reminders.value)[number]>()
let lastHour = Math.floor(now.value / 3600000)
watch(urgent, (items, old = []) => {
  const changed = items.find(item => !old.some(r => r.row === item.row && r.status === item.status && r.time === item.time))
  const repeat = Math.floor(now.value / 3600000)
  notice.value = changed ?? items.find(item => item.row === notice.value?.row) ??
    (repeat !== lastHour ? items[0] : undefined)
  lastHour = repeat
},{immediate:true})
const format = (time:number) => new Date(time).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})
</script>
<template>
  <div class="reminders">
    <DropMenu label="Напоминания" @click="notice=undefined">
      <template #trigger>
        <Bell :size="19"/>
        <b v-if="reminders.length || mail.length" :class="{urgent:first?.urgent}">{{ reminders.length + mail.length }}</b>
      </template>
      <template v-if="mail.length">
        <div class="heading">Входящие на ознакомление</div>
        <button v-for="row in mail" :key="row.id" @click="$emit('open',row)">
          {{ row.id }} · {{ row.subject }}
          <small v-if="row.due">План {{ formatDate(row.due) }}</small>
        </button>
      </template>
      <div class="heading">Сроки ознакомления</div>
      <p v-if="loading">Загрузка…</p>
      <p v-else-if="failed">Часть сроков не удалось загрузить</p>
      <p v-else-if="!reminders.length">Нет ожидающих проектов</p>
      <button v-for="r in reminders" :key="r.row.id" @click="$emit('open',r.row)">
        {{ r.row.id }} · {{ r.row.subject }}
        <small :class="{late:r.late,soon:r.urgent}">{{ r.status }} {{ format(r.time) }}</small>
      </button>
      <button v-if="online" :disabled="loading" @click="load">Обновить уведомления</button>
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
.heading { background:var(--heading) }
small { display:block; margin-top:.28rem; color:var(--blue) }
.soon { color:#986000 }
.late { color:#ac2525 }
b { background:var(--heading); border-radius:var(--radius); font-size:.8rem; padding:.12rem .32rem }
.urgent,.notice { background:var(--selection) }
.notice { position:absolute; top:100%; right:0; z-index:6; width:19rem; padding:.6rem; font-size:.92rem; display:flex; justify-content:space-between }
.notice button { text-align:left }
</style>
