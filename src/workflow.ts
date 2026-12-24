import { online, request, asList, me } from './users'
import { dateAt, type DocumentRow } from './documents'

export interface Participant { user_id: string; due_at: string }
export interface Step extends Participant {
  id: string
  kind: 'reviewer' | 'signer'
  decision?: 'approve' | 'reject'
  comment?: string
  decided_at?: string
}
export type Mode = 'parallel' | 'sequential'
export interface Workflow { mode: Mode; steps: Step[] }
export const docUrl = (row: DocumentRow) => '/documents/' + encodeURIComponent(row.remoteId ?? row.id)

export function pending(flow: Workflow) {
  if (flow.steps.some(s => s.decision === 'reject')) return []
  const left = flow.steps.filter(s => !s.decision)
  const reviewers = left.filter(s => s.kind === 'reviewer')
  const stage = reviewers.length ? reviewers : left
  return flow.mode === 'sequential' ? stage.slice(0,1) : stage
}

export function demoWorkflow(id: string, date: string): Workflow | undefined {
  if (!['П-12','П-11','Пр-8','Пр-9'].includes(id)) return
  const ids = id.startsWith('П-') ? ['2','3','4','1'] : ['1']
  return {mode:'parallel',steps:ids.map(user_id => ({
    id:user_id, user_id, kind:'reviewer', due_at:date + 'T17:00',
    ...((user_id !== '1' || id === 'П-11') ? {decision:'approve' as const,decided_at:date} : {})
  }))}
}

export async function syncWorkflow(row: DocumentRow) {
  if (!online) return
  const [detail, data] = await Promise.all([request(docUrl(row)),request(docUrl(row) + '/workflow')])
  const doc = detail?.document ?? detail
  if (!Number.isInteger(doc?.revision)) throw Error('Не удалось получить ревизию документа')
  row.revision = doc.revision
  row.status = doc.status ?? row.status
  row.assignee_id = doc.assignee_id ?? row.assignee_id
  const raw = data?.workflow ?? data
  const history = raw?.steps ? [raw] : asList(raw,'workflows')
  if (!history.length) { row.flow = undefined; return }
  const last = history.find(w => w.status === 'active') ?? history[0]
  const steps = last.steps ?? history
  row.flow = {mode:last.mode ?? 'parallel',steps:steps.map((s: any) => {
    if (!s.user_id || !(s.id ?? s.step_id)) throw Error('Неизвестный формат этапа согласования')
    return {...s, id:s.id ?? s.step_id,
      kind: ['sign','signer','signature'].includes(s.kind ?? s.role ?? s.type) ? 'signer' : 'reviewer',
      decision: s.decision ?? ({approved:'approve',rejected:'reject',signed:'approve'} as Record<string,string>)[s.status]}
  })}
}

export async function start(row: DocumentRow, mode: Mode, reviewers: Participant[], signers: Participant[]) {
  if (online) {
    await request(docUrl(row) + '/workflow','POST',{revision:row.revision,mode,reviewers,signers})
    return syncWorkflow(row)
  }
  const make = (kind: Step['kind'], people: Participant[]) => people.map(p => ({...p,kind,id:kind + '-' + p.user_id}))
  row.flow = {mode, steps:[...make('reviewer',reviewers),...make('signer',signers)]}
  row.status = 'На согласовании'
}

export async function decide(row: DocumentRow, step: Step, decision: 'approve'|'reject', comment: string) {
  if (!row.flow || !pending(row.flow).includes(step) || step.user_id !== me.value?.id) throw Error('Этап недоступен')
  if (online) {
    await request(docUrl(row) + '/workflow/' + encodeURIComponent(step.id) + '/decision','POST',
      {revision:row.revision,decision,comment})
    return syncWorkflow(row)
  }
  Object.assign(step,{decision,comment,decided_at:dateAt()})
  const next = pending(row.flow)
  row.status = decision === 'reject' ? 'Отклонён' : !next.length ? 'Завизирован' :
    next[0].kind === 'signer' ? 'На подписании' : 'На согласовании'
  row.unread = false
}
