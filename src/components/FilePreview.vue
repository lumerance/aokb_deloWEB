<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import FileBlocks from './FileBlocks.vue'
import { ChevronLeft, ChevronRight, Minus, Plus, Maximize, Download } from '@lucide/vue'
import {previewFile, previews} from '../attachments'
import { download, extension, readWord, officeFormats, readOffice } from '../files'

const props = defineProps<{ file: File }>()
const file = props.file
const meta = previews.get(file)
const simplified = ref(false)
const warning = ref('')
const pdf = shallowRef<PDFDocumentProxy>()
const pages = shallowRef<ReturnType<typeof readWord>>([])
const count = computed(() => pdf.value?.numPages || pages.value.length || 1)
const page = ref(1)
const zoom = ref(100)
const canvas = ref<HTMLCanvasElement>()
const error = ref('')
const image = ref('')
const wordUrls: string[] = []
const loading = ref(true)
const viewer = ref<HTMLElement>()
let task: ReturnType<typeof import('../pdf').openPdf> | undefined
let closed = false

async function load() {
  error.value=''
  loading.value=true
  let source=file
  try {
    source=await previewFile(file)
  } catch {
    warning.value='Серверная копия недоступна.'
  }
  if (closed) return
  const ext=extension(source)
  simplified.value=officeFormats.includes(ext)
  try {
    if (ext === 'pdf') {
      const [{openPdf},data] = await Promise.all([import('../pdf'),source.arrayBuffer()])
      if (closed) return
      task = openPdf(data)
      pdf.value = await task.promise
    } else if (ext === 'docx') {
      const bytes = new Uint8Array(await source.arrayBuffer())
      if (!closed) pages.value = readWord(bytes,wordUrls)
    } else if (officeFormats.includes(ext)) {
      pages.value=readOffice(new Uint8Array(await source.arrayBuffer()),ext)
    } else if (['txt', 'csv', 'md'].includes(ext)) {
      pages.value = [[{ text: await source.text(), center: false, bold: false }]]
    } else if (['png','jpg','jpeg','gif','webp','bmp'].includes(ext)) {
      image.value = URL.createObjectURL(source)
    } else {
      error.value = ['pending','processing'].includes(meta?.state ?? '') ? 'Копия для просмотра ещё готовится. Откройте карточку позже.' :
        meta?.state==='failed' ? 'Не удалось подготовить копию для просмотра.' :
        'Для этого формата требуется серверная копия в PDF.'
    }
  } catch {
    error.value = 'Не удалось прочитать файл. Проверьте формат и защиту документа.'
  } finally { loading.value = false }
}
onMounted(load)
watch([pdf, page, zoom], async ([doc, number, scale], _, cleanup) => {
  if (!doc) return
  let cancelled = false
  let cancelRender: (() => void) | undefined
  cleanup(() => { cancelled = true; cancelRender?.() })
  try {
    const sheet = await doc.getPage(number)
    if (cancelled || !canvas.value) return
    const base = sheet.getViewport({ scale: 1 })
    const viewport = sheet.getViewport({ scale: Math.min(1400 * scale / 100 / base.width, 4200 / base.height) })
    const target = document.createElement('canvas')
    target.width = viewport.width
    target.height = viewport.height
    const render = sheet.render({ canvas: target, viewport })
    cancelRender = () => render.cancel()
    await render.promise
    if (cancelled || !canvas.value) return
    canvas.value.width = target.width
    canvas.value.height = target.height
    canvas.value.getContext('2d')!.drawImage(target, 0, 0)
  } catch {
    if (!cancelled) error.value = 'Не удалось показать страницу.'
  }
}, { flush: 'post' })
watch(page, () => viewer.value?.scrollTo(0, 0))
onUnmounted(() => {
  closed = true
  wordUrls.forEach(url => URL.revokeObjectURL(url))
  void task?.destroy()
  if (image.value) URL.revokeObjectURL(image.value)
})
function changePage(event: Event) {
  const input = event.target as HTMLInputElement
  page.value = Math.max(1, Math.min(count.value, Math.round(Number(input.value)) || 1))
  input.value = String(page.value)
}
</script>

<template>
  <div class="tools">
    <button title="Предыдущая страница" :disabled="page <= 1" @click="page--"><ChevronLeft /></button>
    <input aria-label="Страница" type="number" min="1" :max="count" :value="page" @change="changePage" @keydown.enter="changePage" />
    из {{ count }}
    <button title="Следующая страница" :disabled="page >= count" @click="page++"><ChevronRight /></button>
    <button title="Уменьшить" :disabled="zoom <= 40" @click="zoom -= 20"><Minus /></button>
    {{ zoom }}%
    <button title="Увеличить" :disabled="zoom >= 300" @click="zoom += 20"><Plus /></button>
    <button title="По ширине" @click="zoom = 100"><Maximize /></button>
    <button title="Скачать файл" @click="download(file)"><Download /></button>
  </div>
  <div ref="viewer" class="viewer">
    <p v-if="loading">Загрузка…</p>
    <p v-else-if="error">{{ warning }} {{ error }}
      <button v-if="meta?.path" @click="load">Повторить</button> <button @click="download(file)">Скачать файл</button></p>
    <div v-else class="sheet" :style="{width: zoom + '%'}">
      <p v-if="simplified || warning" class="notice">{{ warning }} {{ simplified?'Упрощённый просмотр текста и таблиц. Для сверки скачайте оригинал.':'' }}</p>
      <canvas v-if="pdf" ref="canvas" :aria-label="file.name" />
      <img v-else-if="image" :src="image" :alt="file.name" @error="error = 'Не удалось открыть изображение.'" />
      <FileBlocks v-else :blocks="pages[page-1]" />
    </div>
  </div>
</template>

<style scoped>
.notice { padding:.55rem; background:var(--selection); font-size:.9rem }
.tools { background: #101013; color: white; display: flex; align-items: center; justify-content: space-around; height: 2.95rem; flex: none }
.tools button { padding: .36rem; display: flex }
.tools button:hover { background: #444 }
.tools svg { width: 1.25rem; height: 1.25rem; stroke-width: 1.6 }
input { width: 4rem; border: 1px solid #888; background: #242424; border-radius: .4rem; padding: .25rem; text-align: right }
.viewer { overflow: auto; flex: 1; background: #141416; padding: 0 1.4rem 1rem }
.viewer > p { padding: 2rem; color: white }
.viewer button { text-decoration: underline }
.sheet { container-type: inline-size; margin: auto; background: white; color: black }
img, canvas { display: block; width: 100% }
article { font: 2.07cqw/1.26 'Times New Roman', serif; padding: 9% 9% 12% 13%; min-height: 141cqw; white-space: pre-wrap }
</style>
