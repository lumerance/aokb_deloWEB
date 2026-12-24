<script setup lang="ts">
import { computed, ref } from 'vue'
import { Eye } from '@lucide/vue'
import { dateAt, formatDate, type DocumentRow } from '../documents'
import { updateDocument } from '../server'
import { online, errorText, userName, writable } from '../users'
import { decide, decisions, myStep, rejected, start, type Decision } from '../workflow'
import ReviewerFields from './ReviewerFields.vue'

const props = defineProps<{ row: DocumentRow; compact: boolean; readonly: boolean }>()
defineEmits<{ open: [] }>()
const deadline = ref('')
const draft = ref<{user_id:string}[]>([])
const fields = ref<InstanceType<typeof ReviewerFields>>()
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const comment = ref('')
const steps = computed(() => props.row.flow?.steps ?? [])
const commonDue = computed(() => {
  const due = steps.value[0]?.due_at
  return due && steps.value.every(step => step.due_at === due) ? due : undefined
})
const mine = computed(() => myStep(props.row))
const canEdit = computed(() => writable.value && !props.readonly && !busy.value)
function edit() {
  error.value = ''
  editing.value = true
  const plan = props.row.deadline ?? props.row.due+'T17:00'
  deadline.value = Date.parse(plan) > Date.now() ? plan : dateAt(1)+'T17:00'
  draft.value = [{user_id:''}]
}
async function submit() {
  if (!canEdit.value || !draft.value.length) return
  busy.value = true
  error.value = ''
  try {
    const participants = fields.value!.participants()
    const due = deadline.value.slice(0,10)
    if (online && props.row.due !== due) await updateDocument(props.row,{due})
    Object.assign(props.row,{due,deadline:deadline.value})
    await start(props.row,participants)
    editing.value = false
  } catch (e) { error.value = errorText(e) }
  finally { busy.value = false }
}
async function vote(value: Decision) {
  if (!mine.value || !canEdit.value) return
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
      <button @click="$emit('open')">Визирующие ({{ steps.length }})</button>
      <button v-if="!editing && canEdit && !steps.length" class="action" @click="$emit('open'); edit()">Назначить участников</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <form v-if="editing && !compact" @submit.prevent="submit">
      <ReviewerFields ref="fields" :list="draft" v-model="deadline" :date="row.date"/>
      <div class="actions">
        <button type="button" class="action" :disabled="busy" @click="editing=false; error=''">Отмена</button>
        <button class="action" :disabled="!canEdit || !draft.length">Начать согласование</button>
      </div>
    </form>
    <template v-else>
      <p v-if="!steps.length">Участники не назначены</p>
      <p v-if="commonDue">Срок ознакомления для всех — {{ new Date(commonDue).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) }}</p>
      <div v-for="step in steps" :key="step.id" class="step" :class="{active: step === mine}">
        <b>В</b>
        <span>{{ userName(step.user_id) }}</span>
        <span><Eye v-if="step.viewed" aria-label="Просмотрено" color="#27945b" :size="18" /></span>
        <span :class="{refused:step.decision==='reject'}">{{ step.decision ? decisions[step.decision] :
          rejected(row.flow) ? 'Остановлено' : 'На рассмотрении' }}</span>
        <small>{{ step.decided_at ? formatDate(step.decided_at.slice(0,10)) : !commonDue && step.due_at ? 'До ' + new Date(step.due_at).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) : '' }}</small>
        <i v-if="step.comment">{{ step.comment }}</i>
      </div>
      <div v-if="!compact && mine && !readonly && writable">
        <label>Примечание
          <textarea class="control" placeholder="Обязательно при отказе или замечании" v-model="comment" maxlength="9950" />
        </label>
        <div class="actions">
          <button v-for="(label,key) in decisions" :key="key" class="action" :disabled="busy" @click="vote(key)">{{ label }}</button>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.approval { font-size:.94rem }
.heading { display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--line); padding-bottom:.4rem; margin:.55rem 0 }
.step { display:grid; grid-template-columns:auto 1fr 1.3rem minmax(0, .9fr) auto; align-items:center; gap:.4rem; background:#efede7; padding:.6rem; margin:.2rem 0 }
.step.active { background:var(--selection) }
.step b { background:#498cb7; padding:.1rem .25rem; color:white }
.step i { grid-column:2/-1; white-space:pre-wrap }
.refused { color:#b22 }
label { display:block; margin-top:.9rem }
textarea { width:100%; margin:.5rem 0 }
.action { padding:.4rem .55rem }
</style>
