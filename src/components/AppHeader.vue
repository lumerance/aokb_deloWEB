<script setup lang="ts">
import { admin, online, me, activeUsers, accounts, writable } from '../users'
import DropMenu from './DropMenu.vue'
import { sections, statuses } from '../documents'
import { ref } from 'vue'

defineProps<{ page: string }>()
defineEmits<{ open: [dialog: 'registration' | 'project' | 'import' | 'settings' | 'exit'] }>()

const links = [
  ['events', 'События'], ['calendar', 'Календарь'], ['reports', 'Отчеты'],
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
        <DropMenu v-if="writable" label="Регистрация" hover>
          <button @click="$emit('open', 'registration')">Регистрировать документ</button>
          <button @click="$emit('open', 'project')">Регистрировать проект документа</button>
          <a class="separator" href="#/ready">Проекты, готовые к регистрации</a>
          <button @click="$emit('open', 'import')">Из электронных источников</button>
        </DropMenu>
        <DropMenu label="Кабинет" hover>
          <template v-for="(title, key) in sections" :key="key">
            <a :href="'#/list/' + key + '/0'">{{ title }}</a>
            <a v-for="(label, i) in statuses[key].slice(1)" :key="label" class="indent"
               :href="'#/list/' + key + '/' + (i + 1)">{{ label }}</a>
          </template>
        </DropMenu>
        <a v-for="[key, label] in links" :key="key" :href="'#/' + key"
           :aria-current="page === key ? 'page' : undefined">{{ label }}</a>
        <a v-if="admin" href="#/users" :aria-current="page === 'users' ? 'page' : undefined">Пользователи</a>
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
      <span v-if="online" class="user" :title="me?.full_name">{{ me?.full_name }}</span>
      <select v-else class="user" aria-label="Демонстрационный пользователь" :value="me?.id"
              @change="me = accounts.find(u => u.id === ($event.target as HTMLSelectElement).value)">
        <option v-for="u in activeUsers" :key="u.id" :value="u.id">{{ u.full_name }}</option>
      </select>
      <button class="settings" title="Настройки" aria-label="Настройки" @click="$emit('open', 'settings')">
        <svg viewBox="0 0 24 24" fill="#faf9f7" stroke="#828282" stroke-width="1.6" stroke-linejoin="round">
          <path d="M10 2h4l.6 2.4 1.8.8 2.2-1.3 2.7 2.9L20 9l.6 1.4 2.4.6v3l-2.5.7-.7 1.6 1.2 2.1-2.7 2.7-2.1-1.3-1.7.7L14 23h-4l-.6-2.5-1.7-.7-2.1 1.3-2.7-2.7 1.3-2.2-.7-1.5L1 14v-3l2.4-.7.7-1.5-1.3-2.1 2.8-2.8 2.2 1.3 1.6-.7Z"/>
          <circle cx="12" cy="12.5" r="4"/>
        </svg>
      </button>
      <button @click="$emit('open', 'exit')">Выход</button>
    </div>
  </header>
</template>

<style scoped>
header {
  display: grid;
  grid-template-columns: 13.6rem minmax(0, 1fr) auto;
  height: 4.1rem;
  background: var(--paper);
  border-bottom: 1px solid #e6e2d7;
}
.brand {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f3efe3;
  border-right: 1px solid #e2ddce;
}
.brand span { width: 11.7rem; padding-bottom: .15rem }
.brand img { display: block; width: 100%; height: auto }
.brand small { display: block; margin-top: -.58rem; text-align: right; font-size: .8rem; color: #435562 }
.account, .menu, nav, form { display: flex; align-items: center }
.account { border-left: 1px solid #e2ddce; padding: 0 .9rem; gap: 1rem }
.user { width: 9.5rem; border: 0; background: transparent; text-overflow: ellipsis; overflow: hidden; white-space: nowrap }
.settings svg { width: 1.65rem; height: 1.65rem; display: block }
.account button:hover { color: black }
nav { height: 100% }
nav > a { display: flex; align-items: center; padding: 0 .65rem; height: 100% }
nav > a:is(:hover, [aria-current]) { background: var(--selection) }
form { margin-left: auto; margin-right: .9rem; width: 19.8rem; min-width: 0; height: 2.44rem; background: white; border: .2rem solid #faedbc }
input { font: italic 1.19rem Arial, sans-serif; border: 0; min-width: 0; width: 100%; padding: 0 .55rem; background: transparent }
input::placeholder { color: #ccc }
form button { display: grid; place-items: center; flex: none; width: 2.05rem; height: 100%; background: #ffedae; color: #b7a368 }
form button:hover { background: #ffdf71 }
form svg { width: 1.45rem }
</style>
