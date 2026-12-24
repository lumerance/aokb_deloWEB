import {ref} from 'vue'
import {admin, asList, me, online, request, accounts, persist, type Account} from './users'

export const categories = ['Входящие','Исходящие','Внутренние','Письма граждан']
export interface Group {
  name:string
  kind:string
  prefix:string
  number_format:string
  active:boolean
  requires_signature:boolean
  register_allowed?:boolean
}
export function emptyGroup():Group {
  return {name:'',kind:'Внутренние',prefix:'',number_format:'{prefix}-{counter}/{year}',active:true,requires_signature:false}
}
const key='delo-aokb.demo.groups.v1'
function initial() {
  try {
    const saved=JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(saved)) return saved as Group[]
  } catch { /* Optional demo storage. */ }
  return [{...emptyGroup(),name:'Заявки',prefix:'П',number_format:'{prefix}-{counter}'}]
}
const local = ref<Group[]>(online ? [] : initial())
export const catalogWarning = ref('')
function checkAdmin() {
  if (!admin.value) throw Error('Недостаточно прав')
}
export async function listGroups(manage=false):Promise<Group[]> {
  if (manage) checkAdmin()
  const actor = me.value
  let groups = local.value
  if (online) {
    const data=await request(manage ? '/admin/groups' : '/catalog?purpose=projects')
    if (me.value !== actor) return []
    groups=asList(data,'groups').map(g=>{
      if (typeof g==='string' && !manage) return {...emptyGroup(),name:g}
      if (!g?.name || (manage && (!g.prefix || !g.kind || typeof g.active!=='boolean')))
        throw Error('Сервер вернул неполные данные типа документа')
      return {...emptyGroup(),...g}
    })
  }
  return manage ? groups : groups.filter(g=>g.active && g.register_allowed!==false &&
    (online || !actor?.allowedGroups || actor.allowedGroups.includes(g.name)))
}
export async function saveGroup(input:Group,original:string) {
  checkAdmin()
  const {name,kind,prefix,number_format,active,requires_signature}=input
  if (!name || !categories.includes(kind) || !/^[\p{L}\p{N}_-]{1,10}$/u.test(prefix) || !number_format.includes('{counter}'))
    throw Error('Проверьте название, префикс и формат номера. В формате нужен {counter}.')
  const body={name,kind,prefix,number_format,active,requires_signature}
  if (online) {
    await request('/admin/groups'+(original ? '/'+encodeURIComponent(original) : ''),original?'PATCH':'POST',body)
    return
  }
  if (original) {
    const index=local.value.findIndex(g=>g.name===original)
    if (index<0) throw Error('Обновите справочник')
    local.value.splice(index,1,body)
    if (name!==original) {
      for (const user of accounts.value) {
        if (user.allowedGroups) user.allowedGroups=user.allowedGroups.map(n=>n===original ? name : n)
      }
      persist()
    }
  } else local.value.push(body)
  try { localStorage.setItem(key,JSON.stringify(local.value)) }
  catch { catalogWarning.value='Справочник сохранён только до перезагрузки.' }
}
function permissionsPath(user:Account) {
  return '/admin/users/'+encodeURIComponent(user.id)+'/registration-permissions'
}
export async function permissions(user:Account,groups:Group[]):Promise<string[]> {
  checkAdmin()
  if (!online) return [...(user.allowedGroups ?? groups.map(g=>g.name))]
  const names=asList(await request(permissionsPath(user)),'groups')
  if (names.some(name=>typeof name!=='string')) throw Error('Не удалось получить права регистрации')
  return names
}
export async function savePermissions(user:Account,groups:string[]) {
  checkAdmin()
  if (user.id===me.value?.id) throw Error('Нельзя изменить свои права')
  if (online) await request(permissionsPath(user),'PATCH',{groups})
  else { user.allowedGroups=[...groups]; persist() }
}
