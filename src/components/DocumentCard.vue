<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { ChevronRight, PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { canView, formatDate, type DocumentRow } from '../documents'
import {recordEvent} from '../audit'
import Versions from './Versions.vue'
import Registration from './Registration.vue'
import { readFiles } from '../attachments'
import ApprovalSheet from './ApprovalSheet.vue'
import { ApiError, accessLost, errorText, me, online, userName, writable } from '../users'
import { syncWorkflow, markViewed, canRevise, createVersion, editableStep, accepted, approved, stepName, owner } from '../workflow'
import { updateDocument } from '../server'
import PrintProject from './PrintProject.vue'
import Modal from './Modal.vue'
import Attachments from './Attachments.vue'

const props = defineProps<{ row: DocumentRow }>()
const emit = defineEmits<{ close: []; update: [row: DocumentRow] }>()
const confirming = ref(false)
const voting = ref(false)
const type = computed(() => props.row.section === 'inbox' ? 'РК' : 'РКПД')
const tab = ref('Краткие сведения')
const tabs = ['Краткие сведения', 'Основные', 'Визы', 'Поручения']
const editing = ref(false)
const editingDraft = ref(false)
function savedDraft() {
  editingDraft.value = false
  show('Краткие сведения')
}
const resolution = ref(props.row.resolution)
const due = ref(props.row.due)
const collapsed = ref(false)
const loading = ref(online)
const saving = ref(false)
const error = ref('')
async function refresh() {
  error.value = ''
  loading.value = true
  try {
    if (online && (me.value?.delo_backend || !props.row.flow?.closed)) {
      const detail = await syncWorkflow(props.row)
      if (!canView(props.row)) return
      await readFiles(props.row,detail)
    }
    loading.value = false
    await markViewed(props.row)
  } catch (e) {
    if (accessLost(e)) emit('close')
    else error.value = errorText(e)
  }
}
function conflict() {
  loading.value=true
  error.value='Данные изменились. Обновите карточку и проверьте версию перед повторным решением.'
}
onMounted(refresh)
const history = computed(() => props.row.previous ?? [])
const version = ref(history.value.length)
const versionsOpen=ref(false)
const snapshot=ref<DocumentRow>()
const current = computed(() => !snapshot.value && version.value === history.value.length)
const displayed = computed(() => snapshot.value ?? (current.value ? props.row : {...props.row,...history.value[version.value]}))
const number = computed(()=>displayed.value.versionNumber ?? version.value+1)
const locked = computed(() => loading.value || saving.value || voting.value)
const canEditFiles = computed(() => current.value && !locked.value && (type.value === 'РК' ? writable.value :
  owner(props.row) && (!props.row.flow || props.row.flow.draft) && !props.row.flow?.closed))
const canIssue = computed(() => current.value && canRevise(props.row))
const carried = computed(() => props.row.flow?.steps.filter(accepted) ?? [])
const required = computed(() => props.row.flow?.steps.filter(s => !accepted(s)) ?? [])
function patch(fields: Partial<DocumentRow>) {
  for (const file of fields.files ?? []) if (!props.row.files.includes(file)) recordEvent('upload',file.size)
  emit('update', { ...props.row, ...fields }) }
function show(name: string) { tab.value = name; editing.value = false; collapsed.value = false }
async function save() {
  saving.value = true
  error.value = ''
  try {
    const changes: Partial<DocumentRow> = editing.value ? { resolution: resolution.value, due: due.value } : {}
    if (online) await updateDocument(props.row,changes)
    patch(editing.value ? {...changes, author:me.value?.full_name} : changes)
    if (editing.value) show('Поручения')
  } catch (e) { error.value = errorText(e) }
  finally { saving.value = false }
}
async function newVersion() {
  if (!canIssue.value || locked.value) return
  saving.value = true
  error.value = ''
  try {
    await createVersion(props.row)
    version.value = history.value.length
    show('Краткие сведения')
    if (online) await refresh()
  } catch (e) {
    if (e instanceof ApiError && e.status===409) {
      await refresh()
      if (!error.value) error.value='Данные изменились. Новая версия не создана. Карточка обновлена.'
    } else error.value = errorText(e)
  }
  finally { saving.value = false; confirming.value = false }
}
</script>

<template>
  <Registration v-if="editingDraft" :row="row" @close="editingDraft=false" @created="savedDraft" />
  <Modal v-else :badge="type === 'РКПД' ? 'П' : row.kind[0]" :title="type + ' № ' + row.id + ' от ' + formatDate(displayed.date) + ' (' + displayed.group + ')'" @close="!saving && !voting && $emit('close')">
    <div class="card" :class="{ collapsed }">
      <div class="ribbon">
        <button class="toggle" title="Переключить панель сведений" @click="collapsed = !collapsed">
          <PanelLeftOpen v-if="collapsed" /><PanelLeftClose v-else />
        </button>
        <button v-if="type === 'РКПД'" :disabled="!current || locked || !editableStep(row)" @click="show('Визы')">Визировать</button>
        <button v-else :disabled="!writable" @click="show('Поручения'); editing = true">Ввести резолюцию</button>
        <button v-if="canIssue" :disabled="locked" @click="confirming=true">Новая версия</button>
        <button @click="show('Визы')">Лист согласования</button>
        <button v-if="type === 'РКПД' && canEditFiles" @click="editingDraft=true">Изменить черновик</button>
        <button v-if="type==='РКПД'" :disabled="locked" @click="versionsOpen=true">История проекта</button>
        <PrintProject v-if="approved(displayed.flow) && !locked" :row="displayed" :version="number" />
      </div>
      <aside>
        <button :disabled="voting" v-for="name in tabs" :key="name" :class="{ active: tab === name && !collapsed }" @click="show(name)">
          <span>{{ name }}</span>
        </button>
      </aside>
      <div v-show="!collapsed" class="info">
        <div class="divider"><ChevronRight :size="16" /> ≡</div>
        <p v-if="error" role="alert">{{ error }} <button class="action" @click="refresh">Обновить</button></p>
        <p v-if="row.warning" role="alert">{{ row.warning }} <button @click="patch({warning:undefined})">Закрыть</button></p>
        <p v-if="loading && !error">Загрузка…</p>
        <p v-if="tab === 'Основные' && !loading">Инициатор проекта <b>{{ userName(row.assignee_id) }}</b></p>
        <form v-if="editing" @submit.prevent="save">
          <label>Текст поручения<textarea v-model="resolution" rows="8" required /></label>
          <label>Срок: <input v-model="due" type="date" required /></label>
          <div class="actions">
            <button class="action" :disabled="saving || loading">Записать</button>
            <button type="button" class="action" @click="editing = false">Отмена</button>
          </div>
        </form>
        <template v-else>
          <template v-if="tab === 'Основные' || tab === 'Краткие сведения'">
            <span class="status" :class="{approved:approved(displayed.flow)}">{{ displayed.status === 'Новые' || !displayed.status ? (displayed.flow ? 'На согласовании' : 'Зарегистрирован') : displayed.status }}</span>
            <p>Рег. №: <b>{{ row.id }}</b>　 От: {{ formatDate(displayed.date) }}　　 План: {{ displayed.due ? formatDate(displayed.due) : 'После отправки' }}</p>
            <p>
              <template v-if="snapshot">Версия {{ number }} <button class="action" @click="snapshot=undefined; version=history.length">К текущей версии</button></template>
              <label v-else>Версия: <select v-model="version" :disabled="locked"><option v-for="n in history.length+1" :key="n" :value="n-1">{{ n===history.length+1 ? row.versionNumber ?? n : history[n-1]?.versionNumber ?? n }}</option></select></label>
              <span v-if="!current || displayed.flow?.closed"> · Закрытая версия</span>
            </p>
            <div v-if="tab === 'Краткие сведения'" class="line"><span>Инициатор проекта</span><br /><b>{{ userName(row.assignee_id) }}</b></div>
            <p class="line"><span>Название:</span> {{ displayed.subject }}</p>
            <p v-if="displayed.details?.description" class="line multiline"><span>Содержание:</span> {{ displayed.details.description }}</p>
            <p v-if="displayed.details?.note" class="line multiline"><span>Примечание</span> {{ displayed.details.note }}</p>
            <p v-if="tab === 'Основные'"><span>Группа документов:</span> {{ displayed.group }}</p>
          </template>
          <ApprovalSheet v-if="tab === 'Визы' || (tab === 'Краткие сведения' && row.section !== 'inbox')"
                         :key="number" :row="displayed" :compact="tab !== 'Визы'" :readonly="!current || loading || saving" @busy="voting=$event" @conflict="conflict"
                         @open="show('Визы')" @edit="editingDraft=true" />
          <template v-if="tab === 'Поручения' || (tab === 'Краткие сведения' && row.section === 'inbox')">
            <article v-if="displayed.resolution">
              <h3>РУКОВОДСТВО<br />ГЕНЕРАЛЬНЫЙ ДИРЕКТОР</h3>
              <p>{{ userName(row.assignee_id) }} (Отв.)</p><p>{{ displayed.resolution }}</p>
              <p>Срок: <b>{{ displayed.due ? formatDate(displayed.due) : 'После отправки' }}</b></p>
              <p class="plan"><b>{{ displayed.author || me?.full_name }}</b></p>
            </article>
            <p v-else>Нет поручений</p>
          </template>
        </template>
      </div>
      <Attachments :key="number" :type="type" :files="displayed.files" :readonly="!canEditFiles || online" @change="canEditFiles && !online && patch({ files: $event })" />
    </div>
    <Versions v-if="versionsOpen" :row="row" @close="versionsOpen=false" @select="snapshot=$event; versionsOpen=false; show('Краткие сведения')"/>
    <Modal v-if="confirming" title="Создание новой версии" @close="!saving && (confirming=false)">
      <div class="confirm">
        <p>Версия {{ number }} станет доступна только для чтения. Файлы будут скопированы в черновик версии {{ number+1 }}.</p>
        <h4>Сохранятся согласия</h4>
        <p v-if="!carried.length">Пока никто не согласовал</p>
        <p v-for="step in carried" :key="step.user_id">{{ stepName(step) }} · версия {{ step.source_version_number ?? number }}</p>
        <h4>Получат задание после отправки</h4>
        <p v-for="step in required" :key="step.user_id">{{ stepName(step) }} · {{ step.decision ? 'отказ' : 'нет ответа' }}</p>
        <div class="actions">
          <button class="action" :disabled="saving" @click="confirming=false">Отмена</button>
          <button class="action" :disabled="saving" @click="newVersion">Создать версию</button>
        </div>
      </div>
    </Modal>
  </Modal>
</template>

<style scoped>
.multiline { white-space:pre-wrap }
.card { min-height: 0; min-width: 0; display: grid; grid-template: 3.35rem minmax(0, 1fr) / 3.25rem minmax(0,1fr) 50%; font-size: 1rem; color: #242424; overflow-wrap: anywhere }
.collapsed { grid-template-columns: 3.25rem minmax(0,1fr) }
.ribbon { grid-column: 1 / -1; display: flex; border-bottom: 1px solid #ccc }
.ribbon, aside { background: var(--subtle) }
.ribbon > button, aside button { width: 8.85rem; border-right: 1px solid var(--line); padding: 0 .45rem; color: #474747 }
.ribbon .toggle { width: 3.25rem }
aside { overflow: auto; scrollbar-width: thin }
aside button { width: 100%; height: 8.1rem; border-bottom: 1px solid var(--line); display: grid; place-items: center }
aside span { writing-mode: vertical-rl; transform: rotate(180deg); font-size: .94rem }
button:enabled:hover { background: var(--selection) }
.info { padding: .6rem 1.35rem; overflow: auto }
.info p { margin: .35rem 0 }
.line,.divider { border-bottom: 1px solid var(--line); padding-bottom: .28rem; line-height: 1.38 }
.divider { display: flex; align-items: center; margin-bottom: .75rem }
.info span { color: var(--blue) }
.info .status { background: #5b7189; border-radius:var(--radius); color: white; padding: .24rem .46rem; display: inline-block }
.info .approved { background: #347950 }
label + label { margin-left: 1.3rem }
.confirm { padding:1.3rem; max-width:35rem; line-height:1.5 }
.confirm h4 { margin:1em 0 .25em }
.confirm .actions { margin-top:1.2rem }
.plan { text-align: right }
article { background: white; border: 1px solid #ccc; padding: 1.5rem; margin: 1rem 0 }
.info article p { margin: 1.4rem 0; white-space: pre-wrap }
h3 { text-align: center; font-size: 1em }
textarea { width: 100%; margin: .6rem 0 }
</style>
