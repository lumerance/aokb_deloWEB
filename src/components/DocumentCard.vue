<script setup lang="ts">
import { ref } from 'vue'
import { formatDate, type DocumentRow } from '../documents'
import Modal from './Modal.vue'

const props = defineProps<{ row: DocumentRow }>()
const emit = defineEmits<{ close: []; update: [row: DocumentRow] }>()
const tab = ref('Краткие сведения')
const editing = ref(false)
const resolution = ref(props.row.resolution)
const due = ref(props.row.due)
function patch(fields: Partial<DocumentRow>) { emit('update', { ...props.row, ...fields }) }
function save() {
  patch({ resolution: resolution.value, due: due.value })
  editing.value = false
  tab.value = 'Поручения'
}
</script>

<template>
  <Modal :title="'РК № ' + row.id + ' от ' + formatDate(row.date) + ' (' + row.group + ')'" @close="$emit('close')">
    <div class="card">
      <div class="ribbon">
        <button @click="editing = true">Ввести<br />резолюцию</button>
        <button @click="patch({ personal: !row.personal })">
          {{ row.personal ? 'Убрать из личной папки' : 'Добавить в личную папку' }}
        </button>
        <button @click="patch({ unread: !row.unread })">
          {{ row.unread ? 'Отметить ознакомление' : 'Отметить как новое' }}
        </button>
      </div>
      <aside>
        <button v-for="name in ['Краткие сведения', 'Основные', 'Поручения']" :key="name"
                :class="{ active: tab === name }" @click="tab = name; editing = false">{{ name }}</button>
      </aside>
      <div class="info">
        <form v-if="editing" @submit.prevent="save">
          <label>Текст поручения<textarea v-model="resolution" rows="8" required /></label>
          <label>Срок: <input v-model="due" type="date" required /></label>
          <div class="actions">
            <button class="action">Записать</button>
            <button type="button" class="action" @click="editing = false">Отмена</button>
          </div>
        </form>
        <template v-else>
          <div v-if="tab !== 'Поручения'">
            <p>Рег. №: {{ row.id }} &nbsp; От: {{ formatDate(row.date) }}</p>
            <p class="plan">План: {{ formatDate(row.due) }}</p>
            <p><span>Корреспонденты (1)</span><br /><b>{{ row.sender }}</b></p>
            <p><span>Кому (1)</span><br /><b>Захаров П.Ф.</b></p>
            <p><span>Содержание:</span> {{ row.subject }}</p>
            <p v-if="tab === 'Основные'"><span>Группа документов:</span> {{ row.group }}</p>
          </div>
          <article v-if="tab !== 'Основные' && row.resolution">
            <h3>РУКОВОДСТВО<br />ГЕНЕРАЛЬНЫЙ ДИРЕКТОР</h3>
            <p>Захаров П.Ф. (Отв.)</p><p>{{ row.resolution }}</p>
            <p>Срок: <b>{{ formatDate(row.due) }}</b></p>
            <p class="plan"><b>П.Ф. Захаров</b></p>
          </article>
          <p v-else-if="tab === 'Поручения'">Нет поручений</p>
        </template>
      </div>
      <div class="preview">
        <div>Просмотр документа</div>
        <article>
          <h3>{{ row.sender }}</h3>
          <p>№ {{ row.id }} от {{ formatDate(row.date) }}</p>
          <p class="plan">Захарову П.Ф.</p>
          <p>{{ row.subject }}</p>
        </article>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.card {
  width: 84rem; height: min(81vh, 49rem); display: grid;
  grid-template: auto minmax(0, 1fr) / 7rem 42% 1fr;
  font-size: .88rem; color: #242424; overflow-wrap: anywhere;
}
.ribbon { grid-column: 1 / -1; display: flex }
.ribbon, aside { background: #e8e8e6 }
button:not(.action) { width: 8rem; height: 3.4rem; border: 1px solid #d5d5d5; padding: 0 .4rem }
aside button:not(.action) { width: 100% }
button:hover { background: var(--selection) }
.info { padding: .8rem 1rem; overflow: auto }
.info div p { border-bottom: 1px solid #ddd; padding-bottom: .35rem; margin-bottom: .35rem }
.info span { color: var(--blue) }
.plan { text-align: right }
article { background: white; border: 1px solid #ccc; padding: 1.5rem; margin: 1rem 0 }
article p { margin: 1.4rem 0; white-space: pre-wrap }
h3 { text-align: center; font-size: 1em }
.preview { background: #55595b; overflow: auto }
.preview > div { background: #333639; padding: 1rem; color: white }
.preview article { margin: 1rem; min-height: 95%; font: 1.12rem 'Times New Roman', serif }
.preview h3 { border-bottom: 2px solid black; padding: .85rem }
textarea { width: 100%; margin: .6rem 0 }
</style>
