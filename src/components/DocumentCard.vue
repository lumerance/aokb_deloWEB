<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, Eye, PanelLeftClose, PanelLeftOpen } from '@lucide/vue'
import { dateAt, formatDate, kindOf, type DocumentRow } from '../documents'
import Modal from './Modal.vue'
import Attachments from './Attachments.vue'
import DropMenu from './DropMenu.vue'

const props = defineProps<{ row: DocumentRow }>()
const emit = defineEmits<{ close: []; update: [row: DocumentRow] }>()
const project = computed(() => props.row.section === 'projects')
const type = computed(() => props.row.section === 'inbox' ? 'РК' : 'РКПД')
const tab = ref('Краткие сведения')
const tabs = ['Краткие сведения', 'Основные', 'Визы и подписи', 'Связки', 'Адресаты', 'Поручения']
const editing = ref(false)
const resolution = ref(props.row.resolution)
const due = ref(props.row.due)
const collapsed = ref(false)
const selected = ref(0)
const history = computed(() => props.row.previous ?? [])
const version = ref(history.value.length)
const current = computed(() => version.value === history.value.length)
const signers = computed(() => {
  const people = props.row.id === 'П-12' || props.row.id === 'П-11'
    ? ['Крылова Ирина Александровна', 'Петрова Анна Сергеевна', 'Волков Андрей Петрович'] : []
  if (props.row.status === 'Завизирован') people.push('Захаров П.Ф.')
  return people
})
function patch(fields: Partial<DocumentRow>) { emit('update', { ...props.row, ...fields }) }
function show(name: string) { tab.value = name; editing.value = false; collapsed.value = false }
function save() {
  patch({ resolution: resolution.value, due: due.value })
  show('Поручения')
}
function newVersion() {
  version.value = history.value.length + 1
  patch({ previous: [...history.value, props.row.files], files: [...props.row.files], status: 'На согласовании' })
}
function register() {
  patch({ section: 'inbox', kind: kindOf(props.row.group), status: 'Зарегистрирован', date: dateAt(), unread: true })
}
</script>

<template>
  <Modal :badge="type === 'РКПД' ? 'П' : row.kind[0]" :title="type + ' № ' + row.id + ' от ' + formatDate(row.date) + ' (' + row.group + ')'" @close="$emit('close')">
    <div class="card" :class="{ collapsed }">
      <div class="ribbon">
        <button class="toggle" title="Переключить панель сведений" @click="collapsed = !collapsed">
          <PanelLeftOpen v-if="collapsed" /><PanelLeftClose v-else />
        </button>
        <template v-if="type === 'РКПД'">
          <button :disabled="!current || row.status === 'Завизирован'" @click="patch({ status: 'Завизирован', unread: false }); show('Визы и подписи')">Визировать</button>
          <button @click="newVersion">Новая версия</button>
          <button v-if="project" :disabled="!current || row.status !== 'Завизирован'" @click="register">Направить на регистрацию</button>
        </template>
        <button v-else @click="show('Поручения'); editing = true">Ввести резолюцию</button>
        <button @click="show('Визы и подписи')">Лист согласования</button>
        <button @click="patch({ unread: !row.unread })">{{ row.unread ? 'Отметить ознакомление' : 'Отметить как новое' }}</button>
        <DropMenu label="Еще">
          <template #trigger>Еще ⌄</template>
          <button @click="show('Основные')">Основные сведения</button>
          <button @click="show('Адресаты')">Адресаты</button>
          <button @click="show('Поручения'); editing = true">Ввести резолюцию</button>
        </DropMenu>
      </div>
      <aside>
        <button v-for="name in tabs" :key="name" :class="{ active: tab === name && !collapsed }" @click="show(name)">
          <span>{{ name }}</span>
        </button>
      </aside>
      <div v-show="!collapsed" class="info">
        <div class="divider"><ChevronRight :size="16" /> ≡</div>
        <form v-if="editing" @submit.prevent="save">
          <label>Текст поручения<textarea v-model="resolution" rows="8" required /></label>
          <label>Срок: <input v-model="due" type="date" required /></label>
          <div class="actions">
            <button class="action">Записать</button>
            <button type="button" class="action" @click="editing = false">Отмена</button>
          </div>
        </form>
        <template v-else>
          <template v-if="tab === 'Основные' || tab === 'Краткие сведения'">
            <span class="status" :class="{approved:row.status === 'Завизирован'}">{{ row.status === 'Новые' || !row.status ? (project ? 'На согласовании' : 'Зарегистрирован') : row.status }}</span>
            <p>Рег. №: <b>{{ row.id }}</b>　 От: {{ formatDate(row.date) }}　　 План: {{ formatDate(row.due) }}</p>
            <p>
              <label>Версия: <select v-model="version"><option v-for="n in history.length+1" :key="n" :value="n-1">{{ n }}</option></select></label>
              <label>Оригинал в эл. виде: <input type="checkbox" :checked="row.original" @change="patch({original: !row.original})" /></label>
            </p>
            <div class="line"><span>{{ project ? 'Исполнители' : 'Корреспонденты' }} (1)</span><br /><b>{{ row.sender }}</b> {{ project ? '(Автор)' : '' }}</div>
            <p class="line"><span>Содержание:</span> {{ row.subject }}</p>
            <p v-if="tab === 'Основные'"><span>Группа документов:</span> {{ row.group }}</p>
          </template>
          <template v-if="tab === 'Визы и подписи' || (tab === 'Краткие сведения' && row.section !== 'inbox')">
            <p class="line">Визы и подписи ({{ signers.length }})</p>
            <button v-for="(name,i) in signers" :key="name" class="visa" :title="name" :class="{active:selected===i}" @click="selected=i; show('Визы и подписи')">
              ▪ <b>В</b><span>{{ name }}</span><Eye :size="17" /> Согласен　{{ formatDate(name === 'Захаров П.Ф.' ? dateAt() : row.date) }}
            </button>
            <p v-if="signers.length && tab === 'Визы и подписи'">{{ signers[selected] }} · Согласен</p>
            <p v-if="!signers.length">Виз пока нет</p>
          </template>
          <p v-if="tab === 'Связки'">Связанные документы отсутствуют</p>
          <p v-if="tab === 'Адресаты'"><span>Кому:</span> Захаров П.Ф.</p>
          <template v-if="tab === 'Поручения' || (tab === 'Краткие сведения' && row.section === 'inbox')">
            <article v-if="row.resolution">
              <h3>РУКОВОДСТВО<br />ГЕНЕРАЛЬНЫЙ ДИРЕКТОР</h3>
              <p>Захаров П.Ф. (Отв.)</p><p>{{ row.resolution }}</p>
              <p>Срок: <b>{{ formatDate(row.due) }}</b></p>
              <p class="plan"><b>П.Ф. Захаров</b></p>
            </article>
            <p v-else>Нет поручений</p>
          </template>
        </template>
      </div>
      <Attachments :key="version" :type="type" :files="current ? row.files : history[version]" :readonly="!current" @change="patch({ files: $event })" />
    </div>
  </Modal>
</template>

<style scoped>
.card { height: calc(100dvh - 3.25rem); display: grid; grid-template: 3.35rem minmax(0, 1fr) / 3.25rem minmax(0,1fr) 50%; font-size: 1rem; color: #242424; overflow-wrap: anywhere }
.collapsed { grid-template-columns: 3.25rem minmax(0,1fr) }
.ribbon { grid-column: 1 / -1; display: flex; border-bottom: 1px solid #ccc }
.ribbon, aside { background: #e8e8e6 }
.ribbon > button, aside button { width: 8.85rem; border-right: 1px solid #d5d5d5; padding: 0 .45rem; color: #474747 }
.ribbon .toggle { width: 3.25rem }
aside { overflow: auto; scrollbar-width: thin }
aside button { width: 100%; height: 8.1rem; border-bottom: 1px solid #d5d5d5; display: grid; place-items: center }
aside span { writing-mode: vertical-rl; transform: rotate(180deg); font-size: .94rem }
button:enabled:hover { background: var(--selection) }
.info { padding: .6rem 1.35rem; overflow: auto }
.info p { margin: .35rem 0 }
.line,.divider { border-bottom: 1px solid #c6c3bc; padding-bottom: .28rem; line-height: 1.38 }
.divider { display: flex; align-items: center; margin-bottom: .75rem }
.info span { color: var(--blue) }
.info .status { background: #70849a; color: white; padding: .24rem .46rem; display: inline-block }
.info .approved { background: #62a77b }
label + label { margin-left: 1.3rem }
.visa { display: flex; align-items: center; gap: .65rem; width: 100%; background: #f0eee7; padding: .52rem .7rem; margin-bottom: .18rem; text-align: left }
.visa.active { background: var(--selection) }
.visa b { color: white; background: #5499c5; padding: 0 .25rem }
.visa span { width: 29%; color: #222; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.visa svg { color: #579e70 }
.plan { text-align: right }
article { background: white; border: 1px solid #ccc; padding: 1.5rem; margin: 1rem 0 }
.info article p { margin: 1.4rem 0; white-space: pre-wrap }
h3 { text-align: center; font-size: 1em }
textarea { width: 100%; margin: .6rem 0 }
</style>
