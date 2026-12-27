import { allDocuments, kindOf, type DocumentRow } from './documents'
import { accessLost, canCreateProject, me, pages, refreshUsers, request, type Account } from './users'
import { docUrl, dueDate, parseWorkflow } from './workflow'

export function fromServer(data: any, current: Account): DocumentRow {
  if (!data?.id || !data.section || !data.date || (!data.due && !data.incoming && data.status !== 'Черновик')) throw Error('Неизвестный формат карточки документа')
  return {
    id: String(data.number || data.id), remoteId: data.id, revision: data.revision,
    restricted:Boolean(data.restricted || data.initiator_id || data.current_version_id),
    versionNumber:data.current_version_number ?? data.version_number,
    group:data.group, kind:data.kind || kindOf(data.group), subject:data.subject ?? data.title ?? '',
    sender:data.sender, section:data.section, date:data.date, due:dueDate(data),
    assignee_id:data.initiator_id ?? data.assignee_id ?? (data.section === 'inbox' && !data.restricted && !data.current_version_id && data.kind !== 'Проекты' ? current.id : ''), resolution:data.resolution ?? '',
    flow:data.workflow ? parseWorkflow(data.workflow) : undefined,
    author:data.author, incoming:data.incoming, deadline:data.deadline, reviewDays:data.review_days, draftReviewers:data.draft_reviewers,
    details:{description:data.description ?? '',note:data.note ?? ''},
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
  const extra = current.delo_backend ? {...row.details,review_days:row.reviewDays,draft_reviewers:row.draftReviewers} : {}
  const result = await request('/documents','POST',{group,subject,sender,date,due,section,assignee_id,...extra})
  const doc = result?.document ?? result
  const created = fromServer({...row,...doc,id:doc?.id},current)
  return {...created,details:row.details,reviewDays:row.reviewDays}
}

export async function updateDocument(row: DocumentRow, changes: Pick<Partial<DocumentRow>,'subject'|'resolution'|'due'|'date'> & {review_days?:number;description?:string;note?:string;draft_reviewers?:string[]}) {
  const result = await request(docUrl(row),'PATCH',{revision:row.revision,...changes})
  const updated = result?.document ?? result
  const fresh = updated?.revision ? updated : await request(docUrl(row))
  const revision = fresh?.document?.revision ?? fresh?.revision
  if (!revision) throw Error('Обновите документ перед следующим изменением')
  row.revision = revision
}

// Discard older polls when a receipt has been confirmed while the request was in flight.
let refreshNumber = 0
export async function refreshWorkspace(id?:string) {
  const number = ++refreshNumber
  const account = me.value
  if (!account?.delo_backend) return
  let rows: any[]
  if (id) {
    try {
      rows = [await request('/documents/'+encodeURIComponent(id))]
    } catch (error) {
      if (!accessLost(error)) throw error
      if (account === me.value && number === refreshNumber) {
        allDocuments.value = allDocuments.value.filter(row=>row.remoteId !== id)
      }
      return
    }
  } else {
    const [documents] = await Promise.all([pages('/documents','documents'),refreshUsers()])
    rows = documents
  }
  if (account !== me.value) return
  if (number !== refreshNumber) return false
  function reconcile(row: DocumentRow | undefined, fresh: DocumentRow) {
    if (!row) return fresh
    if ((row.revision ?? 0) > (fresh.revision ?? 0)) return row
    if (row.versionNumber !== fresh.versionNumber) return fresh
    // Keep an open read-only card live, but never silently advance an editor's revision.
    if (row.revision !== fresh.revision && (row.incoming ? !row.incoming.deliveries.length : row.status === 'Черновик')) return fresh
    Object.assign(row,fresh,{files:row.files})
    return row
  }
  if (id) {
    const index = allDocuments.value.findIndex(row=>row.remoteId===id)
    const fresh = fromServer(rows[0],account)
    if (index < 0) allDocuments.value.unshift(fresh)
    else allDocuments.value[index] = reconcile(allDocuments.value[index],fresh)
  } else {
    const current = new Map(allDocuments.value.map(r=>[r.remoteId,r]))
    allDocuments.value = rows.map(item => reconcile(current.get(item.id),fromServer(item,account)))
  }
}

export async function confirmRead(batch:DocumentRow[]) {
  const result = await request('/documents/read','POST',{document_ids:batch.map(r=>r.remoteId),unread:false})
  refreshNumber++
  for (const row of batch) {
    const saved = result?.documents?.find((r:any)=>r.id===row.remoteId)
    if (saved && me.value?.delo_backend) {
      const updated = fromServer(saved,me.value)
      Object.assign(row,updated,{files:row.files})
      const local = allDocuments.value.find(r=>r.remoteId===row.remoteId)
      if (local && local!==row) Object.assign(local,updated,{files:local.files})
    } else row.unread=false
  }
}
