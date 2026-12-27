<script setup lang="ts">
import { computed, ref, shallowRef, onMounted } from 'vue'
import { PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { dateAt, allDocuments, formatDate, type DocumentRow } from '../documents'
import { me, connected, canCreateProject, online, errorText, userName } from '../users'
import { createDocument, updateDocument } from '../server'
import { accepted, owner, participants, start, stepName, syncWorkflow } from '../workflow'
import { saveFiles } from '../attachments'
import { listGroups, type Group } from '../catalog'
import { recordEvent } from '../audit'
import { fileSize } from '../files'
import Modal from './Modal.vue'
import Attachments from './Attachments.vue'
import ReviewerFields from './ReviewerFields.vue'

const props = defineProps<{row?:DocumentRow}>()
const emit = defineEmits<{ close: []; created: [row: DocumentRow] }>()
const initiator = me.value!
const saved = shallowRef(props.row)
const repeat = !!props.row?.flow?.draft && !!props.row.flow.steps.length
const carried = props.row?.flow?.steps.filter(accepted) ?? []
const initialReviewers = repeat ? props.row!.flow!.steps.filter(s => !s.decision).map(s => s.user_id) :
  props.row?.draftReviewers ?? []
const reviewers = ref([...initialReviewers])
const initialFiles = [...(props.row?.files ?? [])]
const files = shallowRef([...initialFiles])
const date = ref(props.row?.date ?? dateAt())
const subject = ref(props.row?.subject ?? '')
const description = ref(props.row?.details?.description ?? '')
const note = ref(props.row?.details?.note ?? '')
const reviewDays = ref(props.row?.reviewDays ?? 3)
const daysLabel = computed(() => {
  const plural = new Intl.PluralRules('ru').select(reviewDays.value)
  return plural === 'one' ? 'день' : plural === 'few' ? 'дня' : 'дней'
})
const busy = ref(false)
const collapsed = ref(false)
const confirming = ref(false)
const leaving = ref(false)
const error = ref('')
const progress = ref('')
const retry = ref<'save'|'send'>()
const groups = ref<Group[]>([])
const group = ref(props.row?.group ?? '')
const initialGroup = ref(group.value)
const catalogBusy = ref(false)
const catalogError = ref('')
async function loadTypes() {
  if (props.row) return
  catalogBusy.value=true
  catalogError.value=''
  try {
    groups.value=await listGroups()
    group.value=groups.value.find(t=>t.name==='Заявки')?.name ?? groups.value[0]?.name ?? ''
    initialGroup.value=group.value
    if (!group.value) catalogError.value='Нет доступных типов. Уточните права регистрации у администратора.'
  } catch(e) { catalogError.value='Не удалось загрузить типы документов. '+errorText(e) }
  finally { catalogBusy.value=false }
}
onMounted(loadTypes)
const number = computed(() => {
  if (saved.value) return saved.value.id
  const type=groups.value.find(t=>t.name===group.value)
  if (online || !type) return 'Авто'
  return type.number_format.replaceAll('{prefix}',type.prefix).replaceAll('{counter}',String(100+allDocuments.value.length)).replaceAll('{year}',date.value.slice(0,4))
})
const version = props.row?.versionNumber ?? (props.row?.previous?.length ?? 0)+1
const values = () => JSON.stringify([subject.value,description.value,note.value,date.value,reviewDays.value,reviewers.value])
const initialValues = values()
const dirty = computed(() => group.value !== initialGroup.value || initialValues !== values() || files.value.length !== initialFiles.length ||
  files.value.some((f,i) => f !== initialFiles[i]))
const total = computed(() => fileSize(files.value.reduce((sum,f) => sum + f.size,0)))

function close() {
  if (busy.value) return
  if (dirty.value || retry.value) leaving.value = true
  else emit('close')
}
function validate(send:boolean) {
  if (me.value !== initiator || (saved.value ? !owner(saved.value) || saved.value.flow?.closed ||
    (saved.value.flow && !saved.value.flow.draft) : !canCreateProject.value)) throw Error('Редактирование недоступно')
  if (!group.value) throw Error('Выберите тип документа')
  if (!subject.value.trim()) throw Error('Укажите название проекта')
  if (!date.value) throw Error('Укажите дату проекта')
  if (!Number.isInteger(reviewDays.value) || reviewDays.value<1 || reviewDays.value>3650)
    throw Error('Укажите срок ознакомления в целых днях от 1 до 3650')
  if (!send) return []
  return participants(reviewers.value.map(user_id => ({user_id})), reviewDays.value)
}
function check() {
  error.value = ''
  collapsed.value = false
  try {
    validate(true)
    confirming.value = true
  } catch (e) { error.value = errorText(e) }
}
async function submit(send:boolean) {
  if (busy.value) return
  confirming.value = leaving.value = collapsed.value = false
  busy.value = true
  error.value = ''
  retry.value = undefined
  try {
    validate(send)
    const changes = {
      date:date.value,subject:subject.value.trim(),reviewDays:reviewDays.value,
      due:online && !connected.value ? dateAt(reviewDays.value) : '',details:{description:description.value.trim(),note:note.value.trim()},
      draftReviewers:repeat ? undefined : [...reviewers.value],
    }
    const existing = !!saved.value
    if (!saved.value) {
      const row:DocumentRow = {...changes,assignee_id:initiator.id,id:number.value,restricted:true,kind:'Проекты',
        group:group.value,sender:initiator.full_name,files:[],section:'projects',status:'Черновик',unread:true,resolution:''}
      progress.value = 'Создание проекта…'
      const result = online ? await createDocument(row,initiator) : row
      if (me.value !== initiator) return
      const known = result.remoteId && allDocuments.value.find(row=>row.remoteId===result.remoteId)
      if (known) saved.value = known
      else {
        allDocuments.value.unshift(result)
        saved.value = allDocuments.value[0]
      }
      recordEvent('create')
    }
    const row = saved.value
    if (online) {
      if (!row.revision) await syncWorkflow(row)
      if ((connected.value && existing) || row.subject !== changes.subject || row.due !== changes.due) {
        progress.value = 'Сохранение реквизитов…'
        const extra = connected.value ? {...changes.details,date:changes.date,review_days:changes.reviewDays,draft_reviewers:changes.draftReviewers} : {}
        await updateDocument(row,{subject:changes.subject,due:changes.due,...extra})
      }
      Object.assign(row,changes)
      await saveFiles(row,files.value,message => progress.value = message)
    } else Object.assign(row,changes,{files:[...files.value]})
    if (!online) for (const file of files.value) {
      if (!initialFiles.includes(file)) recordEvent('upload',file.size)
    }
    if (send) {
      const people = validate(true)
      progress.value = 'Отправка на согласование…'
      await start(row,people)
      row.draftReviewers = undefined
      recordEvent('submit')
    }
    emit('created',row)
  } catch (e) {
    error.value = errorText(e)
    if (online && saved.value && !saved.value.flow?.closed && (!saved.value.flow || saved.value.flow.draft)) {
      error.value += ' Проект № '+saved.value.id+' уже создан. Проверьте вложения перед отправкой.'
      retry.value = send ? 'send' : 'save'
    }
  } finally { busy.value = false; progress.value = '' }
}
</script>
<template>
  <Modal badge="П" :title="'Проект № ' + number + ' от ' + (date ? formatDate(date) : '—') + ' · Версия ' + version" @close="close">
    <div class="project" :class="{collapsed}">
      <div class="tools">
        <button title="Переключить панель сведений" @click="collapsed=!collapsed"><PanelLeftOpen v-if="collapsed"/><PanelLeftClose v-else/></button>
        <button :disabled="busy" @click="submit(false)">Сохранить черновик</button>
        <button class="send" :disabled="busy" @click="check">{{ repeat ? 'На повторное согласование' : 'На согласование' }}</button>
        <button :disabled="busy" @click="close">Отмена</button>
        <span>Файлов — {{ files.length }} · {{ total }}</span>
      </div>
      <aside><button class="active" @click="collapsed=false">Основные</button></aside>
      <div v-show="!collapsed" class="left">
        <div v-if="error" role="alert">{{ error }}
          <button v-if="retry" class="action" @click="retry==='send' ? check() : submit(false)">Повторить</button>
        </div>
        <p v-if="progress" role="status">{{ progress }}</p>
        <form @submit.prevent="check">
          <p v-if="catalogError" role="alert">{{ catalogError }} <button type="button" class="action" @click="loadTypes">Повторить</button></p>
          <fieldset :disabled="busy">
            <div class="meta">
              <label>Тип документа<select class="control" v-model="group" :disabled="!!saved || catalogBusy">
                <option v-if="saved">{{saved.group}}</option>
                <option v-else-if="catalogBusy" value="">Загрузка…</option>
                <option v-else v-for="type in groups" :key="type.name">{{type.name}}</option>
              </select></label>
              <label>Дата проекта<input class="control" type="date" v-model="date" :readonly="!!saved" /></label>
            </div>
            <label class="line">Инициатор проекта
              <input class="control" readonly :value="initiator.full_name"/>
            </label>
            <label>Название проекта<input class="control" v-model="subject" required maxlength="2000" placeholder="Например, закупка расходных материалов"/></label>
            <label>Содержание<textarea class="control" v-model="description" rows="3" maxlength="10000"/></label>
            <label>Примечание<textarea class="control" v-model="note" rows="2" maxlength="10000"/></label>
            <label class="line due">Общий срок ознакомления
              <input type="number" class="control" v-model.number="reviewDays" min="1" max="3650" step="1" aria-label="Срок ознакомления" />
              <span>{{ daysLabel }} с момента отправки</span>
            </label>
            <ReviewerFields v-if="!repeat" v-model="reviewers"/>
            <template v-else>
              <b>Повторное согласование</b>
              <p v-for="id in reviewers" :key="id">{{ userName(id) }}</p>
              <p v-for="s in carried" :key="s.user_id">{{ stepName(s) }} · согласовано в версии {{ s.source_version_number }}</p>
            </template>
            <p class="hint" v-if="online && !connected">До отправки список визирующих и срок хранятся в этой вкладке. Содержание и примечание недоступны на сервере. Вложения загружаются при сохранении или отправке.</p>
            <p class="hint" v-else-if="!online">Демонстрационный режим. Проект и вложения доступны до перезагрузки страницы.</p>
          </fieldset>
        </form>
      </div>
      <Attachments type="РКПД" :files="files" :readonly="busy" @change="files=$event"/>
    </div>
    <Modal v-if="confirming" title="Проверка перед отправкой" @close="confirming=false">
      <div class="confirm">
        <b>{{ subject }} · версия {{ version }}</b>
        <p>Срок ознакомления — {{ reviewDays }} {{ daysLabel }} с момента отправки на согласование</p>
        <h4>Получат задание ({{ reviewers.length }})</h4>
        <p v-for="id in reviewers" :key="id">{{ userName(id) }}</p>
        <h4 v-if="carried.length">Уже согласовали</h4>
        <p v-for="s in carried" :key="s.user_id">{{ stepName(s) }} · версия {{ s.source_version_number }}</p>
        <h4>Вложения ({{ files.length }}) · {{ total }}</h4>
        <p v-for="(file,i) in files" :key="i">{{ file.name }} · {{ fileSize(file.size) }}</p>
        <p v-if="!files.length">Файлы не приложены.</p>
        <p v-if="online && !connected && (description.trim() || note.trim())" role="alert">Содержание и примечание сохранятся только в этой вкладке. Визирующие получат название и файлы.</p>
        <p class="hint">После отправки изменить реквизиты и файлы этой версии будет нельзя.</p>
        <div class="actions">
          <button class="action" @click="confirming=false">Вернуться к проекту</button>
          <button class="action send" :disabled="busy" @click="submit(true)">Отправить на согласование</button>
        </div>
      </div>
    </Modal>
    <Modal v-if="leaving" title="Сохранить изменения?" @close="leaving=false">
      <div class="confirm">
        <p>{{ online && retry ? 'Часть данных уже сохранена на сервере.' : 'В проекте есть несохранённые изменения.' }}</p>
        <div class="actions">
          <button class="action" @click="leaving=false">Продолжить работу</button>
          <button class="action" @click="$emit('close')">Закрыть без сохранения</button>
          <button class="action" @click="submit(false)">Сохранить черновик</button>
        </div>
      </div>
    </Modal>
  </Modal>
</template>
<style scoped>
.project { display:grid; grid-template:3.25rem minmax(0,1fr) / 3.25rem minmax(0,1fr) 50%; min-height:0; font-size:.94rem }
.collapsed { grid-template-columns:3.25rem minmax(0,1fr) }
.tools,aside { background:var(--subtle) }
.tools { display:flex; grid-column:1/-1; border-bottom:1px solid #ccc }
.tools button { padding:0 1rem; border-right:1px solid var(--line) }
.tools button:first-child { width:3.25rem; padding:0 }
.tools button:enabled:hover,.send { background:var(--selection) }
.tools span { margin:auto 1rem auto auto; color:#555 }
aside button { writing-mode:vertical-rl; transform:rotate(180deg); width:100%; height:8rem }
.left { min-height:0; display:flex; flex-direction:column }
.left [role] { padding:.65rem 1rem; background:#fceeee; overflow-wrap:anywhere }
form { overflow:auto; padding:.9rem 1.15rem }
fieldset { border:0; min-width:0; margin:0; padding:0 }
.meta { display:grid; grid-template-columns:1fr 1fr; gap:1rem }
label { display:block; margin-bottom:.65rem; color:var(--blue) }
.control { display:block; width:100%; margin-top:.22rem; padding:.28rem .4rem }
.line { display:flex; gap:.65rem; align-items:center; white-space:nowrap }
.line input { flex:1; margin:0 }
input[readonly] { background:var(--subtle); border-color:var(--line) }
.due input { min-width:5rem; max-width:6rem }
.due { flex-wrap:wrap; border-top:1px solid var(--line); padding-top:.7rem }
.hint { color:#666; font-size:.92em; margin-top:.85rem; line-height:1.35 }
textarea { resize:vertical }
.confirm { width:min(41rem,90vw); padding:1.2rem; line-height:1.55; overflow-wrap:anywhere }
.confirm h4,.actions { margin:1rem 0 .2rem }
</style>
