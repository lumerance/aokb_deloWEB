import {ref} from 'vue'
import {accounts,admin,asList,me,online,request} from './users'

export const actions = {
  recall:'Отзыв документа', incoming:'Регистрация входящего', distribute:'Отправка на ознакомление', acknowledge:'Подтверждение ознакомления',
  visit:'Открытие рабочего места', login:'Вход', logout:'Выход', view:'Просмотр карточки',
  create:'Создание проекта', upload:'Добавление файла', submit:'Отправка на согласование',
  decision:'Решение визирующего', version:'Новая версия', type:'Изменение типа',
  user:'Изменение пользователя', permissions:'Изменение прав', password:'Смена пароля', other:'Другое действие'
}
type Action = keyof typeof actions
export interface Entry { time:number; id:string; actor:string; action:Action; bytes?:number }
export const localEvents = ref<Entry[]>([])
export function recordEvent(action:Action,bytes?:number) {
  if (online || !me.value) return
  const {id,full_name:actor}=me.value
  localEvents.value.unshift({time:Date.now(),id,actor,action,bytes})
}

// Allow only known action labels. Never render payloads, paths, filenames or document identifiers.
const aliases:Record<string,Action>={
  'auth.login':'login', 'auth.logout':'logout','document.create':'create','document.view':'view',
  'attachment.upload':'upload','document.upload':'upload','file_upload':'upload','upload_attachment':'upload',
  'document.new_version':'version','workflow.decision':'decision','workflow.start':'submit',
  'user.create':'user','user.update':'user','group.create':'type','group.update':'type',
}
function parse(raw:any):Entry {
  const time=Date.parse(raw.created_at ?? raw.timestamp ?? raw.at)
  const id=String(raw.actor_id ?? raw.user_id ?? raw.actor?.id ?? '')
  const actor=accounts.value.find(u=>u.id===id)?.full_name ?? raw.actor?.full_name ?? raw.actor_name ?? raw.username
  const key=String(raw.action ?? raw.event_type ?? '').toLowerCase()
  const action=Object.hasOwn(actions,key) ? key as Action : Object.hasOwn(aliases,key) ? aliases[key] : 'other'
  const bytes=raw.size_bytes ?? raw.file_size ?? raw.details?.size_bytes
  if (!Number.isFinite(time)) throw Error('В журнале отсутствует корректная дата события.')
  return {time,id,actor:typeof actor==='string'?actor:'Не указан',action,
    bytes: Number.isSafeInteger(bytes) && bytes>=0 ? bytes : undefined}
}
export async function auditPage(offset:number,limit:number) {
  if (!online || !admin.value) throw Error('Недостаточно прав')
  const data=await request('/admin/audit?'+new URLSearchParams({offset:String(offset),limit:String(limit)}))
  const rows=asList(data,'audit').map(parse)
  return {rows,more:rows.length>0 && (Number.isInteger(data.total) ? offset+rows.length<data.total : rows.length===limit)}
}
