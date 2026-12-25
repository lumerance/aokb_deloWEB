<script setup lang="ts">
import { computed, ref } from 'vue'
import { documents, dateAt } from '../documents'
const offset = ref(0)
const month = computed(() => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth() + offset.value, 1)
})
const days = computed(() => {
  const start = month.value
  const gap = (start.getDay() + 6) % 7
  const count = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  return Array.from({ length: count }, (_, n) => {
    const date = new Date(start.getFullYear(), start.getMonth(), n + 1)
    const key = date.toLocaleDateString('sv-SE')
    return { day: n + 1, key, column: (gap + n) % 7 + 1, rows: documents.value.filter(row => row.due === key) }
  })
})
</script>

<template>
  <main class="panel workspace">
    <h2 class="actions">
      <button class="action" @click="offset = 0">Сегодня</button>
      <button aria-label="Предыдущий месяц" class="action" @click="offset--">‹</button>
      {{ month.toLocaleDateString('ru', { month: 'long', year: 'numeric' }) }}
      <button aria-label="Следующий месяц" class="action" @click="offset++">›</button>
    </h2>
    <div class="month">
      <b v-for="day in ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']" :key="day">{{ day }}</b>
      <a v-for="d in days" :key="d.key" :href="'#/day/' + d.key" :style="{ gridColumn: d.column }"
         :class="{ active: d.key === dateAt() }">
        {{ d.day }}
        <span v-for="row in d.rows" :key="row.id" :title="row.subject">{{ row.id }} · {{ row.subject }}</span>
      </a>
    </div>
  </main>
</template>

<style scoped>
.actions { justify-content: center; gap: 1rem }
.month { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; background: var(--line) }
b { text-align: center; background: var(--subtle); padding: .35rem }
a { padding: .4rem; min-height: 6rem; background: white }
a:hover { background: var(--hover) }
span { background: #e6effc; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: .2rem; padding: .2rem }
</style>
