<script setup lang="ts">
import {onMounted, ref} from 'vue'
import {catalogWarning, categories, emptyGroup, listGroups, saveGroup, type Group} from '../catalog'
import {errorText, online} from '../users'
import {recordEvent} from '../audit'
import Modal from './Modal.vue'

const formats=['{prefix}-{counter}/{year}','{prefix}-{counter}','{prefix}/{counter}','{year}-{prefix}-{counter}']
function example(pattern:string,prefix:string) {
  return pattern.replaceAll('{prefix}',prefix || 'В').replaceAll('{counter}','123').replaceAll('{year}',String(new Date().getFullYear()))
}
const purpose=ref<Group['purpose']>('documents')
const types=ref<Group[]>([])
const original=ref('')
const form=ref<Group>()
const busy=ref(false)
const error=ref('')
const filter=ref('')
async function refresh() {
  busy.value=true
  error.value=''
  try { types.value=await listGroups(true) }
  catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
onMounted(refresh)
function edit(group?:Group) {
  original.value=group?.name ?? ''
  form.value=group ? {...group} : {...emptyGroup(),purpose:purpose.value,kind:purpose.value==='documents'?'Входящие':'Внутренние'}
  error.value=''
}
async function submit() {
  if (!form.value || busy.value) return
  const group=form.value
  if (types.value.some(t=>t.name!==original.value && t.name.toLowerCase()===group.name.toLowerCase())) {
    error.value='Такое название уже есть'
    return
  }
  busy.value=true
  try {
    await saveGroup(group,original.value)
    recordEvent('type')
    form.value=undefined
    filter.value=''
    await refresh()
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
</script>
<template>
  <main class="workspace panel">
    <h2>Группы документов</h2>
    <div class="actions">
      <button v-for="tab in (['documents','projects'] as const)" :key="tab" class="action"
        :class="{active:purpose===tab}" :aria-pressed="purpose===tab" @click="purpose=tab; filter=''">
        {{tab==='documents'?'Документы':'Проекты'}}
      </button>
      <input v-model="filter" type="search" class="control" placeholder="Название или префикс" aria-label="Поиск групп">
      <button class="action" :disabled="busy" @click="refresh">Обновить</button>
      <button class="action" :disabled="busy" @click="edit()">Добавить группу</button>
    </div>
    <p v-if="!online">Демонстрационный справочник хранится в браузере. {{catalogWarning}}</p>
    <p v-if="error && !form" role="alert">{{error}}</p>
    <table>
      <thead><tr><th>Название</th><th>Вид</th><th>Префикс</th><th>Пример номера</th><th>Статус</th><th>Действие</th></tr></thead>
      <tbody><tr v-for="g in types.filter(t=>t.purpose===purpose && (t.name+' '+t.prefix).toLowerCase().includes(filter.trim().toLowerCase()))" :key="g.name">
        <td>{{g.name}}</td><td>{{g.kind}}</td><td>{{g.prefix}}</td><td>{{example(g.number_format,g.prefix)}}</td>
        <td>{{g.active?'Активен':'Отключён'}}</td>
        <td><button class="action" :disabled="busy" @click="edit(g)">Изменить</button></td>
      </tr></tbody>
    </table>
    <p v-if="busy">Загрузка…</p>
    <Modal v-if="form" :title="original?'Изменить группу':'Добавить группу'" @close="!busy && (form=undefined); error=''">
      <form @submit.prevent="submit">
        <label class="field">Название<input v-model.trim="form.name" maxlength="150" required autofocus></label>
        <label class="field">Вид<select v-model="form.kind"><option v-for="k in categories" :key="k">{{k}}</option></select></label>
        <label class="field">Префикс<input placeholder="Например, В" v-model.trim="form.prefix" maxlength="10" required></label>
        <label class="field">Нумерация<select v-model="form.number_format">
          <option v-if="!formats.includes(form.number_format)" :value="form.number_format">{{example(form.number_format,form.prefix)}} (текущая)</option>
          <option v-for="pattern in formats" :key="pattern" :value="pattern">{{example(pattern,form.prefix)}}</option>
        </select></label>
        <label class="field">Статус<select v-model="form.active"><option :value="true">Активен</option><option :value="false">Отключён</option></select></label>
        <p>Выберите образец. Вместо 123 система подставит очередной номер. {{form.number_format.includes('{year}') ? 'С началом нового года нумерация начнётся заново.' : 'Нумерация продолжится и в следующем году.'}}</p>
        <p>Отключённую группу нельзя выбрать при регистрации. В сохранённых карточках она останется.</p>
        <p v-if="error" role="alert">{{error}}</p>
        <div class="actions">
          <button type="button" class="action" :disabled="busy" @click="form=undefined; error=''">Отмена</button>
          <button class="action active" :disabled="busy">Сохранить</button>
        </div>
      </form>
    </Modal>
  </main>
</template>
<style scoped>
.actions,p { padding:.65rem }
.actions input { margin-right:auto; width:24rem }
form { width:42rem; padding:1.2rem }
td { overflow-wrap:anywhere; max-width:30rem; vertical-align:middle }
</style>
