import { demoWorkflow, myStep, type Workflow } from './workflow'
import { me, online } from './users'
import { receipt, unread, type Incoming } from './incoming'
import { demoFiles } from './files'
import { computed, ref } from 'vue'

export const sections = {
  incoming: 'Входящие',
  inbox: 'Мои поручения',
  review: 'На визирование',
  projects: 'Мои проекты',
}
export type Section = keyof typeof sections
export const statuses: Record<Section, string[]> = {
  incoming: ['Все', 'На ознакомление', 'Ознакомлен', 'Отправленные', 'Без отправки', 'Отозванные'],
  inbox: ['Все', 'Новые', 'Срок истекает', 'Просрочено'],
  review: ['Все', 'Новые', 'Просрочено', 'Мои решения'],
  projects: ['Все', 'Новые', 'Черновик', 'Требует доработки', 'Согласован'],
}
export const groups = [
  'Входящие из вышестоящих организаций', 'Входящие из разных организаций и предприятий',
  'Входящие из подведомственных организаций и филиалов', 'Исходящие документы',
  'Договоры', 'Ответы на обращения граждан', 'Приказы', 'Распоряжения', 'Протоколы совещаний',
  'Служебные записки', 'Докладные записки', 'Письма граждан', 'Повестка дня',
  'Программа мероприятия', 'Дополнительное соглашение к договору', 'Пресс-релиз',
  'Информационное письмо', 'Заявки',
]
export const kinds = ['Входящие', 'Исходящие', 'Внутренние', 'Письма граждан', 'Проекты']
export function kindOf(group: string) {
  if (group.startsWith('Входящие')) return kinds[0]
  if (group === 'Письма граждан') return kinds[3]
  if (['Исходящие документы', 'Ответы на обращения граждан', 'Информационное письмо'].includes(group)) return kinds[1]
  return kinds[2]
}

export const now = ref(Date.now())
export function dateAt(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}
export const formatDate = (date: string) => date.split('-').reverse().join('.')

export interface DocumentRow {
  incoming?: Incoming
  readBy?: string[]
  restricted?: boolean
  author?: string
  warning?: string
  remoteId?: string
  revision?: number
  versionNumber?: number
  assignee_id: string
  flow?: Workflow
  id: string
  kind: string
  group: string
  subject: string
  sender: string
  date: string
  due: string
  reviewDays?: number
  deadline?: string
  section: Section
  unread: boolean
  status: string
  files: File[]
  previous?: Pick<DocumentRow,'files'|'flow'|'status'|'due'|'deadline'|'subject'|'details'|'date'|'versionNumber'>[]
  draftReviewers?: string[]
  details?: {description:string; note:string}
  original?: boolean
  resolution: string
}

function record(id: string, subject: string, sender: string, section: Section, age: number,
                days: number, group = 1, status = ''): DocumentRow {
  return {
    assignee_id: '1', author: 'Захаров П.Ф.', flow: demoWorkflow(id,dateAt(days)),
    files: demoFiles(id, subject, sender),
    id, subject, sender, section, date: dateAt(-age), due: dateAt(days),
    group: groups[group], kind: section === 'projects' ? 'Проекты' : kindOf(groups[group]),
    status:section !== 'inbox' && status !== 'Согласован' ? 'На согласовании' : status, unread: status === 'Новые',
    resolution: 'Прошу рассмотреть и подготовить предложения.',
  }
}

export const allDocuments = ref<DocumentRow[]>(online ? [] : [
  record('В-58', 'О проведении рабочего совещания', 'Управление делами', 'inbox', 0, 7, 0, 'Новые'),
  record('В-49', 'Об утверждении плана работы на следующий квартал', 'Департамент развития', 'inbox', 0, 12, 1, 'Новые'),
  record('В-46', 'Запрос информации по договору № 56', 'ООО «Меридиан»', 'inbox', 1, 8, 1, 'Новые'),
  record('В-44', 'О сроках поставки оборудования', 'АО «Вектор»', 'inbox', 2, 9, 1, 'Новые'),
  record('Г-15', 'Обращение о порядке подачи заявления', 'Сидоров В.И.', 'inbox', 3, 10, 11),
  record('И-18', 'О направлении отчета по итогам месяца', 'Плановый отдел', 'inbox', 5, 6, 3),
  record('Пр-9', 'Приказ о назначении ответственных лиц', 'Отдел кадров', 'review', 1, 3, 6, 'Новые'),
  record('Пр-8', 'Распоряжение о проведении инвентаризации', 'Бухгалтерия', 'review', 4, 2, 7),
  record('П-12', 'Проект протокола совещания', 'Захаров П.Ф.', 'projects', 0, 5, 8, 'Новые'),
  record('П-11', 'Проект программы мероприятия', 'Захаров П.Ф.', 'projects', 2, 7, 13, 'Согласован'),
])

export function canView(row: DocumentRow) {
  const id = me.value?.id
  if (!id) return false
  if (row.incoming) return row.assignee_id===id || !!receipt(row)
  if (row.section === 'inbox' && !row.restricted && row.kind !== 'Проекты' && !row.flow && !row.previous) return true
  return row.assignee_id === id || !!row.flow?.steps.some(step => step.user_id === id)
}

// During revision reviewers can still open the last submitted file set.
export function visibleDocument(row:DocumentRow) {
  if (!canView(row)) return
  if ((!row.flow?.draft && row.status !== 'Черновик') || row.assignee_id === me.value?.id) return row
  const last = row.previous?.at(-1)
  if (last) return {...row,...last,previous:row.previous!.slice(0,-1),versionNumber:last.versionNumber ?? row.previous!.length}
}
export const documents = computed(() => allDocuments.value.map(visibleDocument).filter((r):r is DocumentRow => !!r))

export function matches(row: DocumentRow, status: string, section?: string) {
  const review = section === 'review' && myStep(row)
  if (review && status === 'Новые') return !review.viewed
  if (review && status === 'Просрочено') return Date.parse(review.due_at) <= now.value
  switch (status) {
    case 'Все': return true
    case 'Новые': return unread(row)
    case 'Просрочено': return !!row.due && row.due < dateAt() && !row.status.startsWith('Выполнено')
    case 'Срок истекает': return row.due >= dateAt() && row.due <= dateAt(5)
    default: return row.status === status
  }
}
export function inSection(row: DocumentRow, section: string) {
  if (section === 'incoming') return row.section==='inbox' && (!!row.incoming || row.kind==='Входящие')
  if (section === 'inbox' && row.incoming?.recall) return false
  if (section === 'inbox' && row.incoming)
    return row.incoming.instructions.some(task=>task.executors.includes(me.value?.id ?? ''))
  if (section === 'review' && row.flow) return Boolean(myStep(row))
  if (section === 'projects') return row.section === section && row.assignee_id === me.value?.id
  return row.section === section
}

export function inFilter(row:DocumentRow, section:string, label:string) {
  if (section === 'incoming') {
    if (!inSection(row,section)) return false
    const mine=row.assignee_id===me.value?.id
    switch (label) {
      case 'На ознакомление': return unread(row)
      case 'Ознакомлен': return row.incoming ? !!receipt(row)?.readAt : !unread(row)
      case 'Отозванные': return mine && !!row.incoming?.recall
      case 'Отправленные': return mine && !row.incoming?.recall && !!row.incoming?.deliveries.length
      case 'Без отправки': return mine && !!row.incoming && !row.incoming.deliveries.length
      default: return true
    }
  }
  if (section === 'review' && label === 'Мои решения')
    return row.flow?.steps.some(s => s.user_id === me.value?.id && s.decision)
  return inSection(row,section) && matches(row,label,section)
}

export const counts = computed(() => {
  const totals: Record<string, number[]> = {}
  for (const [section, labels] of Object.entries(statuses)) {
    totals[section] = labels.map(label => documents.value.filter(row => inFilter(row,section,label)).length)
  }
  return totals
})

export const includesText = (value: string, term: string) =>
  value.toLowerCase().includes(term.trim().toLowerCase())

export const visibleSections = ref(Object.keys(sections))
