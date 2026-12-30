<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { defaultDocument, listGroups, type Group } from '../catalog'
import { dateAt, type DocumentRow } from '../documents'
import { connected, errorText, online } from '../users'
import IncomingCard from './IncomingCard.vue'
import Modal from './Modal.vue'

defineEmits<{ close:[]; saved:[row:DocumentRow] }>()
const groups=ref<Group[]>([])
const date=ref(dateAt())
const selected=ref<Group>()
const loading=ref(true)
const error=ref('')
async function load() {
  loading.value=true
  error.value=''
  try {
    groups.value=online && !connected.value ? [defaultDocument] : await listGroups(false,'documents')
  } catch (e) { error.value=errorText(e) }
  finally { loading.value=false }
}
onMounted(load)
</script>

<template>
  <IncomingCard v-if="selected" :selection="{group:selected,date}" @close="$emit('close')" @saved="$emit('saved',$event)"/>
  <Modal v-else title="Группы документов" @close="$emit('close')">
    <div class="picker">
      <div class="groups">
        <p v-if="loading">Загрузка групп…</p>
        <p v-else-if="error" role="alert">{{error}} <button class="action" @click="load">Повторить</button></p>
        <p v-else-if="!groups.length">Нет доступных групп. Уточните права регистрации у администратора.</p>
        <button v-for="group in groups" :key="group.name" :disabled="!date" :title="group.kind" @click="selected=group">
          <b aria-hidden="true" :class="{incoming:group.kind==='Входящие'}">{{group.kind[0]}}</b>
          <span>{{group.name}}</span>
        </button>
      </div>
      <div class="actions">
        <label>Дата РК <input type="date" class="control" required v-model="date"></label>
        <button class="action" @click="$emit('close')">Отмена</button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.picker { width:min(38rem,85vw); padding:1rem }
.groups { max-height:55vh; overflow:auto; background:white; border:1px solid var(--line); border-radius:var(--radius) }
.groups button { width:100%; display:flex; align-items:center; gap:.55rem; padding:.38rem .55rem; text-align:left; color:var(--blue); overflow-wrap:anywhere }
.groups button:hover,.groups button:focus-visible { background:var(--selection) }
b { background:#4285a9; color:white; flex:none; width:1.3rem; line-height:1.3rem; border-radius:2px; text-align:center }
.incoming { background:#bc790a }
.actions { margin-top:1rem; justify-content:space-between }
p { padding:.75rem }
</style>
