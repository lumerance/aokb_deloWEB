<script setup lang="ts">
import { computed, ref } from 'vue'
import { Eye } from '@lucide/vue'
import { dateAt, now, type DocumentRow } from '../documents'
import { updateDocument } from '../server'
import { online, errorText } from '../users'
import { decide, decisions, editableStep, owner, start, participants, timestamp, stepName, type Decision } from '../workflow'
import ReviewerFields from './ReviewerFields.vue'

const props = defineProps<{ row: DocumentRow; compact: boolean; readonly: boolean }>()
const emit = defineEmits<{ open: []; busy: [value:boolean] }>()
const plan = props.row.deadline ?? props.row.due+'T17:00'
const deadline = ref(Date.parse(plan) > Date.now() ? plan : dateAt(1)+'T17:00')
const draft = ref([{user_id:''}])
const fields = ref<InstanceType<typeof ReviewerFields>>()
const editing = ref(false)
const changing = ref(false)
const busy = ref(false)
const error = ref('')
const comment = ref('')
const steps = computed(() => props.row.flow?.steps ?? [])
const repeat = computed(() => props.row.flow?.draft)
const commonDue = computed(() => {
  const due = steps.value[0]?.due_at
  return due && steps.value.every(step => step.due_at === due) ? due : undefined
})
const mine = computed(() => editableStep(props.row))
const canStart = computed(() => owner(props.row) && !props.readonly && !props.row.flow?.closed)
function saving(value:boolean) {
  busy.value = value
  emit('busy',value)
}
async function submit() {
  if (!canStart.value || busy.value) return
  saving(true)
  error.value = ''
  try {
    const people = repeat.value ? participants(steps.value.filter(s => !s.decision),deadline.value) : fields.value!.participants()
    const due = deadline.value.slice(0,10)
    if (online && props.row.due !== due) await updateDocument(props.row,{due})
    await start(props.row,people)
    Object.assign(props.row,{due,deadline:deadline.value})
    editing.value = false
  } catch (e) { error.value = errorText(e) }
  finally { saving(false) }
}
async function vote(value: Decision) {
  if (!mine.value || busy.value || props.readonly) return
  error.value = ''
  saving(true)
  try {
    await decide(props.row,mine.value,value,comment.value)
    comment.value = ''
    changing.value = false
  } catch (e) { error.value = errorText(e) }
  finally { saving(false) }
}
</script>
<template>
  <div class="approval">
    <div class="heading">
      <button @click="$emit('open')">Визирующие ({{ steps.length }})</button>
      <button v-if="!editing && canStart && !steps.length" class="action" @click="$emit('open'); editing=true">Назначить участников</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <form v-if="editing && !compact" @submit.prevent="submit">
      <ReviewerFields ref="fields" :list="draft" v-model="deadline" :date="row.date"/>
      <div class="actions">
        <button type="button" class="action" :disabled="busy" @click="editing=false; error=''">Отмена</button>
        <button class="action" :disabled="busy || !canStart || !draft.length">Начать согласование</button>
      </div>
    </form>
    <template v-else>
      <p v-if="!steps.length">Участники не назначены</p>
      <p v-if="commonDue">Срок ознакомления для всех — {{ new Date(commonDue).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) }}</p>
      <div v-for="step in steps" :key="step.user_id" class="step" :class="{active: step === mine}">
        <b>В</b>
        <span>{{ stepName(step) }}<small v-if="step.position">{{ step.position }}</small></span>
        <span :title="step.first_viewed_at ? 'Просмотрено ' + timestamp(step.first_viewed_at) : ''">
          <Eye v-if="step.viewed" aria-label="Просмотрено" color="#27945b" :size="18" />
        </span>
        <span :class="{refused:step.decision==='reject'}">
          {{ step.decision ? decisions[step.decision] : repeat ? 'Нужен ответ' : row.flow?.closed ? 'Задание закрыто' : 'На рассмотрении' }}
          <small v-if="step.source_version_number">Согласовано в версии {{ step.source_version_number }}</small>
        </span>
        <small v-if="step.decided_at">{{ timestamp(step.decided_at) }}</small>
        <small v-else-if="!repeat && !row.flow?.closed && step.due_at">
          <strong v-if="Date.parse(step.due_at) <= now" class="refused">Просрочено</strong>
          <template v-else-if="!commonDue">До {{ timestamp(step.due_at) }}</template>
        </small>
        <i v-if="step.comment">{{ step.comment }}</i>
        <details v-if="step.history?.length">
          <summary>Предыдущие решения ({{ step.history.length }})</summary>
          <p v-for="(vote,i) in step.history" :key="i">
            {{ vote.decided_at && timestamp(vote.decided_at) }} · {{ decisions[vote.decision] }} {{ vote.comment }}
          </p>
        </details>
      </div>
      <form v-if="repeat && canStart" @submit.prevent="submit">
        <p>Проверьте комплект файлов. После отправки изменять его будет нельзя.</p>
        <label>Общий срок ознакомления
          <input type="datetime-local" class="control" v-model="deadline" :min="row.date+'T00:00'" required aria-label="Срок ознакомления"/>
        </label>
        <button class="action repeat" :disabled="busy">Отправить на повторное согласование</button>
      </form>
      <div v-if="!compact && mine && !readonly">
        <button v-if="mine.decision && !changing" class="action repeat" @click="changing=true; comment=mine.comment ?? ''">Изменить решение</button>
        <template v-else>
          <label>Примечание
            <textarea class="control" placeholder="Обязательно при отказе или замечании" v-model="comment" maxlength="9950" />
          </label>
          <div class="actions">
            <button v-for="(label,key) in decisions" :key="key" class="action" :disabled="busy" @click="vote(key)">{{ label }}</button>
            <button v-if="changing" class="action" :disabled="busy" @click="changing=false; error=''">Отмена</button>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>
<style scoped>
.approval { font-size:.94rem }
.heading { display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--line); padding-bottom:.4rem; margin:.55rem 0 }
.step { display:grid; grid-template-columns:auto 1fr 1.3rem minmax(0, .9fr) minmax(0,5.1rem); align-items:center; gap:.4rem; background:#efede7; padding:.6rem; margin:.2rem 0 }
.step.active { background:var(--selection) }
.step b { background:#498cb7; padding:.1rem .25rem; color:white }
.step i,details { grid-column:2/-1; white-space:pre-wrap }
summary { color:var(--blue); cursor:pointer }
small { display:block }
.refused { color:#b22 }
label { display:block; margin-top:.9rem }
textarea { width:100%; margin:.5rem 0 }
.action { padding:.4rem .55rem }
.repeat { margin-top:.7rem }
.actions { flex-wrap:wrap }
</style>
