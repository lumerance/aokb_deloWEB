<script setup lang="ts">
import { computed, ref } from 'vue'
import { PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { dateAt, documents, formatDate, type DocumentRow } from '../documents'
import { activeUsers, me, assignable, online, errorText, userName } from '../users'
import { createDocument } from '../server'
import { start, type Participant } from '../workflow'
import Modal from './Modal.vue'
import Attachments from './Attachments.vue'
import ReviewerFields from './ReviewerFields.vue'

const emit = defineEmits<{ close: []; created: [row: DocumentRow] }>()
const files = ref<File[]>([])
const date = ref(dateAt())
const sender = ref('')
const subject = ref('')
const due = ref(dateAt(7))
const assignee = ref(me.value!.id)
const extra = ref({copy:'1',access:'Общий',delivery:'E-MAIL',composition:'',post:'',actual:'',note:''})
const reviewers = ref<Participant[]>([])
const fields = ref<InstanceType<typeof ReviewerFields>>()
const busy = ref(false)
const collapsed = ref(false)
const error = ref('')
const number = computed(() => online ? 'Авто' : 'П-' + (100 + documents.value.length))
async function create() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const people = fields.value!.participants()
    const row: DocumentRow = {
      assignee_id:assignee.value,id:number.value,kind:'Проекты',group:'Заявки',
      date:date.value,due:due.value,subject:subject.value,sender:sender.value || userName(assignee.value),
      files:files.value,details:extra.value,section:'projects',status:'Зарегистрирован',unread:true,resolution:'',
    }
    const result = online ? await createDocument(row,me.value!) : row
    documents.value.unshift(result)
    const created = documents.value[0]
    if (people.length) {
      try { await start(created,people) }
      catch (e) { created.warning = 'Проект создан. Проверьте лист согласования. ' + errorText(e) }
    }
    emit('created',created)
  } catch (e) { error.value = errorText(e) }
  finally { busy.value = false }
}
</script>
<template>
  <Modal badge="П" :title="'РКПД № ' + number + ' от ' + formatDate(date) + ' (Заявки)'" @close="!busy && $emit('close')">
    <div class="project" :class="{collapsed}">
      <div class="tools">
        <button title="Переключить панель сведений" @click="collapsed=!collapsed"><PanelLeftOpen v-if="collapsed"/><PanelLeftClose v-else/></button>
        <button form="new-project" :disabled="busy || !subject" @click="collapsed=false">Зарегистрировать</button>
        <button :disabled="busy" @click="$emit('close')">Отменить<br>регистрацию</button>
      </div>
      <aside><button class="active" @click="collapsed=false">Основные</button></aside>
      <form v-show="!collapsed" id="new-project" @submit.prevent="create">
        <fieldset :disabled="busy">
          <div class="meta">
            <label class="wide">Тип документа<select class="control"><option>Заявки</option></select></label>
            <label class="wide">Рег. №<input class="control" readonly :value="number" /></label>
            <label>От<input class="control" type="date" v-model="date" required /></label>
            <label>Экз. №<input class="control" inputmode="numeric" pattern="[1-9][0-9]*" v-model.trim="extra.copy" /></label>
            <label>Состав<input class="control" v-model="extra.composition" /></label>
            <label>План<input class="control" type="date" v-model="due" :min="date" required /></label>
            <label>Доступ<select class="control" v-model="extra.access"><option>Общий</option></select></label>
            <label>Почт. №<input class="control" v-model="extra.post" /></label>
            <label>Факт<input class="control" type="date" v-model="extra.actual" /></label>
            <label class="wide">Доставка<select class="control" v-model="extra.delivery"><option>E-MAIL</option><option>Почта</option><option>Лично</option></select></label>
          </div>
          <label class="line">Корреспондент<input class="control" v-model.trim="sender" maxlength="300" :placeholder="userName(assignee)" /></label>
          <label class="line">Инициатор проекта
            <select class="control" aria-label="Инициатор проекта" v-model="assignee" required :disabled="!assignable">
              <option v-for="u in activeUsers" :key="u.id" :value="u.id">{{ u.full_name }} ({{ u.username }})</option>
            </select>
          </label>
          <ReviewerFields ref="fields" :list="reviewers" :due="due"/>
          <label class="field">Содержание<textarea v-model.trim="subject" required maxlength="2000" rows="3" placeholder="Название проекта" /></label>
          <label class="field">Примечание<textarea v-model="extra.note" rows="3" maxlength="10000" /></label>
          <p v-if="online">Дополнительные реквизиты, примечание и вложения доступны только в текущей вкладке.</p>
          <p v-if="error" role="alert">{{ error }}</p>
        </fieldset>
      </form>
      <Attachments type="РКПД" :files="files" :readonly="busy" @change="files=$event"/>
    </div>
  </Modal>
</template>
<style scoped>
.project { display:grid; grid-template:3.25rem minmax(0,1fr) / 3.25rem minmax(0,1fr) 50%; min-height:0; font-size:.92rem }
.collapsed { grid-template-columns:3.25rem minmax(0,1fr) }
.tools,aside { background:#e8e8e6 }
.tools { display:flex; grid-column:1/-1; border-bottom:1px solid #ccc }
.tools button { width:10rem; border-right:1px solid #d5d5d5 }
.tools button:first-child { width:3.25rem }
.tools button:enabled:hover { background:var(--selection) }
aside button { writing-mode:vertical-rl; transform:rotate(180deg); width:100%; height:8rem }
form { overflow:auto; padding:1.25rem 1.2rem }
fieldset { border:0; border-top:1px solid var(--line); padding:1rem 0; min-width:0; margin:0 }
.meta { display:grid; grid-template-columns:1.15fr 1fr 1.35fr; gap:.4rem .55rem }
.meta label { display:flex; align-items:center; gap:.32rem; white-space:nowrap; min-width:0 }
.wide { grid-column:1/3 }
.control { width:100%; padding:.18rem }
.line { display:block; color:var(--blue); margin-top:.65rem }
.line .control { display:block; margin-top:.28rem }
.field { grid-template-columns:6.1rem 1fr; text-align:left; align-items:start }
textarea { resize:vertical }
</style>
