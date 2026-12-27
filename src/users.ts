import { computed, ref } from 'vue'

export const roles = { admin: 'Администратор', clerk: 'Делопроизводитель', user: 'Пользователь', viewer: 'Наблюдатель' }
export type Role = keyof typeof roles
export interface UserOption { id: string; username: string; full_name: string; position?: string; department?: string; active?:boolean }
export interface Account extends UserOption { delo_backend?:boolean; office_preview?:boolean; role: Role; active: boolean; allowedGroups?:string[] }
export type NewUser = Omit<Account, 'id' | 'active'> & { password: string }

const base = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '')
export const online = Boolean(base)
const demoKey = 'delo-aokb.demo.users.v1'
const initial: Account[] = [
  { id: '1', username: 'zakharov', full_name: 'Захаров П.Ф.', active: true, role: 'admin' },
  { id: '2', username: 'krylova', position:'Делопроизводитель', department:'Канцелярия', full_name: 'Крылова Ирина Александровна', active: true, role: 'clerk' },
  { id: '3', username: 'petrova', position:'Начальник отдела', department:'Отдел кадров', full_name: 'Петрова Анна Сергеевна', active: true, role: 'user' },
  { id: '4', username: 'volkov', position:'Заместитель главного врача', department:'Администрация', full_name: 'Волков Андрей Петрович', active: true, role: 'user' },
]
function demoAccounts(): Account[] {
  try {
    const saved = JSON.parse(localStorage.getItem(demoKey) || 'null')
    if (Array.isArray(saved) && saved.some(a => a.id === '1' && a.active)) {
      return saved.map(account => ({...initial.find(user => user.id === account.id),...account}))
    }
  } catch { /* Local files may lack browser storage. */ }
  return initial
}
export const accounts = ref<Account[]>(online ? [] : demoAccounts())
const directory = ref<UserOption[]>([])
export const activeUsers = computed(() => online ? directory.value.filter(u => u.active !== false) : accounts.value.filter(a => a.active))
export const me = ref<Account | undefined>(online ? undefined : accounts.value[0])
export const connected = computed(() => !!me.value?.delo_backend)
export const admin = computed(() => me.value?.role === 'admin')
export const canCreateProject = computed(() => me.value?.active !== false && (admin.value || me.value?.role === 'clerk'))
export const writable = computed(() => !!me.value && me.value.role !== 'viewer')
export const userName = (id: string) => activeUsers.value.find(u => u.id === id)?.full_name
  ?? accounts.value.find(u => u.id === id)?.full_name ?? 'Недоступный пользователь'
export const errorText = (e: unknown) => e instanceof Error ? e.message : 'Не удалось сохранить данные'
const sessionKey = 'delo-aokb.session:' + base
const tab = 'v2-' + Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
let token = ''
let session = 0

export class ApiError extends Error {
  constructor(public status:number, message:string) { super(message) }
}
export function accessLost(error:unknown) {
  return error instanceof ApiError && (error.status === 403 || error.status === 404)
}

export async function request(path: string, method = 'GET', body?: unknown) {
  if (!base) throw Error('Адрес API не задан')
  const started = session
  const headers = new Headers()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (method !== 'GET' && me.value?.delo_backend) headers.set('X-Delo-Tab',tab)
  const res = await fetch(base + path, { method, headers, body: body instanceof FormData ? body : JSON.stringify(body), cache: 'no-store' })
  const data = await res.json().catch(() => null)
  if (started !== session) throw Error('Сеанс завершён')
  if (!res.ok) {
    if (res.status === 401) clearSession()
    const detail = typeof data?.detail === 'string' ? data.detail : null
    throw new ApiError(res.status,detail || ({401:'Войдите в систему заново',403:'Недостаточно прав',404:'Запись недоступна',409:'Данные изменились. Обновите список.',413:'Файл слишком большой',422:'Проверьте заполненные поля'} as Record<number,string>)[res.status] || 'Ошибка API ' + res.status)
  }
  return data
}

export function asList(data: any, key: string): any[] {
  const values = Array.isArray(data) ? data : data?.items ?? data?.[key]
  if (!Array.isArray(values)) throw Error('Неизвестный формат списка ' + key)
  return values
}

export async function pages(path: string, key: string, params: Record<string,string> = {}) {
  const result = []
  const seen = new Set<string>()
  while (true) {
    const query = new URLSearchParams({...params,limit:'200',offset:String(result.length)})
    const data = await request(path + '?' + query)
    const batch = asList(data, key)
    for (const item of batch) {
      if (!item.id || seen.has(item.id)) throw Error('Некорректный идентификатор в списке ' + key)
      seen.add(item.id)
      result.push(item)
    }
    if (!batch.length || (Number.isInteger(data.total) ? result.length >= data.total : batch.length < 200)) return result
  }
}

export function clearSession() {
  session++
  token = ''
  try { sessionStorage.removeItem(sessionKey) } catch { /* Storage may be disabled. */ }
  me.value = undefined
  accounts.value = []
  directory.value = []
}
export async function login(username: string, password: string) {
  const data = await request('/auth/login', 'POST', {username,password})
  token = data?.access_token ?? data?.token
  if (!token) throw Error('Сервер не вернул токен доступа')
  const user = await fetchAccount()
  try { sessionStorage.setItem(sessionKey, token) } catch { /* Keep this session in memory. */ }
  return user
}

export async function restoreAccount() {
  try { token = sessionStorage.getItem(sessionKey) || '' } catch { return }
  if (token) return fetchAccount()
}

async function fetchAccount() {
  const result = await request('/auth/me')
  const user = result?.user ?? result
  if (!user?.id || !Object.hasOwn(roles,user.role)) throw Error('Не удалось определить пользователя и роль')
  directory.value = await pages('/users','users')
  return user as Account
}
export async function logout() {
  const headers = {Authorization:'Bearer '+token}
  clearSession()
  await fetch(base+'/auth/logout', {method:'POST', headers, keepalive:true, cache:'no-store'})
}
export async function refreshUsers() {
  if (!online) return
  const list = await pages('/users','users')
  const all = admin.value ? asList(await request('/admin/users'),'users') : []
  directory.value = list
  accounts.value = all
}

export const storageWarning = ref('')
export function persist() {
  try { localStorage.setItem(demoKey, JSON.stringify(accounts.value)) }
  catch { storageWarning.value = 'Справочник доступен только до закрытия страницы.' }
}
export async function createUser(input: NewUser) {
  if (!admin.value) throw Error('Недостаточно прав')
  const {username, full_name, role} = input
  if (accounts.value.some(u => u.username.toLowerCase() === username.toLowerCase())) throw Error('Этот логин уже занят')
  if (online) {
    await request('/admin/users','POST',{username,full_name,role,password:input.password,...(connected.value ? {position:input.position,department:input.department} : {})})
  } else {
    const id = 'demo-' + Date.now()
    accounts.value.push({id, username, full_name, role, active:true,position:input.position,department:input.department})
    persist()
  }
}
export async function updateUser(user: Account, changes: Partial<Pick<Account,'active'|'role'>>) {
  if (!admin.value || me.value?.id === user.id) throw Error('Нельзя изменить эту учетную запись')
  if (online) await request('/admin/users/' + encodeURIComponent(user.id),'PATCH',changes)
  else {
    Object.assign(user,changes)
    persist()
  }
}

export async function fetchAttachment(path:string) {
  const started = session
  const response = await fetch(base + path,{headers:{Authorization:'Bearer '+token},cache:'no-store'})
  if (started !== session) throw Error('Сеанс завершён')
  if (response.status === 401) clearSession()
  if (!response.ok) throw Error('Ошибка скачивания файла ('+response.status+')')
  const file = await response.blob()
  if (started !== session) throw Error('Сеанс завершён')
  return file
}

export function uploadAttachment(path:string,file:File,progress:(percent:number)=>void):Promise<any> {
  const body = new FormData()
  body.append('file',file)
  return new Promise((resolve,reject) => {
    const started = session
    const xhr = new XMLHttpRequest()
    xhr.open('POST',base + path)
    xhr.setRequestHeader('Authorization','Bearer '+token)
    if (me.value?.delo_backend) xhr.setRequestHeader('X-Delo-Tab',tab)
    xhr.responseType = 'json'
    xhr.timeout = 300000
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) progress(Math.floor(100*e.loaded/e.total))
    }
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(Error('Не получен ответ при загрузке «'+file.name+'».'))
    xhr.onload = () => {
      if (started !== session) return reject(Error('Сеанс завершён'))
      if (xhr.status === 401) clearSession()
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response)
      else reject(Error(xhr.status === 409 ? 'Проект изменился. Откройте его заново.' :
        'Не удалось загрузить «'+file.name+'» ('+xhr.status+').'))
    }
    xhr.send(body)
  })
}

// Authenticate in the first frame so bearer tokens never appear in request URLs.
export function subscribeToChanges(refresh: (id?:string) => void) {
  const account = me.value
  const url = new URL(base + '/events', location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  let socket: WebSocket | undefined
  let stopped = false
  let ready = false
  let delay = 500
  let retry: number | undefined
  let timeout: number | undefined

  function reconnect() {
    if (stopped || account !== me.value) return
    ready = false
    retry = window.setTimeout(connect, delay)
    delay = Math.min(delay * 2, 15000)
  }
  function connect() {
    if (stopped || account !== me.value) return
    let ws: WebSocket
    try { ws = new WebSocket(url) }
    catch { reconnect(); return }
    socket = ws
    timeout = window.setTimeout(() => ws.close(), 10000)
    ws.onopen = () => {
      if (!stopped && account === me.value) ws.send(tab+' '+token)
    }
    ws.onmessage = event => {
      if (stopped || account !== me.value) return
      if (event.data === 'ready') {
        clearTimeout(timeout)
        delay = 500
        ready = true
      }
      if (typeof event.data === 'string' && /^doc:[0-9a-f]{32}$/.test(event.data)) refresh(event.data.slice(4))
      // Also reconcile changes made before the handshake or during a disconnect.
      if (event.data === 'changed' || event.data === 'ready') refresh()
    }
    ws.onclose = event => {
      clearTimeout(timeout)
      if (stopped || account !== me.value) return
      if (event.code === 4401) clearSession()
      else reconnect()
    }
  }
  connect()
  const fallback = window.setInterval(() => { if (!ready) refresh() }, 15000)
  return () => {
    stopped = true
    clearTimeout(retry)
    clearTimeout(timeout)
    clearInterval(fallback)
    socket?.close()
  }
}
