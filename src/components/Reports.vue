<script setup lang="ts">
import { computed } from 'vue'
import { documents, inSection, kinds, matches, sections } from '../documents'

defineProps<{ report?: string }>()
const reports = ['Справка-напоминание', 'Сводка об исполнении', 'Сведения о документообороте']
const overview = computed(() => Object.entries(sections).map(([key, name]) => {
  const rows = documents.value.filter(row => inSection(row,key))
  return [name, rows.length, rows.filter(row => matches(row,'Новые',key)).length, rows.filter(row => matches(row, 'Просрочено',key)).length]
}))
</script>
<template>
  <main>
    <ol v-if="!report">
      <li v-for="(label, i) of reports" :key="label"><a :href="'#/reports/' + (i + 1)">{{ label }}</a></li>
    </ol>
    <template v-else>
      <a href="#/reports">Отчеты</a>
      <h2>{{ reports[Number(report) - 1] }}</h2>
      <table v-if="report === '3'">
        <thead><tr><th>Группа документов</th><th>Зарегистрировано</th></tr></thead>
        <tbody>
          <tr v-for="kind in kinds" :key="kind">
            <td>{{ kind }}</td><td>{{ documents.filter(r => r.kind === kind).length }}</td>
          </tr>
          <tr><th>Всего</th><th>{{ documents.length }}</th></tr>
        </tbody>
      </table>
      <table v-else>
        <thead><tr><th>Папка</th><th>Всего</th><th>Новые</th><th>Просрочено</th></tr></thead>
        <tbody>
          <tr v-for="row in overview" :key="row[0]">
            <td v-for="(value, i) in row" :key="i">{{ value }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="report === '1'"><a href="#/list/inbox/3">Просроченные документы на исполнении</a></p>
    </template>
  </main>
</template>
<style scoped>
main { padding: 2.5rem; background: #f7f7f7; flex: 1; font-family: 'Times New Roman', serif }
h2 { text-align: center; color: var(--blue); font-size: 1.2rem }
table { margin: 1.5rem 0; font: .9rem Arial, sans-serif }
a { color: #145fa2; text-decoration: underline }
</style>
