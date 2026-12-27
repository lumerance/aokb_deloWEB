<script setup lang="ts">
import { nextTick, onUnmounted, ref, shallowRef } from 'vue'
import { canView, type DocumentRow } from '../documents'
import { approved, decisions, stepName, timestamp } from '../workflow'
import { userName } from '../users'
import { extension, readWord } from '../files'
import {previewFile} from '../attachments'
import FileBlocks from './FileBlocks.vue'

const props = defineProps<{row:DocumentRow; version:number}>()
const pages = shallowRef<ReturnType<typeof readWord>>([])
const urls:string[] = []
const busy = ref(false)
const error = ref('')
const sheet = ref<HTMLElement>()
let closed = false
function release() {
  urls.forEach(url => URL.revokeObjectURL(url))
  urls.length = 0
  pages.value = []
}
onUnmounted(() => { closed = true; release() })
function picture(data: Blob) {
  const picture = URL.createObjectURL(data)
  urls.push(picture)
  return [{picture}]
}
async function render(file:File) {
  const ext = extension(file)
  if (ext === 'docx') return readWord(new Uint8Array(await file.arrayBuffer()),urls)
  if (['png','jpg','jpeg','gif','webp','bmp'].includes(ext)) return [picture(file)]
  if (['txt','csv','md'].includes(ext)) return [[{text:await file.text(),center:false,bold:false}]]
  if (ext !== 'pdf') throw Error()
  const [{openPdf},data] = await Promise.all([import('../pdf'),file.arrayBuffer()])
  if (closed) return []
  const task = openPdf(data)
  const result = []
  try {
    const pdf = await task.promise
    for (let i=1; i<=pdf.numPages && !closed; i++) {
      const page = await pdf.getPage(i)
      const size = page.getViewport({scale:1})
      const viewport = page.getViewport({scale:2200/Math.max(size.width,size.height)})
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({canvas,viewport}).promise
      const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve))
      if (!blob) throw Error()
      result.push(picture(blob))
    }
    return result
  } finally { await task.destroy() }
}
async function print(includeFiles:boolean) {
  if (busy.value) return
  const row = props.row
  busy.value = true
  error.value = ''
  let fileName = ''
  try {
    const blocks:ReturnType<typeof readWord> = []
    if (includeFiles) {
      for (const file of row.files) {
        if (closed) return
        fileName = file.name
        blocks.push(...await render(await previewFile(file)))
      }
    }
    pages.value = blocks
    await nextTick()
    if (!sheet.value) return
    await Promise.all(Array.from(sheet.value.querySelectorAll('img'), img => img.decode()))
    if (!closed && row === props.row && canView(row) && approved(row.flow)) window.print()
  } catch {
    error.value = 'Не удалось подготовить комплект к печати. Проверьте вложения и распечатайте оригиналы отдельно. ' + fileName
  } finally { busy.value = false; release() }
}
</script>
<template>
  <button :disabled="busy" @click="print(false)">Печать листа</button>
  <button v-if="row.files.length" :disabled="busy" title="Печать по предпросмотру. Вёрстка DOCX может отличаться от оригинала." @click="print(true)">
    {{ busy ? 'Подготовка…' : 'Печать комплекта' }}
  </button>
  <p v-if="error" role="alert">{{ error }}</p>
  <Teleport to="body">
    <div v-if="busy" ref="sheet" class="project-print">
      <h2>Лист согласования · № {{ row.id }} · версия {{ version }}</h2>
      <p>{{ row.subject }}</p>
      <p v-if="row.details?.description" class="description">{{ row.details.description }}</p>
      <p>Инициатор проекта — {{ userName(row.assignee_id) }}</p>
      <ol><li v-for="(file,i) in row.files" :key="i">{{ file.name }}</li></ol>
      <table>
        <thead><tr><th>Визирующий</th><th>Решение</th><th>Примечание</th><th>Дата и время</th><th>Версия</th></tr></thead>
        <tbody>
          <tr v-for="s in row.flow?.steps" :key="s.user_id">
            <td>{{ stepName(s) }}<br>{{ s.position }}</td>
            <td>{{ s.decision && decisions[s.decision] }}</td><td>{{ s.comment }}</td>
            <td>{{ s.decided_at && timestamp(s.decided_at) }}</td><td>{{ s.source_version_number ?? version }}</td>
          </tr>
        </tbody>
      </table>
      <FileBlocks v-for="(blocks,i) in pages" :key="i" :blocks="blocks"/>
    </div>
  </Teleport>
</template>
<style>
.project-print { display:none }
@media print {
  body:has(.project-print) #app, body:has(.project-print) dialog, body:has(.project-print) dialog::backdrop { display:none !important }
  .project-print { display:block; color:black; font:11pt/1.35 Arial; overflow-wrap:anywhere }
  .project-print p { margin:1em 0 }
  .project-print .description { white-space:pre-wrap }
  .project-print tr { break-inside:avoid }
  .project-print td { white-space:pre-wrap }
  .project-print article { break-before:page; font:12pt/1.3 'Times New Roman',serif }
  .project-print img { max-height:94vh; object-fit:contain }
}
</style>
