import { connected, online, request, asList, me, activeUsers, userName } from './users'
import {recordEvent} from './audit'
import type { DocumentRow } from './documents'

export interface Participant { user_id: string; due_at: string }
export const decisions = { approve:'Согласен', remark:'Согласен с замечанием', reject:'Не согласен' }
export type Decision = keyof typeof decisions
interface Vote { decision: Decision; comment?: string; decided_at?: string }
export interface Step extends Participant, Partial<Vote> {
  id: string
  viewed?: boolean
  first_viewed_at?: string
  source_version_number?: number
  can_change_decision?: boolean
  history?: Vote[]
  full_name?: string
  position?: string
}
export interface Workflow { steps: Step[]; draft?: boolean; closed?: boolean }
export const docUrl = (row: DocumentRow) => '/documents/' + encodeURIComponent(row.remoteId ?? row.id)
const remarkPrefix = decisions.remark + '\n'
export const accepted = (s:Step) => s.decision === 'approve' || s.decision === 'remark'
export const rejected = (flow?: Workflow) => flow?.steps.some(s => s.decision === 'reject') ?? false
export const approved = (flow?: Workflow) => !!flow?.steps.length && !flow.draft && flow.steps.every(accepted)
export const owner = (row: DocumentRow) => row.assignee_id === me.value?.id && me.value?.active !== false
export const stepName = (s:Step) => s.full_name || userName(s.user_id)
export const timestamp = (value:string) => new Date(value).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'medium'})

export function pending(flow: Workflow) {
  return flow.draft || flow.closed ? [] : flow.steps.filter(s => !s.decision)
}
export function myStep(row: DocumentRow) {
  return row.flow && pending(row.flow).find(s => s.user_id === me.value?.id)
}
export function editableStep(row: DocumentRow) {
  if (!row.flow || row.flow.closed || row.flow.draft || !me.value || me.value.active === false) return
  return row.flow.steps.find(s => s.user_id === me.value!.id && !s.source_version_number &&
    (!s.decision || s.can_change_decision !== false))
}
export function canRevise(row: DocumentRow) {
  return owner(row) && !row.flow?.closed && !row.flow?.draft && rejected(row.flow)
}
export function demoWorkflow(id: string, date: string): Workflow | undefined {
  if (!['П-12','П-11','Пр-8','Пр-9'].includes(id)) return
  const ids = id.startsWith('П-') ? ['2','3','4','1'] : ['1']
  return {steps:ids.map(user_id => ({
    id:user_id, user_id, due_at:date + 'T17:00',
    ...((user_id !== '1' || id === 'П-11') ? {decision:'approve' as const,decided_at:new Date().toISOString(),viewed:true} : {})
  }))}
}

export async function fetchWorkflow(row: DocumentRow): Promise<Workflow | undefined> {
  return parseWorkflow(await request(docUrl(row) + '/workflow'),row.flow)
}

export function parseWorkflow(data:any,prior?:Workflow):Workflow|undefined {
  if (data?.workflow === null) return
  const raw = data?.workflow ?? data
  const history = raw?.steps ? [raw] : asList(raw,'workflows')
  if (!history.length) return
  const last = history.find(w => w.status === 'active') ?? history[0]
  const steps = last.steps ?? history
  const result: Step[] = steps.filter((s:any) => !['sign','signer','signature'].includes(s.kind ?? s.role ?? s.type))
    .map((s:any) => {
      const id = s.id ?? s.step_id
      if (!s.user_id || !id) throw Error('Неизвестный формат этапа согласования')
      const previous = prior?.steps.find(step => step.id === id && step.user_id === s.user_id)
      const decision = s.decision ?? ({approved:'approve',rejected:'reject'} as Record<string,string>)[s.status]
      const remark = decision === 'approve' && s.comment?.startsWith(remarkPrefix)
      const first_viewed_at = s.first_viewed_at || s.viewed_at || s.read_at || previous?.first_viewed_at
      const votes = s.history?.map((v:any) => v.decision==='approve_with_comment' ? {...v,decision:'remark'} : v)
      return {...s, history:votes, id, first_viewed_at, decision:remark || decision==='approve_with_comment' ? 'remark' : decision,
        comment:remark ? s.comment.slice(remarkPrefix.length) : s.comment,
        viewed:Boolean(s.viewed || first_viewed_at || previous?.viewed)}
    })
  // Older APIs return only the new assignments, without the carried approvals.
  for (const step of prior?.draft ? prior.steps : []) {
    if (step.source_version_number && !result.some(s => s.user_id === step.user_id)) result.push(step)
  }
  return {steps:result,closed:Boolean(last.closed_at || last.status === 'closed'),draft:last.status === 'draft'}
}

export async function syncWorkflow(row: DocumentRow, submitted = false) {
  if (!online) return
  const [detail, remote] = await Promise.all([request(docUrl(row)),connected.value ? undefined : fetchWorkflow(row)])
  const flow = connected.value ? parseWorkflow(detail) : remote
  const doc = detail?.document ?? detail
  if (!Number.isInteger(doc?.revision)) throw Error('Не удалось получить ревизию документа')
  if (!connected.value && row.flow?.draft && !submitted) {
    if (row.revision !== doc.revision) throw Error('Версия изменилась. Обновите список документов.')
    return detail
  }
  row.revision = doc.revision
  const number=doc.current_version_number ?? doc.version_number
  if (number && row.versionNumber !== number) row.files=[]
  row.versionNumber = doc.current_version_number ?? doc.version_number ?? row.versionNumber
  row.subject = doc.subject ?? doc.title ?? row.subject
  row.due = dueDate(doc) ?? row.due
  if (doc.description != null || doc.note != null) row.details={description:doc.description ?? '',note:doc.note ?? ''}
  row.status = doc.status ?? row.status
  row.assignee_id = doc.initiator_id ?? doc.assignee_id ?? row.assignee_id
  row.flow = flow
  if (connected.value) {
    row.date = doc.date
    row.deadline = doc.deadline
    row.reviewDays = doc.review_days
    row.draftReviewers = doc.draft_reviewers
    row.unread = doc.unread
  }
  return detail
}

export async function markViewed(row: DocumentRow) {
  if (row.flow?.draft || row.flow?.closed) return
  const step = row.flow?.steps.find(s => s.user_id === me.value?.id)
  if (!step || step.viewed) return
  if (online) await request('/documents/read','POST',{document_ids:[row.remoteId],unread:false,version_number:connected.value ? row.versionNumber : undefined})
  step.viewed = true
  step.first_viewed_at = new Date().toISOString()
  row.unread = false
}

export function dueDate(doc: {deadline?:string; due:string}) {
  return doc.deadline && /(?:Z|[+-]\d{2}:\d{2})$/.test(doc.deadline)
    ? new Date(doc.deadline).toLocaleDateString('sv-SE') : doc.due
}

export function participants(list: {user_id:string}[], days: number) {
  if (!list.length) throw Error('Добавьте хотя бы одного визирующего')
  if (list.length > 30) throw Error('Допустимо до 30 визирующих')
  if (new Set(list.map(p => p.user_id)).size !== list.length) throw Error('Визирующие не должны повторяться')
  const due_at = new Date(Date.now()+days*86400000).toISOString()
  return list.map(({user_id}) => {
    if (!activeUsers.value.some(u => u.id === user_id)) throw Error('Выберите активных сотрудников')
    return {user_id,due_at}
  })
}

export async function start(row: DocumentRow, reviewers: Participant[]) {
  if (!owner(row) || row.flow?.closed || !reviewers.length || (row.flow?.steps.length && !row.flow.draft)) throw Error('Нельзя начать согласование')
  const draft = row.flow?.draft && row.flow.steps.length ? row.flow : undefined
  if (draft) {
    const required = draft.steps.filter(s => !accepted(s))
    if (required.length !== reviewers.length || required.some(s => !reviewers.some(r => r.user_id === s.user_id)))
      throw Error('Состав повторного согласования изменился')
  }
  if (online) {
    await request(docUrl(row) + '/workflow','POST',{revision:row.revision,mode:'parallel',reviewers:connected.value ? reviewers.map(({user_id})=>({user_id})) : reviewers})
    await syncWorkflow(row,true)
  } else {
    row.deadline = reviewers[0].due_at
    row.due = dueDate(row)
    const steps = reviewers.map(p => {
      const user = activeUsers.value.find(u => u.id === p.user_id)!
      return {...p,id:p.user_id,full_name:user.full_name,position:user.position}
    })
    row.flow = {steps:draft ? draft.steps.map(s => accepted(s) ? {...s,due_at:reviewers[0].due_at} :
      steps.find(p => p.user_id === s.user_id)!) : steps}
    row.status = draft ? 'На повторном согласовании' : 'На согласовании'
  }
  await markViewed(row)
}

export async function decide(row: DocumentRow, step: Step, decision: Decision, text: string) {
  if (editableStep(row) !== step) throw Error('Этап недоступен')
  const comment = text.trim()
  if (decision !== 'approve' && !comment) throw Error('Введите примечание')
  if (online) {
    await request(docUrl(row) + '/workflow/' + encodeURIComponent(step.id) + '/decision','POST',
      {revision:row.revision,decision:decision === 'remark' ? (connected.value ? 'approve_with_comment' : 'approve') : decision,
        comment:!connected.value && decision === 'remark' ? remarkPrefix + comment : comment})
    return syncWorkflow(row)
  }
  recordEvent('decision')
  if (step.decision) {
    step.history ??= []
    step.history.push({decision:step.decision,comment:step.comment,decided_at:step.decided_at})
  }
  Object.assign(step,{decision,comment,viewed:true,decided_at:new Date().toISOString()})
  row.status = rejected(row.flow) ? 'Требует доработки' : approved(row.flow) ? 'Согласован' :
    row.previous?.length ? 'На повторном согласовании' : 'На согласовании'
  row.unread = false
}

export async function createVersion(row: DocumentRow) {
  if (!canRevise(row)) throw Error('Новая версия недоступна')
  const {files,flow,status,due,deadline,subject,details,date} = row
  const previous = row.previous ?? []
  const number = row.versionNumber ?? previous.length+1
  if (online) {
    const result = await request(docUrl(row) + '/actions','POST',{revision:row.revision,action:'new_version'})
    const doc = result?.document ?? result
    const fresh = doc?.revision ? doc : await request(docUrl(row))
    const revision = fresh?.document?.revision ?? fresh?.revision
    if (!Number.isInteger(revision)) throw Error('Не удалось получить новую ревизию')
    row.revision = revision
  }
  recordEvent('version')
  flow!.closed = true
  row.previous = [...previous,{files,flow,status,due,deadline,subject,details,date,versionNumber:number}]
  row.versionNumber=number+1
  row.files = online ? files.map(f => new File([f],f.name,{type:f.type,lastModified:f.lastModified})) : [...files]
  row.flow = {draft:true,steps:flow!.steps.map(s => accepted(s)
    ? {...s,source_version_number:s.source_version_number ?? number,viewed:false,first_viewed_at:undefined,due_at:''}
    : {id:s.user_id,user_id:s.user_id,due_at:''})}
  row.deadline = undefined
  row.due = ''
  row.status = 'Черновик'
}
