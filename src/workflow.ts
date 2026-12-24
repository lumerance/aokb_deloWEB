import { online, request, asList, me } from './users'
import { dateAt, type DocumentRow } from './documents'

export interface Participant { user_id: string; due_at: string }
export const decisions = { approve:'Согласен', remark:'Согласен с замечанием', reject:'Не согласен' }
export type Decision = keyof typeof decisions
export interface Step extends Participant {
  id: string
  decision?: Decision
  comment?: string
  decided_at?: string
  viewed?: boolean
}
export interface Workflow { steps: Step[] }
export const docUrl = (row: DocumentRow) => '/documents/' + encodeURIComponent(row.remoteId ?? row.id)
const remarkPrefix = decisions.remark + '\n'
export const rejected = (flow?: Workflow) => flow?.steps.some(s => s.decision === 'reject') ?? false
export function pending(flow: Workflow) {
  return rejected(flow) ? [] : flow.steps.filter(s => !s.decision)
}
export function myStep(row: DocumentRow) {
  return row.flow && pending(row.flow).find(s => s.user_id === me.value?.id)
}
export function demoWorkflow(id: string, date: string): Workflow | undefined {
  if (!['П-12','П-11','Пр-8','Пр-9'].includes(id)) return
  const ids = id.startsWith('П-') ? ['2','3','4','1'] : ['1']
  return {steps:ids.map(user_id => ({
    id:user_id, user_id, due_at:date + 'T17:00',
    ...((user_id !== '1' || id === 'П-11') ? {decision:'approve' as const,decided_at:date,viewed:true} : {})
  }))}
}

export async function fetchWorkflow(row: DocumentRow): Promise<Workflow | undefined> {
  const data = await request(docUrl(row) + '/workflow')
  if (data?.workflow === null) return
  const raw = data?.workflow ?? data
  const history = raw?.steps ? [raw] : asList(raw,'workflows')
  if (!history.length) return
  const last = history.find(w => w.status === 'active') ?? history[0]
  const steps = last.steps ?? history
  return {steps:steps.filter((s:any) => !['sign','signer','signature'].includes(s.kind ?? s.role ?? s.type))
    .map((s:any) => {
      const id = s.id ?? s.step_id
      if (!s.user_id || !id) throw Error('Неизвестный формат этапа согласования')
      const previous = row.flow?.steps.find(step => step.id === id && step.user_id === s.user_id)
      const decision = s.decision ?? ({approved:'approve',rejected:'reject'} as Record<string,string>)[s.status]
      const remark = decision === 'approve' && s.comment?.startsWith(remarkPrefix)
      return {...s, id, decision:remark ? 'remark' : decision,
        comment:remark ? s.comment.slice(remarkPrefix.length) : s.comment,
        viewed:Boolean(s.viewed || s.viewed_at || s.read_at || decision || previous?.viewed)}
    })}
}

export async function syncWorkflow(row: DocumentRow) {
  if (!online) return
  const [detail, flow] = await Promise.all([request(docUrl(row)),fetchWorkflow(row)])
  const doc = detail?.document ?? detail
  if (!Number.isInteger(doc?.revision)) throw Error('Не удалось получить ревизию документа')
  row.revision = doc.revision
  row.status = doc.status ?? row.status
  row.assignee_id = doc.assignee_id ?? row.assignee_id
  row.flow = flow
}

export async function markViewed(row: DocumentRow) {
  const step = row.flow?.steps.find(s => s.user_id === me.value?.id)
  if (!step || step.viewed) return
  if (online) await request('/documents/read','POST',{document_ids:[row.remoteId],unread:false})
  step.viewed = true
  row.unread = false
}

export async function start(row: DocumentRow, reviewers: Participant[]) {
  if (online) {
    await request(docUrl(row) + '/workflow','POST',{revision:row.revision,mode:'parallel',reviewers})
    await syncWorkflow(row)
  } else {
    row.flow = {steps:reviewers.map(p => ({...p,id:p.user_id}))}
    row.status = 'На согласовании'
  }
  await markViewed(row)
}

export async function decide(row: DocumentRow, step: Step, decision: Decision, text: string) {
  if (myStep(row) !== step) throw Error('Этап недоступен')
  const comment = text.trim()
  if (decision !== 'approve' && !comment) throw Error('Введите примечание')
  if (online) {
    await request(docUrl(row) + '/workflow/' + encodeURIComponent(step.id) + '/decision','POST',
      {revision:row.revision,decision:decision === 'remark' ? 'approve' : decision,
        comment:decision === 'remark' ? remarkPrefix + comment : comment})
    return syncWorkflow(row)
  }
  Object.assign(step,{decision,comment,viewed:true,decided_at:dateAt()})
  row.status = decision === 'reject' ? 'Не согласован' : pending(row.flow!).length ? 'На согласовании' : 'Завизирован'
  row.unread = false
}
