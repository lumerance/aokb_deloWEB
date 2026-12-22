<script setup lang="ts">
import { reactive, ref } from 'vue'
import { dateAt, kinds, queries } from '../documents'

const emit = defineEmits<{ search: [value: Record<string, string>] }>()
const filters = reactive({ kind: '', from: '', to: '', id: '', subject: '', sender: '', group: '' })
const selected = ref(-1)

function reset(index = -1) {
  selected.value = index
  Object.assign(filters, {
    kind: ['', kinds[0], '', kinds[1], kinds[3], kinds[4]][index] ?? '',
    from: index === 0 ? dateAt() : index === 2 ? dateAt(-6) : '',
    to: [0, 2].includes(index) ? dateAt() : '',
    id: '', subject: '', sender: '', group: '',
  })
}
</script>

<template>
  <main class="workspace">
    <div class="tabs">Поисковые запросы <b class="active">Личные</b></div>
    <div class="search panel">
      <aside>
        <strong>Поисковые запросы</strong>
        <button v-for="(label, i) of queries" :key="label" :class="{ active: selected === i }"
                @click="reset(i)">{{ label }}</button>
      </aside>
      <form @submit.prevent="emit('search', { ...filters })">
        <label class="field">Вид РК:
          <select v-model="filters.kind">
            <option value="">Все</option><option v-for="kind in kinds" :key="kind">{{ kind }}</option>
          </select>
        </label>
        <label class="field">Группа документов:<input v-model="filters.group" /></label>
        <div class="field">
          Дата рег. РК:
          <div class="dates">
            <label>с <input v-model="filters.from" type="date" :max="filters.to" /></label>
            <label>по <input v-model="filters.to" type="date" :min="filters.from" /></label>
          </div>
        </div>
        <label class="field">Рег. №:<input v-model="filters.id" /></label>
        <label class="field">Содержание РК:<input v-model="filters.subject" /></label>
        <label class="field">Корреспондент:<input v-model="filters.sender" /></label>
        <div class="actions">
          <button type="button" class="action" @click="reset()">Очистить</button>
          <button class="action">Найти</button>
        </div>
      </form>
    </div>
  </main>
</template>

<style scoped>
.tabs b { padding: .3rem .6rem }
.search { display: grid; grid-template-columns: 19% auto; min-height: 34rem }
aside { border-right: 1px solid #ccc; padding: 1rem }
aside button { display: block; width: 100%; text-align: left; padding: .5rem; border-bottom: 1px solid #ddd }
aside button:not(.active) { background: #eae8e1 }
aside button:hover { background: #fff3d4 }
strong { display: block; padding: .6rem 0 }
form { padding: 1rem 2rem; max-width: 70rem }
select { width: 50% }
.dates { display: flex; gap: .6rem }
.actions { margin-top: 1.4rem }
</style>
