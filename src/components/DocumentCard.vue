<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { ChevronRight, PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { dateAt, formatDate, kindOf, type DocumentRow } from '../documents'
import ApprovalSheet from './ApprovalSheet.vue'
import { activeUsers, assignable, errorText, me, online, request, userName, writable } from '../users'
import { syncWorkflow, markViewed, rejected, docUrl } from '../workflow'
import { updateDocument } from '../server'
import Modal from './Modal.vue'
import Attachments from './Attachments.vue'

const props = defineProps<{ row: DocumentRow }>()
const emit = defineEmits<{ close: []; update: [row: DocumentRow] }>()
const project = computed(() => props.row.section === 'projects')
const type = computed(() => props.row.section === 'inbox' ? 'РК' : 'РКПД')
const tab = ref('Краткие сведения')
const tabs = ['Краткие сведения', 'Основные', 'Визы', 'Поручения']
const editing = ref(false)
const resolution = ref(props.row.resolution)
const due = ref(props.row.due)
const collapsed = ref(false)
const assignee = ref(props.row.assignee_id)
const loading = ref(online)
const saving = ref(false)
const error = ref('')
async function refresh() {
  error.value = ''
  loading.value = true
  try {
    await syncWorkflow(props.row)
    assignee.value = props.row.assignee_id
    loading.value = false
    await markViewed(props.row)
  } catch (e) { error.value = errorText(e) }
}
onMounted(refresh)
const history = computed(() => props.row.previous ?? [])
const version = ref(history.value.length)
const current = computed(() => version.value === history.value.length)
const displayed = computed(() => current.value ? props.row : {...props.row,...history.value[version.value]})
const canRevise = computed(() => current.value && !loading.value && writable.value && rejected(props.row.flow) &&
  (assignable.value || props.row.assignee_id === me.value?.id))
function patch(fields: Partial<DocumentRow>) { emit('update', { ...props.row, ...fields }) }
function show(name: string) { assignee.value = props.row.assignee_id; tab.value = name; editing.value = false; collapsed.value = false }
async function save() {
  saving.value = true
  error.value = ''
  try {
    const changes: Partial<DocumentRow> = editing.value ? { resolution: resolution.value, due: due.value } : {}
    if (assignable.value && assignee.value !== props.row.assignee_id) changes.assignee_id = assignee.value
    if (online) await updateDocument(props.row,changes)
    patch(editing.value ? {...changes, author:me.value?.full_name} : changes)
    if (editing.value) show('Поручения')
  } catch (e) { error.value = errorText(e) }
  finally { saving.value = false }
}
async function newVersion() {
  if (!canRevise.value || saving.value) return
  const row = props.row
  saving.value = true
  error.value = ''
  try {
    let revision = row.revision
    if (online) {
      const result = await request(docUrl(row) + '/actions','POST',{revision,action:'new_version'})
      const doc = result?.document ?? result
      revision = doc?.revision
      if (!revision) {
        const fresh = await request(docUrl(row))
        revision = (fresh?.document ?? fresh)?.revision
      }
    }
    const snapshot = {files:row.files,flow:row.flow,status:row.status}
    version.value = history.value.length + 1
    patch({previous:[...history.value,snapshot],revision,files:[...row.files],flow:undefined,status:'Черновик'})
    show('Краткие сведения')
  } catch (e) { error.value = errorText(e) }
  finally { saving.value = false }
}
function register() {
  patch({ section: 'inbox', kind: kindOf(props.row.group), status: 'Зарегистрирован', date: dateAt(), unread: true })
}
</script>

<template>
  <Modal :badge="type === 'РКПД' ? 'П' : row.kind[0]" :title="type + ' № ' + row.id + ' от ' + formatDate(row.date) + ' (' + row.group + ')'" @close="$emit('close')">
    <div class="card" :class="{ collapsed }">
      <div class="ribbon">
        <button class="toggle" title="Переключить панель сведений" @click="collapsed = !collapsed">
          <PanelLeftOpen v-if="collapsed" /><PanelLeftClose v-else />
        </button>
        <template v-if="type === 'РКПД'">
          <button :disabled="!current || !writable" @click="show('Визы')">Визировать</button>
          <button v-if="project" :disabled="!current || online || !writable || row.status !== 'Завизирован'" @click="register">Направить на регистрацию</button>
        </template>
        <button v-else :disabled="!writable" @click="show('Поручения'); editing = true">Ввести резолюцию</button>
        <button v-if="canRevise" :disabled="saving" @click="newVersion">Новая версия</button>
        <button @click="show('Визы')">Лист согласования</button>
      </div>
      <aside>
        <button v-for="name in tabs" :key="name" :class="{ active: tab === name && !collapsed }" @click="show(name)">
          <span>{{ name }}</span>
        </button>
      </aside>
      <div v-show="!collapsed" class="info">
        <div class="divider"><ChevronRight :size="16" /> ≡</div>
        <p v-if="error" role="alert">{{ error }} <button class="action" @click="refresh">Обновить</button></p>
        <p v-if="row.warning" role="alert">{{ row.warning }} <button @click="patch({warning:undefined})">Закрыть</button></p>
        <p v-if="loading && !error">Загрузка…</p>
        <div v-if="(editing || tab === 'Основные') && !loading" class="executor">
          <label>Инициатор проекта
            <select aria-label="Инициатор проекта" v-if="assignable && current" class="control" v-model="assignee">
              <option v-for="user in activeUsers" :key="user.id" :value="user.id">{{ user.full_name }} ({{ user.username }})</option>
            </select>
            <b v-else>{{ userName(row.assignee_id) }}</b>
          </label>
          <button v-if="assignable && current && !editing" :disabled="saving || assignee === row.assignee_id" class="action" @click="save">Назначить</button>
        </div>
        <form v-if="editing" @submit.prevent="save">
          <label>Текст поручения<textarea v-model="resolution" rows="8" required /></label>
          <label>Срок: <input v-model="due" type="date" required /></label>
          <div class="actions">
            <button class="action" :disabled="saving || loading">Записать</button>
            <button type="button" class="action" @click="editing = false; assignee = row.assignee_id">Отмена</button>
          </div>
        </form>
        <template v-else>
          <template v-if="tab === 'Основные' || tab === 'Краткие сведения'">
            <span class="status" :class="{approved:displayed.status === 'Завизирован'}">{{ displayed.status === 'Новые' || !displayed.status ? (displayed.flow ? 'На согласовании' : 'Зарегистрирован') : displayed.status }}</span>
            <p>Рег. №: <b>{{ row.id }}</b>　 От: {{ formatDate(row.date) }}　　 План: {{ formatDate(row.due) }}</p>
            <p>
              <label>Версия: <select v-model="version"><option v-for="n in history.length+1" :key="n" :value="n-1">{{ n }}</option></select></label>
              <label>Оригинал в эл. виде: <input type="checkbox" :checked="row.original" @change="patch({original: !row.original})" /></label>
            </p>
            <div v-if="tab === 'Краткие сведения'" class="line"><span>Инициатор проекта</span><br /><b>{{ userName(row.assignee_id) }}</b></div>
            <p v-if="row.sender"><span>Корреспондент</span> {{ row.sender }}</p>
            <p class="line"><span>Содержание:</span> {{ row.subject }}</p>
            <p v-if="row.details?.note" class="line"><span>Примечание</span> {{ row.details.note }}</p>
            <p v-if="tab === 'Основные' && row.details">
              Экз. № {{ row.details.copy }} · {{ row.details.access }} · {{ row.details.delivery }}
              <br>Состав {{ row.details.composition || '—' }} · Почт. № {{ row.details.post || '—' }} · Факт {{ row.details.actual ? formatDate(row.details.actual) : '—' }}
            </p>
            <p v-if="tab === 'Основные'"><span>Группа документов:</span> {{ row.group }}</p>
          </template>
          <ApprovalSheet v-if="tab === 'Визы' || (tab === 'Краткие сведения' && row.section !== 'inbox')"
                         :key="version" :row="displayed" :compact="tab !== 'Визы'" :readonly="!current || loading"
                         @open="show('Визы')" />
          <template v-if="tab === 'Поручения' || (tab === 'Краткие сведения' && row.section === 'inbox')">
            <article v-if="row.resolution">
              <h3>РУКОВОДСТВО<br />ГЕНЕРАЛЬНЫЙ ДИРЕКТОР</h3>
              <p>{{ userName(row.assignee_id) }} (Отв.)</p><p>{{ row.resolution }}</p>
              <p>Срок: <b>{{ formatDate(row.due) }}</b></p>
              <p class="plan"><b>{{ row.author || me?.full_name }}</b></p>
            </article>
            <p v-else>Нет поручений</p>
          </template>
        </template>
      </div>
      <Attachments :key="version" :type="type" :files="displayed.files" :readonly="!current || !writable || saving" @change="patch({ files: $event })" />
    </div>
  </Modal>
</template>

<style scoped>
.card { min-height: 0; min-width: 0; display: grid; grid-template: 3.35rem minmax(0, 1fr) / 3.25rem minmax(0,1fr) 50%; font-size: 1rem; color: #242424; overflow-wrap: anywhere }
.collapsed { grid-template-columns: 3.25rem minmax(0,1fr) }
.ribbon { grid-column: 1 / -1; display: flex; border-bottom: 1px solid #ccc }
.ribbon, aside { background: #e8e8e6 }
.ribbon > button, aside button { width: 8.85rem; border-right: 1px solid #d5d5d5; padding: 0 .45rem; color: #474747 }
.ribbon .toggle { width: 3.25rem }
aside { overflow: auto; scrollbar-width: thin }
aside button { width: 100%; height: 8.1rem; border-bottom: 1px solid #d5d5d5; display: grid; place-items: center }
aside span { writing-mode: vertical-rl; transform: rotate(180deg); font-size: .94rem }
button:enabled:hover { background: var(--selection) }
.info { padding: .6rem 1.35rem; overflow: auto }
.info p { margin: .35rem 0 }
.line,.divider { border-bottom: 1px solid #c6c3bc; padding-bottom: .28rem; line-height: 1.38 }
.divider { display: flex; align-items: center; margin-bottom: .75rem }
.info span { color: var(--blue) }
.info .status { background: #70849a; color: white; padding: .24rem .46rem; display: inline-block }
.info .approved { background: #62a77b }
label + label { margin-left: 1.3rem }
.executor { display:flex; align-items:center; gap:.3rem; padding:.45rem 0 }
.executor label { flex:1; min-width:0 }
.executor select { max-width:100% }
.plan { text-align: right }
article { background: white; border: 1px solid #ccc; padding: 1.5rem; margin: 1rem 0 }
.info article p { margin: 1.4rem 0; white-space: pre-wrap }
h3 { text-align: center; font-size: 1em }
textarea { width: 100%; margin: .6rem 0 }
</style>
