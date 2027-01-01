<script setup lang="ts">
import { computed, watch, onMounted, onUnmounted, reactive, ref, shallowRef, toRaw } from 'vue'
import { Plus, X, History } from '@lucide/vue'
import { allDocuments, dateAt, type DocumentRow } from '../documents'
import { ApiError, activeUsers, canCreateProject, errorText, me, connected, request, online, userName } from '../users'
import { linkKey, acknowledge, correspondent, distribute, incomingStatus, instruction, unread, type Incoming } from '../incoming'
import { recordEvent } from '../audit'
import { readFiles } from '../attachments'
import { confirmRead, fromServer } from '../server'
import { docUrl, timestamp } from '../workflow'
import Attachments from './Attachments.vue'
import Modal from './Modal.vue'
import DocumentLinks from './DocumentLinks.vue'
import ReviewerFields from './ReviewerFields.vue'

import type { Group } from '../catalog'
const props=defineProps<{selection?:{group:Group;date:string};row?:DocumentRow; ancestors?:string[]}>()
const linked=ref<DocumentRow>()
const linkQuery=ref('')
const path=computed(()=>[...(props.ancestors ?? []),...(props.row ? [linkKey(props.row)] : [])])
const emit=defineEmits<{close:[]; saved:[row:DocumentRow]}>()
const actor=me.value!
const original=props.row
const kind=original?.kind ?? props.selection?.group.kind ?? 'Входящие'
const cardTitle=kind==='Входящие' ? 'Входящий документ' : kind==='Исходящие' ? 'Исходящий документ' : kind==='Внутренние' ? 'Внутренний документ' : 'Письмо гражданина'
const owner=computed(()=>canCreateProject.value && me.value===actor && (!original || original.assignee_id===actor.id))
const recallInfo=computed(()=>original?.incoming?.recall)
const reason=ref('')
// A revoked document disappears from the recipient's synchronized workspace.
if (original?.remoteId && connected.value && original.incoming && original.assignee_id!==actor.id) {
  watch(()=>allDocuments.value.some(r=>r.remoteId===original.remoteId), present=>{
    if (!present) emit('close')
  })
}
const sent=computed(()=>!!original?.incoming?.deliveries.length)
const editing=ref(!original)
const writable=computed(()=>owner.value && editing.value && !sent.value)
const files=shallowRef([...(original?.files ?? [])])
let fileList=files.value
const base=reactive({
  id:original?.id ?? (online ? '' : nextNumber(props.selection?.date ?? dateAt())), date:original?.date ?? props.selection?.date ?? dateAt(), due:original?.due ?? '',
  subject:original?.subject ?? '',group:original?.group ?? props.selection?.group.name ?? 'Входящие документы'
})
const data=reactive<Incoming>(original?.incoming ? structuredClone(toRaw(original.incoming)) : {
  executor:'', references:[], copy:'1', access:'Общий', fact:'', composition:'',delivery:'',postalNumber:'',
  correspondents:[{...correspondent(),name:original?.sender ?? ''}],
  content:'', rubrics:'', links:'', note:'', covering:'', addressees:'',
  instructions:original?.resolution ? [{...instruction(),author:original.author ?? '',text:original.resolution,plan:original.due}] : [],
  recipients:[],deliveries:[]
})
if (!online && original && original.assignee_id!==actor.id && (data.personalAccess || data.access!=='Общий')) {
  data.recipients=[actor.id]
  data.addressees=''
  data.instructions=data.instructions.filter(t=>t.executors.includes(actor.id)).map(t=>({...t,executors:[actor.id]}))
}
const accessOptions=['Общий','ДСП']
const deliveryOptions=['e-mail','Почта','Заказное письмо','Нарочно','Курьер','VipNet','Факс','СЭВ','МЭДО']
const dialog=ref<'send'|'leave'|'journal'|'resolution'|'extend'|'recall'>()
const error=ref('')
const fields=ref<HTMLElement>()
const extra=ref<string[]>([])
const recipients=computed(()=>sent.value ? extra.value.filter(id=>!data.recipients.includes(id)) : data.recipients)
const journal=computed(()=>original?.incoming?.deliveries.filter(d=>owner.value || d.userId===actor.id) ?? [])
const values=()=>JSON.stringify([{...base,id:undefined},data])
let initial=values()
const dirty=computed(()=>editing.value && (values()!==initial || files.value.length!==fileList.length ||
  files.value.some((f,i)=>f!==fileList[i])))
const busy=ref(false)
const loaded=ref(!connected.value)
let reservation:string | undefined
let reservedFor=''
const numberSeries=()=>JSON.stringify([base.group,base.date.slice(0,4)])
async function reserveNumber() {
  const result=await request('/incoming/number','POST',{reservation,group:base.group,date:base.date})
  reservation=result.reservation
  base.id=result.number
  reservedFor=numberSeries()
}
async function refreshNumber() {
  if (!online && !original && base.date) base.id=nextNumber(base.date)
  if (original || !connected.value || busy.value || !base.date || !base.group) return
  if (reservedFor===numberSeries() && !error.value) return
  busy.value=true
  error.value=''
  try { await reserveNumber(); loaded.value=true }
  catch(e) { error.value=errorText(e); base.id=''; loaded.value=false }
  finally { busy.value=false }
}
onUnmounted(()=>{
  if (reservation && me.value===actor) void request('/incoming/number/'+reservation,'DELETE').catch(()=>{})
})
onMounted(async()=>{
  if (!connected.value) return
  busy.value=true
  try {
    if (original) {
      const before=original.incoming
      const detail=await request(docUrl(original))
      const fresh=fromServer(detail,actor)
      fresh.files=original.files
      await readFiles(fresh,detail)
      if ((original.revision ?? 0) > (fresh.revision ?? 0)) throw Error('Документ изменился. Откройте его заново.')
      // A receipt can arrive on the socket while the files are downloading.
      if (original.incoming !== before && original.revision === fresh.revision) fresh.incoming=original.incoming
      Object.assign(original,fresh)
      Object.assign(data,structuredClone(toRaw(fresh.incoming)))
      Object.assign(base,{date:fresh.date,due:fresh.due,group:fresh.group,subject:fresh.subject})
      files.value=fresh.files
      fileList=files.value
    }
    if (!original) await reserveNumber()
    initial=values()
    loaded.value=true
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
})
async function read() {
  if (!original || busy.value || !loaded.value) return
  if (!online) return acknowledge(original)
  busy.value=true
  error.value=''
  try { await confirmRead([original]) }
  catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
function close() {
  if (busy.value) return
  if (dirty.value) dialog.value='leave'
  else emit('close')
}
function nextNumber(date:string) {
  const group=props.selection?.group
  const template=(group?.number_format ?? '{prefix}-{counter}').replaceAll('{prefix}',group?.prefix ?? 'В').replaceAll('{year}',date.slice(0,4))
  const used=new Set(allDocuments.value.map(r=>r.id))
  let n=1
  while (used.has(template.replaceAll('{counter}',String(n)))) n++
  return template.replaceAll('{counter}',String(n))
}
const subject=computed(()=>base.subject.trim() || data.content.trim().split('\n')[0].slice(0,200) || files.value[0]?.name || '')
function validate(send:boolean) {
  if ((online && !connected.value) || !owner.value || (!writable.value && !sent.value)) throw Error('Регистрация недоступна')
  if (linkQuery.value.trim()) throw Error('Выберите документ из списка «Связки» или очистите строку поиска.')
  if (!base.date) throw Error('Укажите дату регистрации')
  if (!original && connected.value && (!reservation || reservedFor!==numberSeries()))
    throw Error('Обновите регистрационный номер')
  if (!subject.value) throw Error('Введите название, заполните содержание или добавьте файл')
  if (!online && base.id && allDocuments.value.some(r=>r!==original && (!original?.remoteId || r.remoteId!==original.remoteId) && r.id.toLowerCase()===base.id.toLowerCase()))
    throw Error('Такой номер уже используется. Обновите номер.')
  if (!send) return
  if (!recipients.value.length) throw Error('Добавьте получателей в поле «Кому»')
  if (data.instructions.some(t=>t.executors.some(id=>!data.recipients.includes(id))))
    throw Error('Добавьте исполнителей поручений в поле «Кому», чтобы они получили документ.')
  if (recipients.value.some(id=>!activeUsers.value.some(u=>u.id===id)))
    throw Error('Получатель недоступен. Проверьте список сотрудников.')
}
function check() {
  error.value=''
  try { validate(true); dialog.value='send' }
  catch(e) { error.value=errorText(e); fields.value?.scrollTo(0,0) }
}
async function saveRemote(send:boolean) {
  let result
  if (original && sent.value) {
    result=await request(docUrl(original)+'/distribute','POST',{revision:original.revision,recipients:recipients.value})
  } else {
    const form=new FormData()
    form.append('metadata',JSON.stringify({...base,number:base.id,reservation,subject:subject.value,
      revision:original?.revision,incoming:data,send}))
    for (const file of files.value) form.append('file',file)
    result=await request(original ? docUrl(original)+'/incoming' : '/incoming','POST',form)
    reservation=undefined
  }
  const saved=fromServer(result,actor)
  saved.files=[...files.value]
  Object.assign(data,result.incoming)
  if (original) Object.assign(original,saved)
  const local=allDocuments.value.find(r=>r.remoteId===saved.remoteId)
  if (local) Object.assign(local,saved)
  else allDocuments.value.unshift(saved)
  extra.value=[]
  initial=values()
  fileList=files.value
  editing.value=false
  dialog.value=send?'journal':undefined
  emit('saved',original ?? local ?? allDocuments.value[0])
}
async function recall() {
  if (!original?.incoming || !owner.value || !sent.value || recallInfo.value || busy.value || !reason.value.trim()) return
  busy.value=true
  error.value=''
  try {
    if (online) {
      const result=await request(docUrl(original)+'/recall','POST',{revision:original.revision,reason:reason.value.trim()})
      const saved=fromServer(result,actor)
      Object.assign(original,saved,{files:files.value})
      const local=allDocuments.value.find(r=>r.remoteId===original.remoteId)
      if (local && local!==original) Object.assign(local,saved)
    } else {
      original.incoming.recall={reason:reason.value.trim(),at:new Date().toISOString(),actor:actor.id}
      original.status='Отозван'
      recordEvent('recall')
    }
    dialog.value=undefined
    fields.value?.scrollTo(0,0)
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
async function persist(send:boolean) {
  if (busy.value || !loaded.value) return
  error.value=''
  try {
    validate(send)
    if (connected.value) {
      busy.value=true
      try { await saveRemote(send) } finally { busy.value=false }
      return
    }
    if (original && sent.value) {
      if (!send) return
      distribute(original,recipients.value)
      data.recipients=[...original.incoming!.recipients]
      extra.value=[]
      dialog.value='journal'
      return
    }
    const row:DocumentRow={
      ...base, id:base.id || nextNumber(base.date),subject:subject.value, section:'inbox', kind,
      sender:data.correspondents.map(c=>c.name.trim()).filter(Boolean).join(', '),
      restricted:true, assignee_id:actor.id, author:actor.full_name, unread:false,
      status:'Зарегистрирован',resolution:data.instructions.map(t=>t.text).filter(Boolean).join('\n'),
      incoming:structuredClone(toRaw(data)),files:[...files.value],
    }
    if (send) distribute(row,recipients.value)
    for (const f of row.files) if (!fileList.includes(f)) recordEvent('upload',f.size)
    if (original) Object.assign(original,row)
    else allDocuments.value.unshift(row)
    recordEvent('incoming')
    initial=values()
    fileList=files.value
    editing.value=false
    dialog.value=send?'journal':undefined
    emit('saved',original ?? allDocuments.value[0])
  } catch(e) {
    if (!original && e instanceof ApiError && e.status===409) {
      loaded.value=false
      dialog.value=undefined
    }
    error.value=errorText(e)
    fields.value?.scrollTo(0,0)
  }
}
const resolution=ref(original?.resolution ?? '')
function saveResolution() {
  if (!original || original.incoming || !owner.value || !resolution.value.trim()) return
  original.resolution=resolution.value.trim()
  original.author=actor.full_name
  data.instructions=[{...instruction(),text:original.resolution,author:actor.full_name,plan:base.due}]
  initial=values()
  dialog.value=undefined
}
</script>

<template>
  <Modal :badge="kind[0]" :title="cardTitle+(original ? ' № '+original.id : '')" @close="close">
    <div class="incoming" :inert="busy">
      <div class="toolbar">
        <template v-if="writable">
          <button :disabled="(online && !connected) || !loaded" @click="persist(false)">{{original?'Сохранить':'Зарегистрировать'}}</button>
          <button class="send" :disabled="(online && !connected) || !loaded" @click="check">Отправить на ознакомление</button>
          <button @click="close">Отмена</button>
        </template>
        <template v-else-if="original && loaded">
          <button v-if="owner && !sent" @click="editing=true">Изменить реквизиты</button>
          <button v-if="owner && !original.incoming" @click="dialog='resolution'">Ввести резолюцию</button>
          <button v-if="owner && original.incoming && !sent" class="send" @click="editing=true; check()">Отправить на ознакомление</button>
          <button v-if="owner && sent && !recallInfo && data.access!=='Закрытый'" @click="error=''; dialog='extend'">Добавить получателей</button>
          <button v-if="owner && sent && !recallInfo && (!online || connected)" class="danger" @click="error=''; reason=''; dialog='recall'">Отозвать документ</button>
          <button v-if="unread(original)" class="send" @click="read">Ознакомился</button>
        </template>
        <button v-if="original?.incoming" @click="dialog='journal'"><History :size="16"/>Журнал передачи ({{journal.length}})</button>
        <span>{{original?.incoming ? incomingStatus(original) : original ? original.group : 'Регистрация'}}</span>
      </div>
      <div ref="fields" class="fields">
        <p v-if="recallInfo" class="recalled">Отозван {{timestamp(recallInfo.at)}} · {{userName(recallInfo.actor)}}<br>{{recallInfo.reason}}</p>
        <p v-if="online && !connected" class="hint">Полная карточка и рассылка требуют расширения API. В этом режиме доступно только заполнение без сохранения.</p>
        <p v-else-if="writable && !online" class="hint">Деморежим · данные хранятся до перезагрузки. Без отправки карточка доступна только регистратору.</p>
        <p v-if="busy" class="hint">Обмен данными с сервером…</p>
        <p role="alert" v-if="error && !dialog">{{error}}
          <button v-if="!original && connected && base.group && base.date && (!loaded || reservedFor!==numberSeries())" class="action" @click="refreshNumber">Обновить номер</button>
        </p>
        <fieldset :disabled="!writable">
          <div class="flags">
            <label><input type="checkbox" v-model="data.electronicOriginal">Оригинал в эл. виде</label>
            <label><input type="checkbox" v-model="data.urgent">Срочно</label>
            <label title="Получатели видят только свои поручения и себя в списке получателей"><input type="checkbox" v-model="data.personalAccess">Персон. доступ</label>
          </div>
          <div class="grid registration">
            <label>Рег. №<input :value="base.id" :title="base.id" readonly placeholder="Автоматически"></label>
            <label>От<input v-model="base.date" @change="refreshNumber" type="date" aria-label="Дата регистрации"></label>
            <label>Экз. №<input v-model="data.copy"></label>
            <label>Доступ<select v-model="data.access" aria-label="Доступ" title="Общий — участники видят получателей и поручения. ДСП — получатель видит только свои поручения и себя в списке получателей.">
              <option v-if="!accessOptions.includes(data.access)">{{data.access}}</option>
              <option v-for="name in accessOptions" :key="name">{{name}}</option>
            </select></label>
            <label>План<input v-model="base.due" type="date"></label>
            <label>Факт<input v-model="data.fact" type="date"></label>
          </div>
          <div class="grid identity">
            <label>Группа<input readonly :value="base.group" :title="base.group"></label>
            <label>Вид документа<input v-model.trim="data.documentType" list="incoming-types" maxlength="150" placeholder="Выберите вид"></label>
            <datalist id="incoming-types"><option>Приказ</option><option>Постановление</option><option>Уведомление</option><option>Письмо</option><option>Распоряжение</option></datalist>
            <label>Название<input v-model="base.subject" placeholder="Из содержания или имени файла"></label>
          </div>
          <div class="heading">Корреспонденты ({{data.correspondents.length}})
            <button v-if="writable" @click="data.correspondents.push(correspondent())"><Plus/>Добавить</button>
          </div>
          <div v-for="(c,i) in data.correspondents" :key="i" class="entry sender">
            <div class="inline">
              <label>Корреспондент<input v-model="c.name" placeholder="Организация или ФИО"></label>
              <button v-if="writable && data.correspondents.length>1" :aria-label="'Удалить корреспондента '+(i+1)" @click="data.correspondents.splice(i,1)"><X/></button>
            </div>
            <label>Исх. №<input v-model="c.outgoingNumber"></label>
            <label>Дата<input v-model="c.date" type="date" aria-label="Дата исходящего"></label>
            <label>Подписал<input v-model="c.signedBy"></label>
            <label>Примечание корреспондента<input v-model="c.note"></label>
          </div>
          <div class="grid delivery">
            <label>Состав<input v-model="data.composition"></label>
            <label>Доставка<select v-model="data.delivery" aria-label="Доставка">
              <option value="">Не указана</option>
              <option v-if="data.delivery && !deliveryOptions.includes(data.delivery)">{{data.delivery}}</option>
              <option v-for="name in deliveryOptions" :key="name">{{name}}</option>
            </select></label>
            <label>Почт. №<input v-model="data.postalNumber"></label>
            <label>Исполнитель документа<input v-model.trim="data.executor" maxlength="500" placeholder="ФИО и контакты"></label>
          </div>
          <p v-if="writable" class="hint">Уведомления получат только сотрудники из поля «Кому».</p>
          <ReviewerFields v-if="writable" v-model="data.recipients" label="Кому · на ознакомление" search-label="Найти получателя" :limit="0"/>
          <p v-else class="people">Кому · {{data.recipients.map(userName).join(', ') || 'Не указано'}}</p>
          <label>Содержание<textarea v-model="data.content" rows="3"></textarea></label>
          <div class="grid details">
            <label>Рубрики<input v-model="data.rubrics" placeholder="Через запятую"></label>
            <label v-if="data.links">Ранее указанные связки<input v-model="data.links"></label>
            <label>Сопроводительный документ<input v-model="data.covering" placeholder="Письмо № 45 от 12.03.2026" title="Номер и дата письма, с которым поступил основной документ"></label>
            <label>Адресаты<input v-model="data.addressees" placeholder="Как указано в документе"></label>
          </div>
        </fieldset>
        <DocumentLinks v-model:query="linkQuery" :card="data" :row="original" :path="path" :writable="writable" @open="linked=$event"/>
        <fieldset :disabled="!writable">
          <label>Примечание<textarea v-model="data.note" rows="2"></textarea></label>
          <div class="heading">Поручения ({{data.instructions.length}})
            <button v-if="writable" @click="data.instructions.push(instruction())"><Plus/>Добавить поручение</button>
          </div>
          <article v-for="(task,i) in data.instructions" :key="i" class="entry">
            <div class="inline">
              <label>Автор<input v-model="task.author"></label>
              <button v-if="writable" :aria-label="'Удалить поручение '+(i+1)" @click="data.instructions.splice(i,1)"><X/></button>
            </div>
            <div class="grid three">
              <label>От<input type="date" v-model="task.date" aria-label="Дата поручения"></label>
              <label>План<input type="date" v-model="task.plan" aria-label="План поручения"></label>
              <label>Факт<input type="date" v-model="task.fact" aria-label="Факт поручения"></label>
            </div>
            <label v-if="writable">Текст поручения<textarea v-model="task.text" rows="2"></textarea></label>
            <p v-else>{{task.text}}</p>
            <ReviewerFields v-if="writable" v-model="task.executors" label="Исполнители" search-label="Найти исполнителя" :limit="0"
              @update:model-value="ids=>data.recipients=[...new Set([...data.recipients,...ids])]"/>
            <p v-else-if="task.executors.length">Исполнители · {{task.executors.map(userName).join(', ')}}</p>
          </article>
        </fieldset>
      </div>
      <Attachments :type="cardTitle" :files="files" :readonly="!writable" @change="files=$event"/>
    </div>
    <Modal v-if="dialog==='send' || dialog==='extend'" :title="dialog==='extend'?'Добавить получателей':'Отправка на ознакомление'" @close="dialog=undefined; error=''">
      <div class="popup" :inert="busy">
        <p v-if="busy">Отправка…</p>
        <template v-if="dialog==='extend'">
          <p>Уже отправлено · {{data.recipients.map(userName).join(', ')}}</p>
          <ReviewerFields inline v-model="extra" label="Новые получатели" search-label="Найти получателя" :limit="0"/>
        </template>
        <template v-else>
          <b>{{subject}}</b>
          <p>Кому · {{recipients.map(userName).join(', ')}}</p>
          <p>Файлы · {{files.map(f=>f.name).join(', ') || 'Без вложений'}}</p>
          <p>После отправки изменить реквизиты и файлы нельзя. Можно будет добавить получателей.</p>
        </template>
        <p role="alert" v-if="error">{{error}}</p>
        <div class="actions">
          <button class="action" @click="dialog=undefined; error=''">Назад</button>
          <button class="action active" @click="dialog==='extend'?check():persist(true)">{{dialog==='extend'?'Проверить':'Отправить'}}</button>
        </div>
      </div>
    </Modal>
    <Modal v-if="dialog==='recall'" title="Отозвать документ?" @close="!busy && (dialog=undefined, error='')">
      <form class="popup" @submit.prevent="recall">
        <b>№ {{original?.id}} · {{subject}}</b>
        <p>Доступ к документу и файлам потеряют все получатели ({{journal.length}}). Уже ознакомились {{journal.filter(d=>d.readAt).length}}. Скачанные копии останутся у сотрудников.</p>
        <p>Отзыв необратим. Для повторной отправки потребуется новая регистрация.</p>
        <label>Причина отзыва<textarea v-model="reason" required maxlength="500" rows="3" autofocus :disabled="busy"></textarea></label>
        <p role="alert" v-if="error">{{error}}</p>
        <div class="actions">
          <button type="button" class="action" :disabled="busy" @click="dialog=undefined; error=''">Отмена</button>
          <button class="action danger" :disabled="busy || !reason.trim()">Подтвердить отзыв</button>
        </div>
      </form>
    </Modal>
    <Modal v-if="dialog==='journal'" title="Журнал передачи" @close="dialog=undefined">
      <div class="popup">
        <p v-if="!journal.length">Документ ещё не отправлен.</p>
        <table v-else>
          <thead><tr><th>Сотрудник</th><th>Отправлено</th><th>Ознакомление</th></tr></thead>
          <tbody><tr v-for="d in journal" :key="d.userId">
            <td>{{userName(d.userId)}}</td><td>{{timestamp(d.sentAt)}}</td>
            <td>{{d.readAt ? timestamp(d.readAt) : recallInfo ? 'Отозван до ознакомления' : 'Ожидается'}}</td>
          </tr></tbody>
        </table>
        <div class="actions"><button class="action" @click="dialog=undefined">Закрыть журнал</button></div>
      </div>
    </Modal>
    <IncomingCard v-if="linked" :row="linked" :ancestors="path" @close="linked=undefined"/>
    <Modal v-if="dialog==='resolution'" title="Резолюция" @close="dialog=undefined">
      <div class="popup">
        <label>Текст поручения<textarea rows="4" v-model="resolution"></textarea></label>
        <div class="actions"><button class="action" @click="saveResolution" :disabled="!resolution.trim()">Записать</button></div>
      </div>
    </Modal>
    <Modal v-if="dialog==='leave'" title="Закрыть документ?" @close="dialog=undefined">
      <div class="popup">
        <p>Несохранённые реквизиты и изменения вложений будут потеряны.</p>
        <div class="actions">
          <button class="action" @click="dialog=undefined">Вернуться</button>
          <button class="action" @click="emit('close')">Закрыть без сохранения</button>
        </div>
      </div>
    </Modal>
  </Modal>
</template>

<style scoped>
.incoming { min-height:0; display:grid; grid-template:3.1rem minmax(0,1fr) / 58% 42% }
.toolbar { grid-column:1/-1; display:flex; background:var(--subtle); border-bottom:1px solid var(--line) }
.toolbar button { padding:0 .9rem; border-right:1px solid var(--line) }
.toolbar button:hover,.send { background:var(--selection) }
.danger { color:#a52a23 }
.recalled { padding:.6rem; color:#85241d; background:#fff0ed; border-left:3px solid #ae392d }
.toolbar span { margin:auto 1rem auto auto; color:#516379 }
button { display:flex; align-items:center; gap:.3rem; justify-content:center }
.fields { display:flex; flex-direction:column; gap:.45em; overflow:auto; padding:.6em .85em 1em; font-size:clamp(10px,1rem,14px); container-type:inline-size; scrollbar-width:thin }
.hint { color:#53606e; font-size:.93em }
fieldset { flex:none; min-width:0; padding:0; margin:0; border:0 }
.popup { display:grid; gap:.58rem }
.grid,.entry,fieldset { display:grid; gap:.42em .55em }
.registration { grid-template-columns:minmax(6.7em,1fr) 8.6em 3.6em 5.6em 8.6em 8.6em }
.identity { grid-template-columns:15em 11em minmax(0,1fr) }
.sender { grid-template-columns:minmax(0,1fr) 9em 8.6em }
.sender > label:last-child { grid-column:span 2 }
.delivery { grid-template-columns:5em 12em 10em minmax(0,1fr) }
.details { grid-template-columns:1fr 1.4fr 1.2fr }
.three { grid-template-columns:repeat(3,8.6em) }
@container (width < 44.5em) {
  .registration { grid-template-columns:1fr 9em 9em }
  .registration > label:nth-child(3) { max-width:5em }
  .delivery { grid-template-columns:5em 12em 1fr }
  .delivery > label:last-child { grid-column:1/-1 }
}
@container (width < 39em) {
  .identity,.details { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .identity > label:last-child { grid-column:1/-1 }
}
label { display:flex; flex-direction:column; gap:.15em; color:var(--blue); min-width:0 }
label :is(input,textarea,select) { width:100%; min-width:0; border:1px solid #b3bcc6; padding:.25em .4em; background:white; color:#252d37 }
label :disabled { opacity:1; background:var(--subtle); color:#252d37 }
label :disabled::placeholder { color:transparent }
.flags { display:flex; flex-wrap:wrap; gap:.45rem 1rem }
.flags label { flex-direction:row; align-items:center; gap:.35rem }
.flags input { width:1rem; height:1rem; margin:0 }
textarea { resize:vertical }
.heading,.inline { display:flex; align-items:center; justify-content:space-between; gap:.4rem }
.inline label { flex:1 }
.heading { color:var(--blue); font-weight:bold; padding:.22em 0; border-bottom:1px solid var(--line) }
.heading svg,.inline svg { width:1.15rem; height:1.15rem }
.entry { padding:.45em .55em; background:var(--subtle); border-radius:var(--radius) }
.entry :disabled { background:var(--paper) }
.popup { width:min(45rem,85vw); padding:1.25rem; gap:1rem; line-height:1.45 }
p,.popup { overflow-wrap:anywhere; white-space:pre-line }
</style>
