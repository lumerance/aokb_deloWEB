<script setup lang="ts">
import { X } from '@lucide/vue'
import { activeUsers } from '../users'
const deadline = defineModel<string>({required:true})
const props = defineProps<{ list: {user_id:string}[]; date:string }>()
function add() {
  props.list.push({user_id:''})
}
function participants() {
  if (new Set(props.list.map(p => p.user_id)).size !== props.list.length) throw Error('Визирующие не должны повторяться')
  if (!props.list.length) return []
  if (!(Date.parse(deadline.value) > Date.now())) throw Error('Укажите будущий срок ознакомления')
  const due_at = new Date(deadline.value).toISOString()
  return props.list.map(p => {
    if (!activeUsers.value.some(u => u.id === p.user_id)) throw Error('Выберите активных сотрудников')
    return {user_id:p.user_id,due_at}
  })
}
defineExpose({participants})
</script>
<template>
  <div class="stage">
    <label>План · срок ознакомления для всех
      <input type="datetime-local" class="control" v-model="deadline" :min="date+'T00:00'" required aria-label="Срок ознакомления" />
    </label>
    <div>Визирующие ({{ list.length }}/30)</div>
    <div class="person" v-for="(entry,i) in list" :key="i">
      <select class="control" v-model="entry.user_id" :aria-label="'Визирующие ' + (i+1)" required>
        <option value="" disabled>Выберите сотрудника</option>
        <option v-for="user in activeUsers" :key="user.id" :value="user.id"
          :disabled="list.some(p => p !== entry && p.user_id === user.id)">
          {{ user.full_name }} ({{ user.username }})
        </option>
      </select>
      <button type="button" title="Убрать" @click="list.splice(i,1)"><X :size="16" /></button>
    </div>
    <button type="button" class="link" :disabled="list.length >= Math.min(30,activeUsers.length)" @click="add">+ Добавить визирующего</button>
  </div>
</template>
<style scoped>
.stage { margin:.85rem 0; color:var(--blue) }
label { display:flex; align-items:center; justify-content:space-between; gap:.4rem; margin-bottom:.75rem }
.person { display:flex; align-items:center; gap:.3rem; margin:.4rem 0 }
.person select { flex:1; min-width:0 }
.link { margin-top:.4rem; width:100%; text-align:left; border:1px solid #b5bdc6; padding:.22rem; background:#fff9 }
.link:hover { background:var(--selection) }
</style>
