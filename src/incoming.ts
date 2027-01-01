import type { DocumentRow } from './documents'
import { me, online, activeUsers, canCreateProject } from './users'
import { recordEvent } from './audit'

export function correspondent() {
  return { name:'', outgoingNumber:'', date:'', signedBy:'', note:'' }
}
export function instruction() {
  return { author:'', date:'', plan:'', fact:'', text:'', executors:[] as string[] }
}
export interface Delivery {
  userId:string
  sentAt:string
  readAt?:string
}
export type DocumentLink = {id?:string}
export const linkKey = (row:DocumentRow) => row.remoteId ?? row.id
export interface Incoming {
  documentType?:string
  executor?:string
  references?:DocumentLink[]
  copy:string
  access:string
  electronicOriginal?:boolean
  urgent?:boolean
  personalAccess?:boolean
  fact:string
  composition:string
  delivery:string
  postalNumber:string
  correspondents:ReturnType<typeof correspondent>[]
  content:string
  rubrics:string
  links:string
  note:string
  covering:string
  addressees:string
  instructions:ReturnType<typeof instruction>[]
  recipients:string[]
  deliveries:Delivery[]
  recall?:{at:string;actor:string;reason:string}
}

export function receipt(row:DocumentRow) {
  if (row.incoming?.recall) return
  return row.incoming?.deliveries.find(d=>d.userId===me.value?.id)
}
export function unread(row:DocumentRow) {
  if (!row.incoming) return row.unread && !row.readBy?.includes(me.value?.id ?? '')
  const delivery=receipt(row)
  return !!delivery && !delivery.readAt
}
export function incomingStatus(row:DocumentRow) {
  if (row.incoming?.recall) return 'Отозван'
  const deliveries=row.incoming?.deliveries
  if (!deliveries?.length) return 'Зарегистрирован'
  if (row.assignee_id!==me.value?.id) return receipt(row)?.readAt ? 'Ознакомлен' : 'На ознакомлении'
  return 'Ознакомились '+deliveries.filter(d=>d.readAt).length+' из '+deliveries.length
}
export function acknowledge(row:DocumentRow) {
  if (online || !unread(row)) return
  const delivery=receipt(row)
  if (delivery) {
    delivery.readAt=new Date().toISOString()
    if (row.incoming!.deliveries.every(d=>d.readAt)) row.status='Ознакомление завершено'
  } else if (row.section==='inbox' && me.value) {
    row.readBy=[...row.readBy ?? [],me.value.id]
  } else row.unread=false
  recordEvent('acknowledge')
}

// A new mailing may extend the recipient list but never change an acknowledged copy.
export function distribute(row:DocumentRow, ids:string[]) {
  const data=row.incoming
  if (online || !data || data.recall || !canCreateProject.value || row.assignee_id!==me.value?.id)
    throw Error('Нет прав на отправку')
  const added=[...new Set(ids)].filter(id=>!data.deliveries.some(d=>d.userId===id))
  if (!added.length) throw Error('Выберите сотрудников для ознакомления')
  if (added.some(id=>!activeUsers.value.some(user=>user.id===id)))
    throw Error('В списке есть недоступный сотрудник. Проверьте получателей.')
  const sentAt=new Date().toISOString()
  data.deliveries.push(...added.map(userId=>({userId,sentAt})))
  data.recipients=data.deliveries.map(d=>d.userId)
  row.status='На ознакомлении'
  recordEvent('distribute')
}
