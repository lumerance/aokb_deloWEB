<script setup lang="ts">
import { X } from '@lucide/vue'
import { activeUsers } from '../users'
import { dateAt } from '../documents'
import type { Participant } from '../workflow'
const props = defineProps<{ list: Participant[]; due: string }>()
function add() {
  const date = props.due > dateAt() ? props.due : dateAt(1)
  props.list.push({user_id:'',due_at:date+'T17:00'})
}
function participants() {
  if (new Set(props.list.map(p => p.user_id)).size !== props.list.length) throw Error('Визирующие не должны повторяться')
  return props.list.map(p => {
    if (!activeUsers.value.some(u => u.id === p.user_id)) throw Error('Выберите активных сотрудников')
    if (!(Date.parse(p.due_at) > Date.now())) throw Error('Укажите будущие сроки ознакомления')
    return {user_id:p.user_id,due_at:new Date(p.due_at).toISOString()}
  })
}
defineExpose({participants})
</script>
<template>
  <div class="stage">
    <div>Визирующие ({{ list.length }}/30) <span v-if="list.length">Срок ознакомления</span></div>
    <div class="person" v-for="(entry,i) in list" :key="i">
      <select class="control" v-model="entry.user_id" :aria-label="'Визирующие ' + (i+1)" required>
        <option value="" disabled>Выберите сотрудника</option>
        <option v-for="user in activeUsers" :key="user.id" :value="user.id"
          :disabled="list.some(p => p !== entry && p.user_id === user.id)">
          {{ user.full_name }} ({{ user.username }})
        </option>
      </select>
      <input type="datetime-local" class="control" v-model="entry.due_at" required :aria-label="'Срок ознакомления ' + (i+1)" />
      <button type="button" title="Убрать" @click="list.splice(i,1)"><X :size="16" /></button>
    </div>
    <button type="button" class="link" :disabled="list.length >= Math.min(30,activeUsers.length)" @click="add">+ Добавить визирующего</button>
  </div>
</template>
<style scoped>
.stage { margin:.85rem 0; color:var(--blue) }
.stage span { float:right; width:15rem }
.person { display:flex; align-items:center; gap:.3rem; margin:.4rem 0 }
.person select { flex:1; min-width:0 }
.person input { width:13.6rem; font-size:.9rem }
.link { margin-top:.4rem; width:100%; text-align:left; border:1px solid #b5bdc6; padding:.22rem; background:#fff9 }
.link:hover { background:var(--selection) }
</style>
