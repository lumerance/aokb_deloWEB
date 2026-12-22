<script setup lang="ts">
import { counts, queries, recent, sections, statuses, visibleSections, type Section } from '../documents'

const columns: Section[][] = [['draft', 'inbox', 'review'], ['control', 'projects']]
</script>

<template>
  <main class="dashboard" aria-label="Рабочее место пользователя">
    <div v-for="column in columns" :key="column[0]">
      <template v-for="key in column" :key="key">
        <section v-if="visibleSections.includes(key)" class="panel">
          <h2>{{ sections[key] }}</h2>
          <a v-for="(label, i) of statuses[key]" :key="label" :href="'#/list/' + key + '/' + i">
            {{ label }}
            <span v-if="counts[key][i]" :class="{ fresh: label === 'Новые', late: label === 'Просрочено' }">
              {{ counts[key][i] }}
            </span>
          </a>
        </section>
      </template>
    </div>
    <div class="shortcuts">
      <section class="panel">
        <h2>Последние поисковые запросы</h2>
        <a v-for="i of recent" :key="i" :href="'#/query/' + i">{{ queries[i] }}</a>
      </section>
      <section class="panel">
        <h2>Последние личные папки</h2>
        <a href="#/folders">Мои поручения</a>
      </section>
      <section class="panel">
        <h2>Поиск</h2>
        <a v-for="(label, i) of queries" :key="label" :href="'#/query/' + i">{{ label }}</a>
      </section>
    </div>
  </main>
</template>

<style scoped>
.dashboard {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: .65rem;
  margin: 2rem .6rem 1.5rem;
}
.panel { padding-bottom: 1.95rem }
.panel + .panel { margin-top: -1px }
h2 { height: 2.06rem; display: flex; align-items: center; padding: .1rem .9rem 0 }
a {
  display: flex;
  height: 2rem;
  align-items: center;
  justify-content: space-between;
  padding: .1rem .25rem 0 .9rem;
}
a:hover, a:focus-visible { background: #fff0bd }
span { min-width: 1.4rem; line-height: 1.5rem; text-align: center }
.fresh { background: #fbd55b; font-weight: bold }
.late { background: #ef5c62; color: white; font-weight: bold }
.shortcuts .panel { padding-bottom: 1.9rem }
</style>
