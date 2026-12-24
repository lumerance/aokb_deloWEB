<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDown, ArrowUp, X } from '@lucide/vue'
import { dateAt, formatDate, type DocumentRow } from '../documents'
import { activeUsers, errorText, me, userName, writable } from '../users'
import { decide, pending, start, type Mode, type Participant } from '../workflow'

const props = defineProps<{ row: DocumentRow; compact: boolean; readonly: boolean }>()
defineEmits<{ open: [] }>()
const mode = ref<Mode>('parallel')
const groups = [
  { key: 'reviewers', label: 'Визирующие', button: 'Добавить визирующего', max: 30 },
  { key: 'signers', label: 'Подписанты', button: 'Добавить подписанта', max: 20 },
] as const
const draft = ref<{reviewers: Participant[]; signers: Participant[]}>({reviewers:[],signers:[]})
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const comment = ref('')
const steps = computed(() => props.row.flow?.steps ?? [])
const available = computed(() => props.row.flow ? pending(props.row.flow) : [])
const mine = computed(() => available.value.find(s => s.user_id === me.value?.id))
const canEdit = computed(() => writable.value && !props.readonly && !busy.value)
const deadline = () => (props.row.due > dateAt() ? props.row.due : dateAt(1)) + 'T17:00'
function edit() {
  error.value = ''
  editing.value = true
  draft.value = {reviewers:[{user_id:'',due_at:deadline()}],signers:[]}
}
function move(items: Participant[], index: number, direction: number) {
  const [person] = items.splice(index,1)
  items.splice(index+direction,0,person)
}
async function submit() {
  error.value = ''
  const {reviewers,signers} = draft.value
  for (const list of [reviewers,signers]) {
    if (new Set(list.map(p => p.user_id)).size !== list.length) {
      error.value = 'Один сотрудник повторяется в списке'
      return
    }
    if (list.some(p => !activeUsers.value.some(u => u.id === p.user_id))) {
      error.value = 'Выберите активных сотрудников'
      return
    }
    if (list.some(p => !(Date.parse(p.due_at) > Date.now()))) {
      error.value = 'Укажите будущие сроки'
      return
    }
  }
  const payload = (list: Participant[]) => list.map(p => ({user_id:p.user_id, due_at:new Date(p.due_at).toISOString()}))
  busy.value = true
  try {
    await start(props.row, mode.value, payload(reviewers), payload(signers))
    editing.value = false
    comment.value = ''
  } catch (e) { error.value = errorText(e) }
  finally { busy.value = false }
}
async function vote(value: 'approve'|'reject') {
  if (!mine.value) return
  error.value = ''
  busy.value = true
  try {
    await decide(props.row,mine.value,value,comment.value)
    comment.value = ''
  } catch (e) { error.value = errorText(e) }
  finally { busy.value = false }
}
</script>
<template>
  <div class="approval">
    <div class="heading">
      <button @click="$emit('open')">Визы и подписи ({{ steps.length }})</button>
      <button v-if="!editing && canEdit" class="action" @click="$emit('open'); edit()">
        {{ steps.length ? 'Новое согласование' : 'Назначить участников' }}
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <form v-if="editing && !compact" @submit.prevent="submit">
      <p v-if="available.length">Новый лист заменит текущий маршрут согласования.</p>
      <label>Порядок
        <select class="control" v-model="mode">
          <option value="parallel">Параллельный</option>
          <option value="sequential">Последовательный</option>
        </select>
      </label>
      <div v-for="group in groups" :key="group.key" class="stage">
        <b>{{ group.label }} ({{ draft[group.key].length }}/{{ group.max }})</b>
        <div class="person" v-for="(entry,i) in draft[group.key]" :key="i">
          <select class="control" v-model="entry.user_id" :aria-label="group.label + ' ' + (i+1)" required>
            <option value="" disabled>Выберите сотрудника</option>
            <option v-for="user in activeUsers" :key="user.id" :value="user.id"
              :disabled="draft[group.key].some(p => p !== entry && p.user_id === user.id)">
              {{ user.full_name }} ({{ user.username }})
            </option>
          </select>
          <input type="datetime-local" class="control" v-model="entry.due_at" required :aria-label="'Срок — ' + group.label + ' ' + (i+1)" />
          <button type="button" title="Выше" :disabled="i===0" @click="move(draft[group.key],i,-1)"><ArrowUp /></button>
          <button type="button" title="Ниже" :disabled="i===draft[group.key].length-1" @click="move(draft[group.key],i,1)"><ArrowDown /></button>
          <button type="button" title="Убрать" @click="draft[group.key].splice(i,1)"><X /></button>
        </div>
        <button type="button" class="link" :disabled="draft[group.key].length >= Math.min(group.max,activeUsers.length)"
          @click="draft[group.key].push({user_id:'',due_at:deadline()})">+ {{ group.button }}</button>
      </div>
      <div class="actions">
        <button type="button" class="action" :disabled="busy" @click="editing=false; error=''">Отмена</button>
        <button class="action" :disabled="!canEdit || !draft.reviewers.length">Начать согласование</button>
      </div>
    </form>
    <template v-else>
      <p v-if="!steps.length">Участники не назначены</p>
      <p v-else-if="!compact">{{ row.flow?.mode === 'sequential' ? 'Последовательное' : 'Параллельное' }} согласование</p>
      <div v-for="step in steps" :key="step.id" class="step" :class="{active: available.includes(step)}">
        <b :title="step.kind === 'signer' ? 'Подписант' : 'Визирующий'">{{ step.kind === 'signer' ? 'П' : 'В' }}</b>
        <span>{{ userName(step.user_id) }}</span>
        <span>{{ step.decision === 'approve' ? (step.kind === 'signer' ? 'Подписано' : 'Согласен') :
          step.decision === 'reject' ? 'Отклонено' : available.includes(step) ? 'На рассмотрении' :
          available.length ? 'Ожидает очереди' : 'Остановлено' }}</span>
        <small>{{ step.decided_at ? formatDate(step.decided_at.slice(0,10)) : step.due_at ? 'До ' + new Date(step.due_at).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) : '' }}</small>
        <i v-if="step.comment">{{ step.comment }}</i>
      </div>
      <div v-if="!compact && mine && canEdit">
        <textarea class="control" aria-label="Комментарий" placeholder="Комментарий" v-model="comment" maxlength="10000" />
        <div class="actions">
          <button class="action" @click="vote('reject')">Отклонить</button>
          <button class="action" @click="vote('approve')">{{ mine.kind === 'signer' ? 'Подписать' : 'Согласовать' }}</button>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.approval { font-size:.94rem }
.heading,.person { display:flex; align-items:center; gap:.3rem; margin:.45rem 0 }
.heading { justify-content:space-between; border-bottom:1px solid var(--line); padding-bottom:.4rem }
.step { display:grid; grid-template-columns:auto 1fr auto auto; align-items:center; gap:.55rem; background:#efede7; padding:.6rem; margin:.2rem 0 }
.step.active { background:var(--selection) }
.step b { background:#498cb7; padding:.1rem .25rem; color:white }
.step i { grid-column:2/-1 }
.stage { border:1px solid var(--line); padding:.65rem; margin:.8rem 0 }
.stage b,.link { display:block; margin:.35rem 0 }
.link { color:var(--blue) }
.person select { flex:1; min-width:0 }
.person input { width:13.6rem; font-size:.9rem }
.person svg { width:1.15rem; height:1.15rem }
textarea { width:100%; margin:.6rem 0 }
p { margin:.6rem 0 }
</style>
