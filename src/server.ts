import { allDocuments, kindOf, type DocumentRow } from './documents'
import { canCreateProject, me, pages, request, type Account } from './users'
import { docUrl } from './workflow'

export function fromServer(data: any, current: Account): DocumentRow {
  if (!data?.id || !data.section || !data.date || !data.due) throw Error('Неизвестный формат карточки документа')
  return {
    id: String(data.number || data.id), remoteId: data.id, revision: data.revision,
    restricted:Boolean(data.restricted || data.initiator_id || data.current_version_id),
    versionNumber:data.current_version_number ?? data.version_number,
    group:data.group, kind:data.kind || kindOf(data.group), subject:data.subject ?? data.title ?? '',
    sender:data.sender, section:data.section, date:data.date, due:data.due,
    assignee_id:data.initiator_id ?? data.assignee_id ?? (data.section === 'inbox' && !data.restricted && !data.current_version_id && data.kind !== 'Проекты' ? current.id : ''), resolution:data.resolution ?? '',
    status:data.status ?? '', unread:Boolean(data.unread), files:[],
  }
}

export async function loadDocuments(current: Account) {
  const rows = await pages('/documents','documents')
  allDocuments.value = rows.map(row => fromServer(row,current))
}

export async function createDocument(row: DocumentRow, current: Account) {
  if (!canCreateProject.value || current.id !== me.value?.id || current.id !== row.assignee_id) throw Error('Нет прав на создание проекта')
  const {group,subject,sender,date,due,section,assignee_id} = row
  const result = await request('/documents','POST',{group,subject,sender,date,due,section,assignee_id})
  const doc = result?.document ?? result
  const created = fromServer({...row,...doc,id:doc?.id},current)
  return {...created,details:row.details,deadline:row.deadline}
}

export async function updateDocument(row: DocumentRow, changes: Pick<Partial<DocumentRow>,'subject'|'resolution'|'due'>) {
  const result = await request(docUrl(row),'PATCH',{revision:row.revision,...changes})
  const updated = result?.document ?? result
  const fresh = updated?.revision ? updated : await request(docUrl(row))
  const revision = fresh?.document?.revision ?? fresh?.revision
  if (!revision) throw Error('Обновите документ перед следующим изменением')
  row.revision = revision
}
