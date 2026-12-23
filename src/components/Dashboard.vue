<script setup lang="ts">
import { counts, sections, statuses, visibleSections } from '../documents'
</script>

<template>
  <main class="dashboard" aria-label="Рабочее место пользователя">
    <template v-for="(title, key) in sections" :key="key">
      <section v-if="visibleSections.includes(key)" class="panel">
        <h2>{{ title }}</h2>
        <a v-for="(label, i) of statuses[key]" :key="label" :href="'#/list/' + key + '/' + i">
          {{ label }}
          <span v-if="counts[key][i]" :class="{ fresh: label === 'Новые', late: label === 'Просрочено' }">
            {{ counts[key][i] }}
          </span>
        </a>
      </section>
    </template>
  </main>
</template>

<style scoped>
.dashboard {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  gap: .65rem;
  margin: 2rem .6rem 1.5rem;
}
.panel { flex: 0 1 25rem; padding-bottom: 1.95rem }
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
</style>
