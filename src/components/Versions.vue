<script setup lang="ts">
import {computed,ref,onMounted} from 'vue'
import {canView,type DocumentRow} from '../documents'
import {asList,me,request,errorText,online,userName} from '../users'
import {decisions,docUrl,dueDate,parseWorkflow,stepName,timestamp} from '../workflow'
import {readFiles} from '../attachments'
import Modal from './Modal.vue'

const props=defineProps<{row:DocumentRow}>()
const emit=defineEmits<{close:[];select:[row:DocumentRow]}>()
const latest=computed(()=>props.row.versionNumber ?? (props.row.previous?.length ?? 0)+1)
const actor=me.value
const busy=ref(false)
const error=ref('')
const historyError=ref('')
const snapshots=ref<{number:number; data:any}[]>([])
const events=ref<{time:string;actor:string;action:string}[]>([])
const labels:Record<string,string>={submit:'Отправка на согласование',version:'Новая версия',view:'Просмотр',create:'Создание',new_version:'Новая версия',upload:'Добавление файла',
  decision:'Решение',start:'Отправка на согласование',read:'Просмотр',update:'Изменение'}
const local=computed(()=>[...props.row.previous??[],props.row].map((r,i)=>({...r,number:r.versionNumber ?? i+1})).reverse())
async function refresh() {
  if (!online || busy.value || !canView(props.row)) return
  busy.value=true
  error.value=historyError.value=''
  const url=docUrl(props.row)
  const [versions,history]=await Promise.allSettled([request(url+'/versions'),request(url+'/history')])
  try {
    if (versions.status==='rejected') throw versions.reason
    const records=asList(versions.value,'versions')
    if (records.length && !props.row.versionNumber)
      throw Error('Сервер не указал номер текущей версии. Нельзя определить предыдущие редакции.')
    snapshots.value=records.map(data=>({number:Number(data.version_number ?? data.version ?? data.number),data}))
      .filter(v=>Number.isSafeInteger(v.number) && v.number>0 && v.number<latest.value && !local.value.some(r=>r.number===v.number))
      .sort((a,b)=>b.number-a.number)
  } catch(e) { error.value=errorText(e) }
  try {
    if (history.status==='rejected') throw history.reason
    events.value=asList(history.value,'history').map(e=>({
      time:e.created_at || e.timestamp,actor:userName(e.user_id ?? e.actor_id),
      action:Object.hasOwn(labels,e.action)?labels[e.action]:'Изменение проекта'
    }))
  } catch(e) { historyError.value=errorText(e) }
  busy.value=false
}
onMounted(refresh)
async function open(data:any,number:number) {
  if (busy.value || !canView(props.row) || actor!==me.value) return
  busy.value=true
  error.value=''
  try {
    const s=data.snapshot ?? data
    const attachments=s.attachments ?? data.attachments
    if (!Array.isArray(attachments) || !(s.title || s.subject) || !s.date || !s.due ||
        (data.document_id && data.document_id!==props.row.remoteId))
      throw Error('Сервер не передал снимок реквизитов и вложений этой версии.')
    const steps=s.reviewers ?? s.workflow?.steps ?? s.steps
    const flow=Array.isArray(steps) ? parseWorkflow({steps,status:'closed'}) : undefined
    const snapshot:DocumentRow={...props.row,files:[],previous:undefined,flow,versionNumber:number,
      group:s.group ?? props.row.group,status:s.status || 'Закрытая версия',date:s.date,due:dueDate(s),
      resolution:s.resolution ?? '',author:s.author,subject:s.subject ?? s.title,deadline:s.deadline ?? s.due_at,details:{description:s.description ?? '',note:s.note ?? ''}}
    if (!canView(snapshot)) throw Error('Недостаточно данных для проверки доступа к версии.')
    await readFiles(snapshot,{attachments})
    if (me.value===actor && canView(props.row)) emit('select',snapshot)
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
</script>
<template>
  <Modal title="История проекта" @close="emit('close')">
    <div class="versions">
      <div v-for="r of local" :key="r.number" class="record">
        <b>Версия {{r.number}} · {{r.status}}</b>
        <p>{{r.subject}} · Файлов — {{r.files.length}}</p>
        <div v-for="s of r.flow?.steps" :key="s.user_id">
          <span>{{stepName(s)}} · {{s.decision?decisions[s.decision]:r.number===latest?'Нет ответа':'Задание закрыто'}}</span>
          <span v-if="s.source_version_number"> · согласие из версии {{s.source_version_number}}</span>
          <p v-if="s.first_viewed_at">Открыто {{timestamp(s.first_viewed_at)}}</p>
          <p v-for="(vote,i) of s.history" :key="i">{{vote.decided_at && timestamp(vote.decided_at)}} · {{decisions[vote.decision]}} {{vote.comment}}</p>
          <p v-if="s.decided_at">{{timestamp(s.decided_at)}} {{s.comment}}</p>
        </div>
      </div>
      <template v-if="online">
        <button class="action" v-for="s of snapshots" :key="s.number" :disabled="busy" @click="open(s.data,s.number)">Открыть версию {{s.number}}</button>
        <p v-if="error" role="alert">{{error}}</p>
        <h3>Действия по проекту</h3>
        <p v-for="(e,i) of events" :key="i">{{e.time && timestamp(e.time)}} · {{e.actor}} · {{e.action}}</p>
        <p v-if="historyError" role="alert">{{historyError}}</p>
        <p v-if="busy">Загрузка…</p>
        <button class="action" :disabled="busy" @click="refresh">Обновить</button>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.versions { width:46rem; max-width:90vw; padding:1rem; line-height:1.55; overflow-wrap:anywhere }
.record { margin-bottom:.8rem; border-bottom:1px solid var(--line); padding-bottom:.6rem }
.record div { background:var(--subtle); border-radius:var(--radius); padding:.4rem; margin:.2rem 0 }
.record div p { font-size:.9em }
.action { margin:.3rem }
</style>
