<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, FilePlus2, FileX2, Download, Expand, Shrink, Files, FilePenLine } from '@lucide/vue'
import DropMenu from './DropMenu.vue'
import FilePreview from './FilePreview.vue'
import Modal from './Modal.vue'
import { download, extension, fileSize } from '../files'

const props = defineProps<{ files: File[]; type: string; readonly: boolean }>()
const emit = defineEmits<{ change: [files: File[]] }>()
const index = ref(0)
const current = computed(() => props.files[index.value])
const picker = ref<HTMLInputElement>()
const manage = ref(false)
const replacement = ref<HTMLInputElement>()
const replacing = ref(0)
const generation = ref(0)
const total = computed(() => fileSize(props.files.reduce((sum,file) => sum + file.size,0)))
function chooseReplacement(pos:number) {
  replacing.value = pos
  replacement.value?.click()
}
function replaceFile() {
  const file = replacement.value?.files?.[0]
  if (props.readonly || !file || !props.files[replacing.value]) return
  const next = [...props.files]
  index.value = replacing.value
  next[index.value] = file
  generation.value++
  emit('change',next)
  replacement.value!.value = ''
  manage.value = false
}
const expanded = ref(false)
const toRemove = ref<number>()
watch(() => props.files, files => { if (!files[index.value]) index.value = 0 })
function add(list?: FileList | null) {
  if (props.readonly || !list?.length) return
  index.value = props.files.length
  emit('change', [...props.files, ...list])
  if (picker.value) picker.value.value = ''
  manage.value = false
}
function remove() {
  const pos = toRemove.value
  if (props.readonly || pos === undefined) return
  if (index.value > pos || index.value === props.files.length - 1) index.value = Math.max(0, index.value - 1)
  emit('change', props.files.filter((_, i) => i !== pos))
  toRemove.value = undefined
}
function icon(file: File) {
  const ext = extension(file)
  return ext === 'docx' || ext === 'doc' ? 'W' : ext.slice(0, 3)
}
</script>

<template>
  <div class="attachments" :class="{expanded}" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files)">
    <input ref="picker" :disabled="readonly" hidden type="file" multiple aria-label="Загрузить файлы" @change="add(picker?.files)" />
    <input ref="replacement" :disabled="readonly" hidden type="file" aria-label="Выбрать замену" @change="replaceFile" />
    <div class="bar">
      <DropMenu label="Список файлов" class="file-menu">
        <template #trigger>
          <b v-if="current" class="icon" :class="extension(current)">{{ icon(current) }}</b>
          <span class="filename" :title="current?.name">{{ current?.name || 'Файлы' }}</span><ChevronDown />
        </template>
        <div class="heading"><b>{{ type }}</b><button @click="manage = true">Управление файлами</button></div>
        <button v-for="(file,i) in files" :key="i" class="entry" :class="{active:i===index}" :title="file.name" @click="index = i">
          <b class="icon" :class="extension(file)">{{ icon(file) }}</b>
          <span class="filename">{{ file.name }}</span><small>{{ fileSize(file.size) }}</small>
        </button>
      </DropMenu>
      <small v-if="files.length" :title="'Общий размер '+total">{{ index+1 }}/{{ files.length }}</small>
      <button v-if="!readonly && current" title="Заменить файл" @click="chooseReplacement(index)"><FilePenLine /></button>
      <button v-if="!readonly" title="Добавить файлы" @click="picker?.click()"><FilePlus2 /></button>
      <button title="Управление файлами" @click="manage = true"><Files /></button>
      <button v-if="!readonly" title="Удалить файл" :disabled="!current" @click="toRemove = index"><FileX2 /></button>
      <button :title="expanded ? 'Свернуть' : 'Развернуть'" @click="expanded = !expanded">
        <Shrink v-if="expanded" /><Expand v-else />
      </button>
    </div>
    <FilePreview v-if="current" :key="index + ':' + files.length + ':' + generation" :file="current" />
    <div v-else class="empty">
      <p v-if="readonly">В этой версии нет файлов.</p>
      <p v-else>Перетащите файлы сюда или выберите их на компьютере.</p>
      <button v-if="!readonly" class="action" @click="picker?.click()">Добавить файлы</button>
    </div>
    <Modal v-if="manage" title="Управление файлами" @close="manage = false">
      <div class="manager">
        <div v-for="(file, i) of files" :key="i" class="entry" :class="{active:i===index}">
          <button class="filename" :title="file.name" @click="index = i; manage = false">{{ file.name }}</button>
          <small>{{ fileSize(file.size) }}</small>
          <button title="Скачать" @click="download(file)"><Download /></button>
          <button v-if="!readonly" title="Заменить" @click="chooseReplacement(i)"><FilePenLine /></button>
          <button v-if="!readonly" title="Удалить" @click="toRemove = i"><FileX2 /></button>
        </div>
        <p v-if="!files.length">Файлов нет</p>
        <p v-else class="summary">Файлов в комплекте — {{ files.length }} · {{ total }}</p>
        <div class="actions">
          <button v-if="!readonly" class="action" @click="picker?.click()">Добавить файлы</button>
          <button class="action" @click="manage = false">Готово</button>
        </div>
      </div>
    </Modal>
    <Modal v-if="toRemove !== undefined" title="Удаление файла" @close="toRemove = undefined">
      <div class="manager">
        Удалить «{{ files[toRemove].name }}» из карточки?
        <div class="actions">
          <button class="action" @click="remove">Удалить</button>
          <button class="action" @click="toRemove = undefined">Отмена</button>
        </div>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.attachments { display: flex; flex-direction: column; min-width: 0; border-left: 1px solid var(--line); background: var(--paper); padding: 0 .35rem .5rem .7rem }
.expanded { position: absolute; inset: 3.25rem 0 0; z-index: 3 }
.bar, .entry, .heading { display: flex; align-items: center; gap: .55rem }
.bar { height: 2.45rem; flex: none; padding-right: .4rem; position: relative }
.bar > button:hover { color: #1672b9 }
.bar svg,.manager svg { width: 1.4rem; height: 1.4rem; stroke-width: 1.45; display: block }
.file-menu { flex: 1; min-width: 0; position: static }
.file-menu :deep(.trigger) { gap: .4rem; padding: 0 .45rem }
.file-menu :deep(.choices) { width: min(100%,36rem); background: white; max-height: 65vh }
.filename { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; text-align: left }
.icon { white-space: nowrap; font: bold .5rem/1.35rem Arial; color: white; background: #617280; width: 1.22rem; flex: none; text-transform: uppercase; text-align: center; clip-path: polygon(0 0,74% 0,100% 24%,100% 100%,0 100%) }
.icon.pdf { background: #a13544 }
.icon.docx, .icon.doc { font-size: .82rem; background: #305581 }
.heading { padding: .5rem 1rem; justify-content: space-between }
.heading button { width: auto!important; text-decoration: underline; font-weight: bold; padding: 0!important }
.entry { display: flex!important; padding: .45rem 1rem!important; border-top: 1px solid #ddd }
small { font-size: .94em; color: #818181 }
.summary { margin-top:.8rem }
.manager { width: min(43rem,90vw); padding: 1rem }
.actions,.empty button { margin-top: 1rem }
</style>
