<script setup lang="ts">
import { computed, ref } from 'vue'
import { dateAt, documents, groups, includesText, kindOf, type DocumentRow } from '../documents'
import Modal from './Modal.vue'

const props = defineProps<{ mode: 'registration' | 'project' | 'import' }>()
const project = props.mode === 'project'
const files = ref<File[]>([])
function pick(event: Event) {
  files.value = Array.from((event.target as HTMLInputElement).files ?? [])
  if (!subject.value) subject.value = files.value[0]?.name ?? ''
}
const emit = defineEmits<{ close: []; created: [row: DocumentRow] }>()
const categories = ['Все группы документов', 'Входящие документы', 'Исходящие документы',
  'Письма граждан', 'Служебные записки', 'Приказы', 'Договоры', 'Заявки']
const category = ref(0)
const term = ref('')
const date = ref(dateAt())
const selected = ref('')
const sender = ref('')
const subject = ref('')
const due = ref(dateAt(7))
const filtered = computed(() => groups.filter(group => {
  const cat = categories[category.value]
  return includesText(group, term.value) && (category.value === 0 || group === cat || kindOf(group) + ' документы' === cat)
}))
function create() {
  const kind = project ? 'Проекты' : kindOf(selected.value)
  const row: DocumentRow = {
    id: kind[0] + '-' + (100 + documents.value.length), kind, group: selected.value,
    date: date.value, due: due.value, subject: subject.value, sender: sender.value,
    files: files.value, section: project ? 'projects' : 'inbox', status: 'Новые', unread: true, resolution: '',
  }
  documents.value.unshift(row)
  emit('created', row)
}
</script>

<template>
  <Modal :title="project ? 'Регистрация РКПД' : mode === 'import' ? 'Из электронных источников' : 'Регистрация РК'" @close="$emit('close')">
    <template v-if="!selected">
      <div class="picker">
        <aside>
          <button v-for="(label, i) of categories" :key="label" :class="{ active: i === category }"
                  @click="category = i">{{ label }}</button>
        </aside>
        <div class="choices">
          <input v-model="term" placeholder="Поиск по перечню" aria-label="Поиск по перечню" autofocus />
          <button v-for="group of filtered" :key="group" @click="selected = group">
            <b :class="{ incoming: kindOf(group) === 'Входящие' }">{{ kindOf(group)[0] }}</b>{{ group }}
          </button>
          <p v-if="!filtered.length" class="empty">Группы не найдены</p>
        </div>
      </div>
      <div class="actions">
        <label>Дата РК <input v-model="date" type="date" class="control" required /></label>
        <button class="action" @click="$emit('close')">Отмена</button>
      </div>
    </template>
    <form v-else @submit.prevent="create">
      <h2>{{ selected }}</h2>
      <label class="field">Файлы<input type="file" multiple :required="mode === 'import'" @change="pick" /></label>
      <label class="field">Дата регистрации<input v-model="date" type="date" required /></label>
      <label class="field">Корреспондент<input v-model.trim="sender" required /></label>
      <label class="field">Содержание<textarea v-model.trim="subject" required rows="5" /></label>
      <label class="field">Срок исполнения<input v-model="due" type="date" :min="date" required /></label>
      <div class="actions">
        <button type="button" class="action" @click="selected = ''; files = []">Назад</button>
        <button class="action" :disabled="!sender || !subject">Зарегистрировать</button>
        <button type="button" class="action" @click="$emit('close')">Отмена</button>
      </div>
    </form>
  </Modal>
</template>

<style scoped>
.picker { width: 68rem; height: min(60vh, 38rem); display: grid; grid-template-columns: 12rem 1fr }
aside { background: #e8e8e6; overflow: auto }
.picker button { width: 100% }
aside button { min-height: 3rem; border-bottom: 1px solid #ccc }
.choices { overflow: auto; background: white }
.choices input { width: 100%; padding: .35rem; border: 0; border-bottom: 1px solid #ddd; font: italic 1.2rem Arial }
.choices button { text-align: left; padding: .22rem .45rem }
.picker button:hover { background: #fff3d4 }
b { display: inline-block; border-radius: 50%; width: 1.2rem; text-align: center; margin-right: .4rem; color: white; background: #4ca3d8 }
.incoming { background: orange }
.actions { padding: 1rem; border-top: 1px solid #ccc }
.actions label { margin-right: auto }
form { padding: 1rem; width: 51rem }
h2 { font-size: 1.2rem; margin-bottom: 1rem }
</style>
