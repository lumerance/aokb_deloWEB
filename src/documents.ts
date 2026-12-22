import { computed, ref } from 'vue'

export const sections = {
  draft: 'Документы с проектами поручений',
  inbox: 'Документы на исполнении',
  review: 'На визирование',
  control: 'Контролируемые мною поручения',
  projects: 'Мои проекты документов',
}
export type Section = keyof typeof sections
export const statuses: Record<Section, string[]> = {
  draft: ['Все', 'Принято', 'На утверждении'],
  inbox: ['Все', 'Новые', 'Срок истекает', 'Просрочено'],
  review: ['Все', 'Новые', 'Просрочено'],
  control: ['Все', 'Новые', 'Срок истекает через 5 дней', 'Просрочено', 'Выполнено в срок',
    'До срока осталось 5 дней и более', 'До срока осталось 10 дней и более'],
  projects: ['Все', 'Новые'],
}
export const queries = [
  'Зарегистрированные сегодня', 'РК входящих документов', 'РК за последнюю неделю',
  'РК исходящих документов', 'РК писем граждан', 'Поиск проектов документов',
]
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

export function dateAt(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}
export const formatDate = (date: string) => date.split('-').reverse().join('.')

export interface DocumentRow {
  id: string
  kind: string
  group: string
  subject: string
  sender: string
  date: string
  due: string
  section: Section
  unread: boolean
  status: string
  personal: boolean
  resolution: string
}

function record(id: string, subject: string, sender: string, section: Section, age: number,
                days: number, group = 1, status = ''): DocumentRow {
  return {
    id, subject, sender, section, date: dateAt(-age), due: dateAt(days),
    group: groups[group], kind: section === 'projects' ? 'Проекты' : kindOf(groups[group]),
    status, unread: status === 'Новые', personal: section === 'control',
    resolution: 'Прошу рассмотреть и подготовить предложения.',
  }
}

export const documents = ref<DocumentRow[]>([
  record('В-58', 'О проведении рабочего совещания', 'Управление делами', 'inbox', 0, 7, 0, 'Новые'),
  record('В-49', 'Об утверждении плана работы на следующий квартал', 'Департамент развития', 'inbox', 0, 12, 1, 'Новые'),
  record('В-46', 'Запрос информации по договору № 56', 'ООО «Меридиан»', 'inbox', 1, 8, 1, 'Новые'),
  record('В-44', 'О сроках поставки оборудования', 'АО «Вектор»', 'inbox', 2, 9, 1, 'Новые'),
  record('Г-15', 'Обращение о порядке подачи заявления', 'Сидоров В.И.', 'inbox', 3, 10, 11),
  record('И-18', 'О направлении отчета по итогам месяца', 'Плановый отдел', 'inbox', 5, 6, 3),
  record('В-56', 'Об организации обучения сотрудников', 'Отдел кадров', 'control', 0, 4, 1, 'Новые'),
  record('В-39', 'Об обновлении регламента', 'Канцелярия', 'control', 8, -1, 2, 'Новые'),
  record('В-38', 'О согласовании графика отпусков', 'Отдел кадров', 'control', 9, -3, 1, 'Новые'),
  record('Дог.-22', 'Согласование условий договора', 'ООО «Меридиан»', 'control', 12, -5, 4, 'Новые'),
  record('В-53', 'О подготовке проекта приказа', 'Администрация', 'draft', 1, 6, 0, 'На утверждении'),
  record('В-50', 'О передаче документов в архив', 'Архив', 'draft', 2, 10),
  record('И-16', 'Оформление заявок на закупку', 'Отдел снабжения', 'draft', 4, 9, 17),
  record('В-37', 'Об итогах проверки', 'Контрольный отдел', 'draft', 8, 12),
  record('Пр-9', 'Приказ о назначении ответственных лиц', 'Отдел кадров', 'review', 1, 3, 6, 'Новые'),
  record('Пр-8', 'Распоряжение о проведении инвентаризации', 'Бухгалтерия', 'review', 4, 2, 7),
  record('П-12', 'Проект протокола совещания', 'Захаров П.Ф.', 'projects', 0, 5, 8, 'Новые'),
  record('П-11', 'Проект программы мероприятия', 'Захаров П.Ф.', 'projects', 2, 7, 13),
])

export function matches(row: DocumentRow, status: string) {
  switch (status) {
    case 'Все': return true
    case 'Новые': return row.unread
    case 'Просрочено': return row.due < dateAt() && !row.status.startsWith('Выполнено')
    case 'Срок истекает': return row.due >= dateAt() && row.due <= dateAt(5)
    case 'Срок истекает через 5 дней': return row.due === dateAt(5)
    case 'До срока осталось 5 дней и более': return row.due >= dateAt(5)
    case 'До срока осталось 10 дней и более': return row.due >= dateAt(10)
    default: return row.status === status
  }
}
export const counts = computed(() => {
  const totals: Record<string, number[]> = {}
  for (const [section, labels] of Object.entries(statuses)) {
    const rows = documents.value.filter(row => row.section === section)
    totals[section] = labels.map(label => rows.filter(row => matches(row, label)).length)
  }
  return totals
})

export function queryFilter(row: DocumentRow, index: number) {
  switch (index) {
    case 0: return row.date === dateAt()
    case 1: return row.kind === 'Входящие'
    case 2: return row.date >= dateAt(-6) && row.date <= dateAt()
    case 3: return row.kind === 'Исходящие'
    case 4: return row.kind === 'Письма граждан'
    case 5: return row.kind === 'Проекты'
    default: return true
  }
}
export const includesText = (value: string, term: string) =>
  value.toLowerCase().includes(term.trim().toLowerCase())

export const recent = ref([1, 0])
export function remember(index: number) {
  recent.value = [index, ...recent.value.filter(i => i !== index)].slice(0, 2)
}
export const visibleSections = ref(Object.keys(sections))
