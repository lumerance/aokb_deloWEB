import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'

test('серверный архив, закрытая версия, PDF-копия и административные запросы',async({page})=>{
  test.setTimeout(120000)
  const users=[
    {id:'1',username:'alice',full_name:'Алексеева А.А.',active:true,role:'admin'},
    {id:'2',username:'bob',full_name:'Борисов Б.Б.',active:true,role:'clerk'}
  ]
  const base={id:'d',number:'Д-12',kind:'Проекты',section:'projects',date:'2026-01-03',due:'2026-01-04',
    subject:'Текущий проект',group:'Заявки',initiator_id:'1',revision:4,current_version_number:2,status:'На согласовании'}
  const hidden={...base,id:'private',number:'З-31',subject:'Чужой проект',initiator_id:'2'}
  const group={name:'Заявки',kind:'Внутренние',prefix:'З',number_format:'{prefix}-{counter}',active:true,requires_signature:false}
  const groups=[group]
  let query:URLSearchParams | undefined
  let refused=true
  let allowed=['Заявки']
  const changes:string[]=[]
  await page.route('**/api/v1/**',async route=>{
    const req=route.request()
    const method=req.method()
    const url=new URL(req.url())
    const path=url.pathname.slice(7)
    if (path==='/auth/login') return route.fulfill({json:{access_token:'token'}})
    expect(req.headers().authorization).toBe('Bearer token')
    if (path==='/auth/me') return route.fulfill({json:users[0]})
    if (['/users','/admin/users'].includes(path)) return route.fulfill({json:users})
    if (path==='/documents') {
      if (url.searchParams.get('section')) return route.fulfill({json:[]})
      if (url.searchParams.get('limit')==='10') query=url.searchParams
      return route.fulfill({json:{items:[base,hidden],total:2}})
    }
    if (path==='/documents/private/workflow') return route.fulfill({status:403})
    if (path==='/documents/d/actions') {
      expect(req.postDataJSON()).toEqual({revision:4,action:'new_version'})
      refused=false
      base.revision++
      return route.fulfill({status:409})
    }
    if (path==='/documents/d/workflow') return route.fulfill({json:{steps:[{id:'step',user_id:'2',decision:refused?'reject':'approve',due_at:'2026-01-04T15:00:00Z'}]}})
    if (path==='/documents/d') return route.fulfill({json:{...base,attachments:[{id:'a',filename:'Скан.tiff',preview_attachment_id:'pdf'}]}})
    if (path==='/documents/d/versions') return route.fulfill({json:{versions:[{...base,number:1,subject:'Первая редакция',
      status:'Требует доработки',attachments:[{id:'old',filename:'old.txt'}],reviewers:[{step_id:'s1',user_id:'2',decision:'reject',comment:'Дополнить'}]}]}})
    if (path==='/documents/d/history') return route.fulfill({json:{history:[{created_at:'2026-01-01',actor_id:'1',action:'new_version'}]}})
    if (path.endsWith('/attachments/a')) return route.fulfill({body:'test',contentType:'image/tiff'})
    if (path.endsWith('/attachments/pdf')) return route.fulfill({body:readFileSync('src/agenda.pdf'),contentType:'application/pdf'})
    if (path.endsWith('/attachments/old')) return route.fulfill({body:'Исходный файл',contentType:'text/plain'})
    if (path==='/admin/audit') return route.fulfill({json:{items:[
      {action:'auth.login',actor_id:'2',created_at:'2026-03-01T10:00:00Z'},
      {action:'attachment.upload',actor_id:'2',created_at:'2026-03-01T10:10:00Z',size_bytes:2048,details:{filename:'secret.docx'}},
      {action:'secret.docx',actor_id:'1',created_at:'2026-03-01T11:00:00Z'}
    ]}})
    if (path==='/admin/groups') {
      if (method==='POST') {changes.push(method); groups.push(req.postDataJSON())}
      return route.fulfill({json:groups})
    }
    if (path.startsWith('/admin/groups/')) {
      changes.push(method)
      groups[1]=req.postDataJSON()
      return route.fulfill({json:groups[1]})
    }
    if (path==='/admin/users/2/registration-permissions') {
      if (method==='PATCH') allowed=req.postDataJSON().groups
      return route.fulfill({json:{groups:allowed}})
    }
    return route.fulfill({status:404})
  })
  await page.goto('/')
  await page.getByLabel('Логин').fill('alice')
  await page.getByLabel('Пароль',{exact:true}).fill('test')
  await page.getByText('Войти',{exact:true}).click()
  await page.getByRole('button',{name:'Регистрация'}).click()
  await page.getByRole('button',{name:'Регистрация документа'}).click()
  await page.getByRole('button',{name:'Входящие документы',exact:true}).click()
  await expect(page.getByText('Зарегистрировать',{exact:true})).toBeDisabled()
  await expect(page.getByText('Отправить на ознакомление',{exact:true})).toBeDisabled()
  await expect(page.locator('dialog')).toContainText('требуют расширения API')
  await page.keyboard.press('Escape')
  await page.getByText('Архив',{exact:true}).click()
  const main=page.locator('main')
  await expect(main.locator('tbody tr')).toHaveCount(1)
  await expect(main).not.toContainText('Чужой проект')
  await main.getByRole('searchbox').fill('№ Д-12')
  await main.getByLabel('Дата с').fill('2026-01-01')
  await main.getByText('Найти документы').click()
  await main.getByText('Д-12',{exact:true}).click()
  expect(query?.get('date_from')).toBe('2026-01-01')
  expect(query?.get('q')).toBe('Д-12')
  await expect(page.locator('canvas')).toHaveAttribute('width','1400',{timeout:30000})
  await page.getByText('История проекта').click()
  await page.getByText('Открыть версию 1').click()
  await expect(page.locator('.viewer')).toContainText('Исходный файл')
  await expect(page.locator('dialog')).toContainText('Первая редакция')
  await expect(page.locator('dialog')).toContainText('Дополнить')
  await expect(page.getByText('Визировать',{exact:true})).toBeDisabled()
  await page.getByText('К текущей версии').click()
  await expect(page.locator('canvas')).toHaveAttribute('width','1400',{timeout:30000})
  await page.getByText('Новая версия',{exact:true}).click()
  await page.getByText('Создать версию',{exact:true}).click()
  await expect(page.locator('dialog.document-window')).toContainText('Новая версия не создана',{timeout:15000})
  await expect(page.getByText('Новая версия',{exact:true})).toHaveCount(0)
  await page.keyboard.press('Escape')
  const go=async(name:string)=>{
    await page.getByLabel('Настройки').click()
    await page.getByRole('link',{name,exact:true}).click()
  }
  await go('Группы документов')
  await page.getByRole('button',{name:'Проекты',exact:true}).click()
  await page.getByText('Добавить группу').click()
  const modal=page.locator('dialog')
  await modal.getByLabel('Название').fill('Приказы')
  await modal.getByLabel('Префикс').fill('ПР')
  await modal.getByText('Сохранить').click()
  await page.locator('tr',{hasText:'Приказы'}).getByText('Изменить').click()
  await modal.getByLabel('Название').fill('Распоряжения')
  await modal.getByText('Сохранить').click()
  await expect(main.locator('tbody')).toContainText('Распоряжения')
  expect(changes).toEqual(['POST','PATCH'])
  expect(groups[1].requires_signature).toBe(false)
  await go('Пользователи')
  await page.getByText('Права регистрации').click()
  await modal.getByLabel('Распоряжения').check()
  await modal.getByText('Сохранить').click()
  await expect(modal).toHaveCount(0)
  expect(allowed).toEqual(['Заявки','Распоряжения'])
  await go('Журнал действий')
  await expect(main.locator('tbody')).toContainText('Добавление файла')
  await expect(main).not.toContainText('secret.docx')
  await go('Посещения и загрузки')
  await expect(main.locator('tbody')).toContainText('2 КБ')
})
