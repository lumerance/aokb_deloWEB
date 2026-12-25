<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeft, ArrowRight, BellRing, CalendarDays, ChartNoAxesCombined, ClipboardList, Printer } from '@lucide/vue'
import { counts, documents, kinds, now, statuses, type Section } from '../documents'

const props = defineProps<{ report?: string }>()
const today = computed(() => new Date(now.value).toLocaleDateString('ru-RU', {day:'numeric', month:'long', year:'numeric'}))

function metric(section: Section, filter: string, label = filter) {
  const index = statuses[section].indexOf(filter)
  return {label, count:counts.value[section][index], href:'#/list/'+section+'/'+index}
}
const reminders = computed(() => [
  metric('incoming','На ознакомление','Ознакомиться с документами'),
  metric('review','Все','Завизировать проекты'),
  metric('projects','Требует доработки','Доработать свои проекты'),
  metric('inbox','Срок истекает','Исполнить в ближайшие 5 дней'),
  metric('inbox','Просрочено','Исполнить с истёкшим сроком'),
])
const execution = computed(() => statuses.inbox.map(label => metric('inbox',label)))
const reports = computed(() => [
  { title:'Справка-напоминание', icon:BellRing, total:reminders.value.reduce((sum,r)=>sum+r.count,0), label:'Требуют внимания', rows:reminders.value },
  { title:'Сводка об исполнении', icon:ClipboardList, total:counts.value.inbox[0], label:'На исполнении', rows:execution.value },
  { title:'Сведения о документообороте', icon:ChartNoAxesCombined, total:documents.value.length, label:'Документы и проекты' },
])
const current = computed(() => reports.value[Number(props.report)-1])
const distribution = computed(() => {
  const totals = new Map(kinds.map(kind => [kind,0]))
  for (const row of documents.value) totals.set(row.kind,(totals.get(row.kind) ?? 0)+1)
  return Array.from(totals, ([label,count]) => ({label,count}))
})
function print() { window.print() }
</script>

<template>
  <main class="reports">
    <a v-if="current" class="back" href="#/reports"><ArrowLeft :size="17"/>Все отчёты</a>
    <div class="top">
      <h1>{{ current?.title ?? 'Отчёты' }}</h1>
      <span class="date"><CalendarDays :size="17"/>{{ today }}</span>
      <button v-if="current" @click="print"><Printer :size="17"/>Печать</button>
    </div>
    <p>По документам и проектам, доступным вам за всё время</p>
    <nav v-if="!current" aria-label="Виды отчётов">
      <a v-for="(item,i) in reports" :key="item.title" :href="'#/reports/'+(i+1)">
        <span class="icon"><component :is="item.icon" aria-hidden="true"/></span>
        <h2>{{ item.title }}</h2>
        <span class="summary"><strong>{{ item.total }}</strong>{{ item.label }}</span>
        <ArrowRight class="arrow" :size="17" aria-hidden="true"/>
      </a>
    </nav>
    <section v-else-if="current.rows">
      <h2>{{ report==='1' ? 'Что требует внимания' : 'Документы на исполнении' }}</h2>
      <p v-if="report==='2'">Сроки рассчитаны по плановой дате документа. Один документ может попадать в несколько строк.</p>
      <p v-else-if="!current.total">Сейчас нет ожидающих действий.</p>
      <a v-for="row in current.rows" :key="row.href" :href="row.href" class="stat">
        <span>{{row.label}}</span>
        <span class="track" aria-hidden="true"><i :style="{width:100*row.count/(documents.length || 1)+'%'}"/></span>
        <b>{{ row.count }}</b><ArrowRight :size="17"/>
      </a>
    </section>
    <section v-else>
      <table>
        <thead><tr><th>Группа документов</th><th>Количество</th><th>Доля от общего числа</th></tr></thead>
        <tbody>
          <tr v-for="item in distribution" :key="item.label">
            <td>{{item.label}}</td><td>{{item.count}}</td>
            <td>{{ documents.length ? (item.count/documents.length).toLocaleString('ru-RU',{style:'percent',maximumFractionDigits:1}) : '—' }}</td>
          </tr>
          <tr><th>Всего</th><th>{{documents.length}}</th><th>{{documents.length ? '100%' : '—'}}</th></tr>
        </tbody>
      </table>
    </section>
  </main>
</template>

<style scoped>
.reports { width:min(92%,64rem,1060px); margin:1.75rem auto; color:#30414f; font:500 .92rem/1.45 Montserrat,Arial,sans-serif; font-variant-numeric:tabular-nums }
.top,.back,.date,button,.summary,.icon { display:flex; align-items:center; gap:.6rem }
.back { width:fit-content; color:var(--blue); margin-bottom:1rem }
.top { gap:1.4rem }
h1 { font-size:1.6rem; letter-spacing:-.04em; margin-right:auto }
h2 { font-size:1.1rem; letter-spacing:-.025em; font-weight:650 }
.date,p,nav a>span { color:#576979 }
p { margin-top:.25rem }
button { padding:.55rem .95rem; border-radius:.55rem; background:#30414f; color:white }
button:hover { background:#415c72 }
nav { display:grid; grid-template-columns:repeat(3,1fr); gap:.8rem; margin-top:1rem }
nav a,section { background:white; padding:1rem; border-radius:.75rem; box-shadow:var(--shadow); border:1px solid #dfe5eb }
nav a { --tone:#ba4c0e; --tint:#fff0e6; display:grid; grid-template-columns:auto 1fr auto;
  align-items:center; gap:.6rem .65rem; transition:border-color .15s }
nav a:nth-child(2) { --tone:#245f91; --tint:#e7f2fe }
nav a:nth-child(3) { --tone:#1c746a; --tint:#e2f5ef }
nav a:hover { border-color:var(--tone) }
nav .icon { width:2.25rem; height:2.25rem; justify-content:center; border-radius:.6rem; background:var(--tint); color:var(--tone) }
.icon svg { width:1.3rem; height:1.3rem }
nav h2 { grid-column:2/-1; font-size:.96rem; line-height:1.2 }
.summary { grid-column:1/3; font-size:.86rem }
strong { min-width:2.25rem; text-align:center; font-size:1.5rem; line-height:1.2; color:#30414f; font-weight:650 }
.arrow { color:var(--tone) }
section { margin-top:1.2rem }
section p { margin-bottom:1rem; font-size:.87rem }
.stat { display:grid; grid-template-columns: minmax(21rem,36%) 1fr 4rem 1.3rem; gap:1.3rem; align-items:center; padding:1rem .2rem; border-bottom:1px solid #edf0f3 }
.stat:last-child { padding-bottom:.25rem; border:0 }
.stat b { text-align:right; font-size:1.04rem }
.stat svg { color:#74889b }
.stat:hover,.back:hover { color:#b64a0c }
.track,i { display:block; height:.5rem; border-radius:1rem; background:#edf1f5 }
i { background:#597e9c }
.stat:hover i { background:#f36f21 }
td,th { padding:1rem; border:0; color:inherit }
@media print {
  .reports { width:100%; margin:0 }
  button,.back,.stat svg { display:none }
  section { box-shadow:none }
}
</style>
