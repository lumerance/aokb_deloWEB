import type { DocumentRow } from './documents'
import { me, fetchAttachment, request, uploadAttachment } from './users'
import { docUrl, owner } from './workflow'

interface Attachment { id:string; filename:string; previewId?:string; state?:string }
interface Preview { path?:string; state?:string; pdf?:File }
export const previews = new WeakMap<File,Preview>()
export async function previewFile(file:File) {
  const preview=previews.get(file)
  if (!preview?.path) return file
  if (!preview.pdf) {
    const data=await fetchAttachment(preview.path)
    if (!(await data.slice(0,5).text()).startsWith('%PDF-')) throw Error('Некорректная копия для просмотра')
    preview.pdf=new File([data],'preview.pdf',{type:'application/pdf'})
  }
  return preview.pdf
}
// File identity is local to one version. A copied file may have a different server ID.
const ids = new WeakMap<File,string>()
const endpoint = (row:DocumentRow) => docUrl(row)+'/attachments'

function metadata(data:any): Attachment[] | undefined {
  const list = data?.document?.attachments ?? data?.attachments
  if (!Array.isArray(list)) return
  return list.map(item => {
    const id = item.id ?? item.attachment_id
    const filename = item.filename ?? item.name
    if (!id || !filename) throw Error('Не удалось определить вложения проекта')
    return {id:String(id),filename,previewId:item.preview_attachment_id,state:item.preview_status}
  })
}

export async function readFiles(row:DocumentRow,detail:any) {
  const list = metadata(detail)
  if (!list) return
  if (row.flow?.draft && !list.length && row.files.every(file => !ids.has(file))) return
  const files:File[] = []
  for (const {id,filename,previewId,state} of list) {
    let file = row.files.find(f => ids.get(f) === id)
    if (!file) {
      const blob = await fetchAttachment(endpoint(row)+'/'+encodeURIComponent(id))
      file = new File([blob],filename,{type:blob.type})
      ids.set(file,id)
    }
    const office = me.value?.office_preview && /\.(docx?|xlsx?|pptx?|od[stp]|rtf)$/i.test(filename)
    const path = previewId ? endpoint(row)+'/'+encodeURIComponent(previewId) :
      office ? endpoint(row)+'/'+encodeURIComponent(id)+'/preview' : undefined
    previews.set(file,{state,path})
    files.push(file)
  }
  row.files = files
}

async function revisionAfter(row:DocumentRow,result:any) {
  const doc = result?.document ?? result
  const data = Number.isInteger(doc?.revision) ? result : await request(docUrl(row))
  const next = data?.document?.revision ?? data?.revision
  if (!Number.isInteger(next) || next <= (row.revision ?? 0)) throw Error('Сервер не подтвердил новую ревизию. Откройте проект заново.')
  return {data,next}
}

// Mutations are sequential because each request consumes the previous revision.
// Keep confirmed changes on the row, so retry skips successfully uploaded files.
export async function saveFiles(row:DocumentRow,desired:File[],report:(message:string)=>void) {
  const guard = () => {
    if (!owner(row) || !row.remoteId || !row.revision || row.flow?.closed || (row.flow && !row.flow.draft))
      throw Error('Нельзя изменить вложения этой версии.')
    return '?revision='+row.revision
  }
  for (const [i,file] of desired.entries()) {
    if (row.files.includes(file) && ids.has(file)) continue
    const show = (percent:number) => report('Загрузка '+(i+1)+' из '+desired.length+' · '+file.name+' · '+percent+'%')
    show(0)
    const result = await uploadAttachment(endpoint(row)+guard(),file,show)
    const {data:updated,next} = await revisionAfter(row,result)
    const known = row.files.map(f => ids.get(f))
    const added = metadata(updated)?.filter(a => !known.includes(a.id) && a.filename === file.name)
    const id = result?.attachment?.id ?? result?.attachment_id ?? (result?.filename && result.id) ??
      (added?.length === 1 ? added[0].id : undefined)
    if (!id || known.includes(String(id))) throw Error('Сервер не вернул идентификатор файла. Откройте проект заново и проверьте комплект.')
    row.revision = next
    ids.set(file,String(id))
    row.files = [...row.files.filter(f => f !== file),file]
  }
  // Upload replacements before deleting originals, including after a partial failure.
  for (const file of [...row.files]) {
    if (desired.includes(file)) continue
    const id = ids.get(file)
    if (!id) continue // A locally copied attachment was removed before its first upload.
    report('Удаление · '+file.name)
    const result = await request(endpoint(row)+'/'+encodeURIComponent(id)+guard(),'DELETE')
    row.revision = (await revisionAfter(row,result)).next
    row.files = row.files.filter(f => f !== file)
  }
  row.files = [...desired]
}
