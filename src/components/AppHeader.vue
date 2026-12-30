<script setup lang="ts">
import { admin, online, me, activeUsers, accounts, canCreateProject } from '../users'
import DropMenu from './DropMenu.vue'
import type { DocumentRow } from '../documents'
import Reminders from './Reminders.vue'
import { Settings } from '@lucide/vue'
import { ref } from 'vue'

defineProps<{ page: string }>()
defineEmits<{ open: [dialog: 'incoming' | 'project' | 'settings' | 'exit']; document: [row:DocumentRow] }>()

function shortName(name = '') {
  return name.trim().split(/\s+/).slice(0,2).join(' ')
}
const links = [
  ['archive','Архив'], ['calendar', 'Календарь'], ['reports', 'Отчеты'],
]
const query = ref('')
function search() {
  const text = query.value.trim()
  if (text) location.hash = '/quick/' + encodeURIComponent(text)
}
</script>

<template>
  <header>
    <a class="brand" href="#/" aria-label="ДелоАОКБ — главная страница">
      <span>
        <img src="/delo-aokb.svg" alt="ДелоАОКБ" width="506" height="102" />
        <small>главная страница</small>
      </span>
    </a>
    <div class="menu">
      <nav>
        <DropMenu label="Регистрация" hover>
          <button :disabled="!canCreateProject" @click="$emit('open', 'project')">Регистрация проекта</button>
          <button v-if="canCreateProject" @click="$emit('open', 'incoming')">Регистрация документа</button>
          <a href="#/mine">Мои документы</a>
        </DropMenu>
        <a v-for="[key, label] in links" :key="key" :href="'#/' + key"
           :aria-current="page === key ? 'page' : undefined">{{ label }}</a>
      </nav>
      <form role="search" @submit.prevent="search">
        <input v-model="query" aria-label="Быстрый поиск" type="search" placeholder="Быстрый поиск" />
        <button title="Найти" aria-label="Найти">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.3">
            <circle cx="12" cy="7.5" r="5.6"/><path d="M8 12 2 18"/>
          </svg>
        </button>
      </form>
    </div>
    <div class="account">
      <span v-if="online" class="user" :title="me?.full_name">{{ shortName(me?.full_name) }}</span>
      <select v-else class="user" aria-label="Демонстрационный пользователь" :value="me?.id"
              @change="me = accounts.find(u => u.id === ($event.target as HTMLSelectElement).value)">
        <option v-for="u in activeUsers" :key="u.id" :value="u.id">{{ shortName(u.full_name) }}</option>
      </select>
      <Reminders @open="$emit('document',$event)" />
      <DropMenu label="Настройки" class="settings">
        <template #trigger><Settings /></template>
        <button @click="$emit('open','settings')">Настройка главной страницы</button>
        <a href="#/users">Пользователи</a>
        <template v-if="admin">
          <a href="#/types">Группы документов</a>
          <a href="#/audit">Журнал действий</a>
          <a href="#/activity">Посещения и загрузки</a>
        </template>
      </DropMenu>
      <button @click="$emit('open', 'exit')">Выход</button>
    </div>
  </header>
</template>

<style scoped>
header {
  display: grid;
  grid-template-columns: 13.6rem minmax(0, 1fr) auto;
  height: 4.1rem;
  background: #fff;
  box-shadow: 0 2px 7px #2336510b;
  position: relative;
  z-index: 1;
  border-bottom: 1px solid var(--line);
}
.brand {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f7f8fa;
  border-right: 1px solid #dfe3e8;
}
.brand span { width: 11.7rem; padding-bottom: .15rem }
.brand img { display: block; width: 100%; height: auto }
.brand small { display: block; margin-top: -.58rem; text-align: right; font-size: .8rem; color: #435562 }
.account, .menu, nav, form { display: flex; align-items: center }
.account { border-left: 1px solid #dfe3e8; padding: 0 .9rem; gap: .3rem; height:100% }
.user { font-size: .94rem; max-width: clamp(12rem, 19vw, 23rem); border: 0; background: transparent; overflow-wrap: anywhere; line-height: 1.15 }
select.user { width: 13rem }
.account :deep(.choices) { left:auto; right:0 }
.settings svg { width: 1.65rem; height: 1.65rem; display: block }
.account button:hover { color: black }
nav { height: 100% }
nav > a { display: flex; align-items: center; padding: 0 .65rem; height: 100% }
nav > a:is(:hover, [aria-current]) { background: var(--selection) }
form { margin-left: auto; margin-right: .9rem; width: 19.8rem; min-width: 0; height: 2.44rem; background: white; border: 1px solid #bec7d1; border-radius: 7px; overflow: hidden }
form:focus-within { border-color: var(--blue); box-shadow: 0 0 0 2px var(--selection) }
input { height: 100%; font: 1.05rem Arial, sans-serif; border: 0; min-width: 0; width: 100%; padding: 0 .55rem; background: transparent }
input:focus-visible { outline: none }
input::placeholder { color: #737f8c }
form button { display: grid; place-items: center; flex: none; width: 2.5rem; height: 100%; background: var(--subtle); color: #485d70 }
form button:hover { background: var(--selection) }
form svg { width: 1.28rem }
</style>
