<script setup lang="ts">
import { canCreateProject } from '../users'
import { FolderOpen, FilePlus2, Inbox, ClipboardCheck, Files } from '@lucide/vue'
import { counts, sections, statuses, visibleSections } from '../documents'

defineEmits<{ register:[] }>()
const icons = { incoming: FolderOpen, inbox: Inbox, review: ClipboardCheck, projects: Files }
</script>

<template>
  <main class="dashboard" aria-label="Рабочее место пользователя">
    <svg class="waves" viewBox="0 0 1440 420" preserveAspectRatio="none" aria-hidden="true">
      <path fill="#d9e0e8" opacity=".48" d="M0 128 Q245 85 565 252 T1150 236 Q1320 152 1440 194 V420 H0Z" />
      <path fill="#fff" opacity=".55" d="M0 190 C420 455 778 428 1090 184 Q1280 32 1440 64 V420 H0Z" />
      <path fill="#cbd5df" opacity=".35" d="M0 325 C295 234 577 400 922 333 S1255 80 1440 122 V420 H0Z" />
      <g fill="none" stroke="#90a3b6" stroke-width=".85" opacity=".35">
        <path v-for="i in 24" :key="i"
          :d="`M0 ${104+i*9} C410 ${70+i*11} 525 ${520-i*6} 900 ${308+i*2} S1260 ${15+i*14} 1440 ${57+i*9}`" />
      </g>
    </svg>
    <template v-for="(title, key) in sections" :key="key">
      <section v-if="visibleSections.includes(key)" class="panel">
        <h2><component :is="icons[key]" aria-hidden="true" />{{ title }}</h2>
        <button v-if="key==='incoming' && canCreateProject" class="register" @click="$emit('register')">
          <FilePlus2 aria-hidden="true"/> Входящий документ
        </button>
        <a v-for="(label, i) of statuses[key]" :key="label" :href="'#/list/' + key + '/' + i">
          {{ label }}
          <span v-if="counts[key][i]" :class="{ fresh: label === 'Новые' || label === 'На ознакомление', late: label === 'Просрочено' }">
            {{ counts[key][i] }}
          </span>
        </a>
      </section>
    </template>
  </main>
</template>

<style scoped>
.dashboard {
  position: relative;
  isolation: isolate;
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  gap: .85rem;
  padding: 2rem 1.4rem 1.5rem;
  background:
    radial-gradient(#8c9aaa29 .75px, transparent 1px) 0 0 / 19px 19px,
    radial-gradient(ellipse at 50% 25%, #fafbfc, #e8ecf1 95%);
}
.waves { position: absolute; z-index: -1; inset: auto 0 0; width: 100%; height: 62%; pointer-events: none }
.panel { flex: 0 1 19.5rem; min-width: 0; padding-bottom: .6rem; background: white }
.panel h2 {
  display: flex;
  align-items: center;
  gap: .55rem;
  padding: .8rem 1rem;
  margin-bottom: .34rem;
  font-size: 1rem;
  font-weight: 600;
  color: #303e4d;
  border-bottom: 1px solid #d5dbe2;
}
h2 svg { width: 1.35rem; height: 1.35rem; color: #506478; stroke-width: 1.8 }
.register, a {
  display: flex;
  height: 2.45rem;
  align-items: center;
  justify-content: space-between;
  padding: 0 .58rem;
  margin: 0 .44rem;
  border-radius: var(--radius);
}
.register { color:var(--blue); font-weight:bold; justify-content:start; gap:.45rem; width:calc(100% - .88rem); font-size:.96rem }
.register svg { width:1.2rem }
.register:hover, a:hover, a:focus-visible { background: var(--hover) }
span { min-width: 1.75rem; padding: 0 .35rem; line-height: 1.55rem; font-size: .95rem; text-align: center; border-radius: var(--radius); background: var(--subtle) }
.fresh { background: #dceaf8; color: #1c548b; font-weight: bold }
.late { background: #fce3e4; color: #a4262e; font-weight: bold }
@media print {
  .dashboard { background: white }
  .waves { display: none }
}
</style>
