<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {actions,auditPage,localEvents,type Entry} from '../audit'
import {admin,errorText,me,online,refreshUsers} from '../users'
import {fileSize} from '../files'

const props=defineProps<{activity:boolean}>()
const entries=ref<Entry[]>([])
const more=ref(false)
const filter=ref('')
const from=ref('')
const until=ref('')
const action=ref('')
const busy=ref(false)
const error=ref('')
const page=ref(0)
const size=25
const actor=me.value
const invalid=computed(()=>!!(until.value && from.value && from.value>until.value))
const filtered=computed(()=>{
  if (invalid.value) return []
  const start=from.value ? Date.parse(from.value+'T00:00') : -Infinity
  const end=until.value ? Date.parse(until.value+'T23:59:59.999') : Infinity
  return (online?entries.value:localEvents.value).filter(e=>e.time>=start && e.time<=end &&
    (props.activity || !action.value || e.action===action.value) &&
    e.actor.toLowerCase().includes(filter.value.toLowerCase().trim()))
})
const totals=computed(()=>{
  const byUser=new Map<string,{name:string;last:number;visits:number;files:number;bytes:number;missing:boolean;events:number}>()
  for (const e of filtered.value) {
    const key=e.id || e.actor
    const row=byUser.get(key) ?? {name:e.actor,last:0,visits:0,files:0,bytes:0,missing:false,events:0}
    row.events++
    if (e.action==='login' || e.action==='visit') { row.visits++; row.last=Math.max(row.last,e.time) }
    if (e.action==='upload') {row.files++; row.bytes+=e.bytes ?? 0; row.missing ||= e.bytes===undefined}
    byUser.set(key,row)
  }
  return [...byUser.values()].sort((a,b)=>b.last-a.last || b.events-a.events)
})
const count=computed(()=>props.activity?totals.value.length:filtered.value.length)
const start=computed(()=>page.value*size)
async function load(reset=false) {
  if (!online || busy.value || !admin.value) return
  busy.value=true
  error.value=''
  try {
    if (reset) {
      entries.value=[]
      more.value=false
      page.value=0
      await refreshUsers()
    }
    const result=await auditPage(entries.value.length,100)
    if (actor!==me.value) return
    entries.value.push(...result.rows)
    more.value=result.more
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
onMounted(()=>load(true))
function clear() { action.value=filter.value=from.value=until.value=''; page.value=0 }
function format(time:number) { return time ? new Date(time).toLocaleString('ru-RU') : '—' }
</script>
<template>
  <main class="panel workspace" v-if="admin">
    <h2>{{ activity?'Посещения и загрузки':'Журнал действий' }}</h2>
    <div class="filters" @input="page=0" @change="page=0">
      <label>Сотрудник<input class="control" v-model="filter" type="search" placeholder="Поиск по имени"></label>
      <label>С даты<input class="control" type="date" v-model="from"></label>
      <label>По дату<input class="control" type="date" v-model="until"></label>
      <label v-if="!activity">Действие<select class="control" v-model="action"><option value="">Все действия</option><option v-for="(label,key) in actions" :key="key" :value="key">{{label}}</option></select></label>
      <button class="action" @click="clear">Сбросить</button>
      <button class="action" v-if="online" :disabled="busy" @click="load(true)">Обновить</button>
    </div>
    <p v-if="online">Событий загружено — {{entries.length}}. Фильтры и итоги действуют на загруженные записи.
      <button v-if="more" class="action" :disabled="busy" @click="load()">Загрузить ещё</button>
    </p>
    <p v-else>Деморежим. Здесь только действия в этой вкладке. Посещение означает открытие рабочего места, загрузка — добавление файла в проект.</p>
    <p v-if="invalid" role="alert">Проверьте границы периода</p>
    <p v-if="error" role="alert">{{error}}</p>
    <table v-if="activity">
      <thead><tr><th>Сотрудник</th><th>Последнее посещение</th><th>Посещения</th><th>Добавлено файлов</th><th>Объём загрузок</th><th>Действия</th></tr></thead>
      <tbody><tr v-for="(r,i) in totals.slice(start,start+size)" :key="i">
        <td>{{r.name}}</td><td>{{format(r.last)}}</td><td>{{r.visits}}</td><td>{{r.files}}</td>
        <td>{{r.missing?'Нет полных данных':fileSize(r.bytes)}}</td><td>{{r.events}}</td>
      </tr></tbody>
    </table>
    <table v-else>
      <thead><tr><th>Дата и время</th><th>Сотрудник</th><th>Действие</th><th>Объём файла</th></tr></thead>
      <tbody><tr v-for="(e,i) in filtered.slice(start,start+size)" :key="i">
        <td>{{format(e.time)}}</td><td>{{e.actor}}</td><td>{{actions[e.action]}}</td>
        <td>{{e.action==='upload' && e.bytes!==undefined?fileSize(e.bytes):'—'}}</td>
      </tr></tbody>
    </table>
    <p class="empty" v-if="!count">{{busy?'Загрузка…':'Нет записей за выбранный период'}}</p>
    <div class="actions">
      <span>{{activity?'Сотрудников':'Действий'}} — {{count}}</span>
      <button class="action" :disabled="!page" @click="page--">Назад</button>
      Страница {{page+1}}
      <button class="action" :disabled="start+size>=count" @click="page++">Далее</button>
    </div>
  </main>
</template>
<style scoped>
.filters,.actions { display:flex; align-items:end; gap:.75rem; padding:.75rem; flex-wrap:wrap }
.control { display:block; margin-top:.3rem; height:2rem }
p { padding:.6rem .8rem }
.actions { align-items:center }
.actions span { margin-right:auto }
td { overflow-wrap:anywhere; max-width:32rem }
</style>
