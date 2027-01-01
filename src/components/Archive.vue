<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from 'vue'
import { allDocuments, canView, documents, formatDate, includesText, visibleDocument, type DocumentRow } from '../documents'
import { accessLost, activeUsers, asList, errorText, me, online, request, userName } from '../users'
import { fromServer } from '../server'
import { incomingStatus } from '../incoming'
import { fetchWorkflow } from '../workflow'

defineEmits<{open:[row:DocumentRow]}>()
const defaults = {q:'',from:'',to:'',type:'',author:'',reviewer:'',status:'',scope:'metadata'}
const form = reactive({...defaults})
const applied = ref({...defaults})
const columns = {number:'Номер',date:'Дата',subject:'Название',due:'Срок'}
const sort = ref<keyof typeof columns>('date')
const desc = ref(true)
const size = ref(10)
const page = ref(0)
const busy = ref(false)
const error = ref('')
const remote = ref<DocumentRow[]>([])
const ended = ref(false)
const offset = ref(0)
let sequence = 0
onUnmounted(() => sequence++)
const statuses = computed(() => [...new Set(['Черновик','На согласовании','На повторном согласовании',
  'Требует доработки','Согласован','Зарегистрирован',...documents.value.map(statusOf)])])
const types = computed(() => [...new Set(documents.value.map(r=>r.group))].sort((a,b)=>a.localeCompare(b,'ru')))
const people = computed(() => {
  const names = new Map(activeUsers.value.map(u=>[u.id,u.full_name]))
  for (const row of documents.value) {
    if (row.assignee_id) names.set(row.assignee_id,userName(row.assignee_id))
    for (const s of row.flow?.steps ?? []) names.set(s.user_id,s.full_name || userName(s.user_id))
  }
  return [...names].sort((a,b)=>a[1].localeCompare(b[1],'ru'))
})
function statusOf(r:DocumentRow) {
  return r.status && r.status !== 'Новые' ? r.status : r.flow ? 'На согласовании' : 'Зарегистрирован'
}
function matches(r:DocumentRow) {
  const f = applied.value
  const term = f.q.replace(/^№\s*/,'').trim()
  return (!term || online || [r.id,r.subject].some(v=>includesText(v,term))) &&
    (!f.type || r.group === f.type) && (!f.author || r.assignee_id === f.author) &&
    (!f.reviewer || r.flow?.steps.some(s=>s.user_id === f.reviewer)) &&
    (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) &&
    (!f.status || statusOf(r) === f.status)
}
const result = computed(() => {
  const available = me.value?.delo_backend ? new Set(documents.value.map(r=>r.remoteId)) : undefined
  const rows = (online ? remote.value : documents.value).filter(r=>
    (!available || !r.incoming || available.has(r.remoteId)) && canView(r) && matches(r))
  const key = sort.value === 'number' ? 'id' : sort.value
  return online ? rows : rows.sort((a,b)=>(a[key].localeCompare(b[key],'ru',{numeric:true}) ||
    a.id.localeCompare(b.id,'ru',{numeric:true})) * (desc.value ? -1 : 1))
})
const start = computed(()=>page.value*size.value)
const rows = computed(()=>result.value.slice(start.value,start.value+size.value))
const more = computed(()=>result.value.length > start.value+size.value || (online && !ended.value))

// Scan successive API pages only until the requested page is filled. Unsupported
// filters run after access checks. Never expose the unfiltered server total.
async function fill(target:number) {
  const account = me.value
  if (!account || !online) { page.value=target; return }
  const id = ++sequence
  const current = () => sequence===id && account===me.value
  const f = applied.value
  busy.value=true
  error.value=''
  try {
    while (!ended.value && result.value.length < (target+1)*size.value) {
      const params = new URLSearchParams({sort:sort.value,desc:String(desc.value),limit:String(size.value),
        offset:String(offset.value),search_in:f.scope})
      const q = f.q.replace(/^№\s*/,'').trim()
      if (q) params.set('q',q)
      if (f.from) params.set('date_from',f.from)
      if (f.to) params.set('date_to',f.to)
      if (f.status) params.set('status',f.status)
      const data = await request('/documents?'+params)
      if (!current()) return
      const batch = asList(data,'documents')
      const next:DocumentRow[] = []
      for (const item of batch) {
        if (!current()) return
        const local = allDocuments.value.find(r=>r.remoteId===item.id)
        const candidate = fromServer(item,account)
        if (!account.delo_backend && (candidate.section!=='inbox' || candidate.restricted)) {
          try { candidate.flow = await fetchWorkflow(candidate) }
          catch (e) {
            if (accessLost(e)) continue
            throw e
          }
          if (!current()) return
        }
        if (!canView(candidate)) continue
        // Preserve drafts, files and version snapshots held in the current session.
        const row = local && Number.isInteger(candidate.revision) && local.revision === candidate.revision && local.assignee_id === candidate.assignee_id
          ? local : candidate
        if (!account.delo_backend && row===local && !row.flow?.draft) row.flow = candidate.flow
        const visible = visibleDocument(row)
        if (visible && canView(visible)) next.push(visible)
      }
      if (!current()) return
      if (batch.length && seen.has(batch[0].id)) throw Error('Сервер повторил страницу архива')
      if (batch.length) seen.add(batch[0].id)
      remote.value.push(...next)
      offset.value+=batch.length
      ended.value = !batch.length || (Number.isInteger(data.total) ? offset.value>=data.total : batch.length<size.value)
    }
    page.value = Math.min(target,Math.max(0,Math.ceil(result.value.length/size.value)-1))
  } catch(e) { if (current()) error.value=errorText(e) }
  finally { if (current()) busy.value=false }
}
const seen = new Set<string>()
function search() {
  if (form.from && form.to && form.from>form.to) {
    error.value='Дата начала периода позже даты окончания'
    return
  }
  applied.value={...form}
  page.value=offset.value=0
  ended.value=false
  remote.value=[]
  seen.clear()
  error.value=''
  void fill(0)
}
function cancel() {
  sequence++
  busy.value=false
  error.value='Поиск остановлен. Показаны только загруженные документы.'
}
function order(key:keyof typeof columns) {
  desc.value = key===sort.value ? !desc.value : key==='date'
  sort.value=key
  search()
}
function reset() {
  Object.assign(form,defaults)
  sort.value='date'
  desc.value=true
  search()
}
search()
</script>
<template>
  <main class="workspace panel archive">
    <h2>Архив документов</h2>
    <form @submit.prevent="search">
      <fieldset :disabled="busy">
        <label class="wide">Поиск<input class="control" type="search" v-model.trim="form.q" :placeholder="form.scope==='metadata'?'Номер или название':'Введите текст'"/></label>
        <label>Дата с<input class="control" type="date" v-model="form.from"/></label>
        <label>Дата по<input class="control" type="date" v-model="form.to"/></label>
        <label>Тип документа<select class="control" v-model="form.type"><option value="">Все типы</option><option v-for="name in types" :key="name">{{ name }}</option></select></label>
        <label>Статус<select class="control" v-model="form.status"><option value="">Все статусы</option><option v-for="s in statuses" :key="s">{{ s }}</option></select></label>
        <label v-for="field in (['author','reviewer'] as const)" :key="field">{{ field==='author'?'Инициатор':'Визирующий' }}
          <select class="control" v-model="form[field]"><option value="">Все сотрудники</option><option v-for="[id,name] in people" :key="id" :value="id">{{ name }}</option></select>
        </label>
        <label v-if="online">Область поиска<select class="control" v-model="form.scope">
          <option value="metadata">Реквизиты</option><option value="files">{{me?.delo_backend ? 'Имя файла и текст TXT, MD, CSV (до 1 МБ)' : 'Содержимое файлов'}}</option><option value="all">Реквизиты и файлы</option>
        </select></label>
        <div class="actions"><button type="button" class="action" @click="reset">Сбросить</button><button class="action active">Найти документы</button></div>
      </fieldset>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="pager">
      <span>{{ busy?'Поиск…': online && !ended ? 'Найдено не менее '+result.length : 'Найдено — '+result.length }}</span>
      <button v-if="busy" class="action" @click="cancel">Остановить поиск</button>
      <label>Строк на странице <select class="control" v-model="size" :disabled="busy" @change="search"><option v-for="n in [10,25,50,100]" :key="n" :value="n">{{n}}</option></select></label>
      <button class="action" :disabled="busy || !page" @click="page--">Назад</button>
      <span>Страница {{ page+1 }}</span>
      <button class="action" :disabled="busy || !more" @click="fill(page+1)">Далее</button>
    </div>
    <table>
      <thead><tr>
        <th v-for="(label,key) in columns" :key="key" :aria-sort="sort===key ? (desc?'descending':'ascending') : 'none'">
          <button :disabled="busy" @click="order(key)">{{ label }} {{ sort===key ? (desc?'▼':'▲') : '' }}</button>
        </th>
        <th>Тип документа</th><th>Инициатор</th><th>Статус</th><th>Версия</th>
      </tr></thead>
      <tbody><tr v-for="r in rows" :key="r.remoteId || r.id" @click="$emit('open',r)">
        <td><button>{{r.id}}</button></td><td>{{formatDate(r.date)}}</td><td>{{r.subject}}</td><td>{{formatDate(r.due)}}</td>
        <td>{{r.group}}</td><td>{{userName(r.assignee_id)}}</td><td>{{r.incoming ? incomingStatus(r) : statusOf(r)}}</td><td>{{r.incoming ? '—' : r.versionNumber ?? (r.previous?.length ?? 0)+1}}</td>
      </tr></tbody>
    </table>
    <p v-if="!rows.length && !busy && !error" class="empty">Документы не найдены</p>
  </main>
</template>
<style scoped>
fieldset { padding:1rem; border:0; margin:0; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.65rem 1rem; align-items:end }
.wide { grid-column:span 2 }
fieldset label { color:var(--blue) }
.control { display:block; width:100%; margin-top:.32rem; height:2rem }
.actions { grid-column:-2/-1 }
.pager { display:flex; align-items:center; gap:.7rem; border-top:1px solid var(--line); padding:.55rem 1rem }
.pager span:first-child { margin-right:auto }
.pager select { display:inline; width:5rem; margin:0 }
table { font-size:.94rem }
tbody tr { cursor:pointer }
td { overflow-wrap:anywhere; max-width:18rem; padding:.7rem .4rem }
td:nth-child(3) { width:27% }
td:nth-child(2),td:nth-child(4) { white-space:nowrap }
td button { color:var(--blue) }
</style>
