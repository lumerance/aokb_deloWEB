<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ page: string }>()
defineEmits<{ open: [dialog: 'registration' | 'settings' | 'exit'] }>()

const links = [
  ['search', 'Поиск'], ['cabinet', 'Кабинет'], ['folders', 'Личные папки'],
  ['events', 'События'], ['calendar', 'Календарь'], ['reports', 'Отчеты'],
]
const query = ref('')
function search() {
  const text = query.value.trim()
  location.hash = text ? '/quick/' + encodeURIComponent(text) : '/search'
}
</script>

<template>
  <header>
    <a class="brand" href="#/" aria-label="ДЕЛО-WEB — главная страница">
      <img src="/delo.svg" alt="" />
      <span class="brand-name">ДЕЛО-<span>WEB</span><small>главная страница</small></span>
    </a>
    <div class="account">
      <span>Центральная картотека / Захаров П.Ф.</span>
      <span class="user">Захаров П.Ф.</span>
      <button class="settings" title="Настройки" aria-label="Настройки" @click="$emit('open', 'settings')">
        <svg viewBox="0 0 24 24" fill="#faf9f7" stroke="#828282" stroke-width="1.6" stroke-linejoin="round">
          <path d="M10 2h4l.6 2.4 1.8.8 2.2-1.3 2.7 2.9L20 9l.6 1.4 2.4.6v3l-2.5.7-.7 1.6 1.2 2.1-2.7 2.7-2.1-1.3-1.7.7L14 23h-4l-.6-2.5-1.7-.7-2.1 1.3-2.7-2.7 1.3-2.2-.7-1.5L1 14v-3l2.4-.7.7-1.5-1.3-2.1 2.8-2.8 2.2 1.3 1.6-.7Z"/>
          <circle cx="12" cy="12.5" r="4"/>
        </svg>
      </button>
      <button @click="$emit('open', 'exit')">Выход</button>
    </div>
    <div class="menu">
      <nav>
        <button @click="$emit('open', 'registration')">Регистрация</button>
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
  </header>
</template>

<style scoped>
header {
  display: grid;
  grid-template: 2.9rem 2.8rem / 17.55% auto;
  background: var(--paper);
  border-bottom: 1px solid #e6e2d7;
}
.brand {
  display: flex;
  grid-row: span 2;
  align-items: center;
  justify-content: center;
  gap: .9rem;
  background: #f3efe3;
  border-right: 1px solid #e2ddce;
}
.brand img { width: 3.35rem; height: 3.35rem }
.brand-name { font: italic 1.65rem/1 Arial, sans-serif; letter-spacing: -.05rem; color: #435898; transform: scaleX(.94); transform-origin: left center; margin-right: -.52rem }
.brand-name span { color: #de771a }
small { display: block; font: normal .8rem/1.1 Arial, sans-serif; text-align: right; letter-spacing: normal; color: #393939; padding-right: .25rem }
.account, .menu, nav, form { display: flex; align-items: center }
.account { background: var(--sand); padding: 0 .45rem 0 .65rem; gap: 1.35rem }
.user { margin-left: auto }
.settings svg { width: 1.65rem; height: 1.65rem; display: block }
.account button:hover { color: black }
nav { height: 100% }
nav > * { display: flex; align-items: center; padding: 0 .65rem; height: 100% }
nav > :is(:hover, [aria-current]) { background: var(--selection) }
form { margin-left: auto; margin-right: .55rem; width: 19.8rem; height: 2.44rem; background: white; border: .2rem solid #faedbc }
input { font: italic 1.19rem Arial, sans-serif; border: 0; width: 100%; padding: 0 .55rem; background: transparent }
input::placeholder { color: #ccc }
form button { display: grid; place-items: center; flex: none; width: 2.05rem; height: 100%; background: #ffedae; color: #b7a368 }
form button:hover { background: #ffdf71 }
form svg { width: 1.45rem }
</style>
