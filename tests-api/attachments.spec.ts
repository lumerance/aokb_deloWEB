import {test, expect} from '@playwright/test'

test('API загружает комплект по ревизиям и повторяет только неудачную загрузку', async ({page}) => {
  const users = [
    {id:'1',role:'clerk',active:true,username:'clerk',full_name:'Тестовый инициатор'},
    {id:'2',role:'viewer',active:true,username:'test',full_name:'Тестовый визирующий'},
  ]
  const calls:string[] = []
  const attachments:{id:string,filename:string}[] = []
  const steps:object[] = []
  let doc:any
  let fail = true
  await page.route('**/api/v1/**',async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.substring(7)
    const method = req.method()
    if (path !== '/auth/login') expect(req.headers().authorization).toBe('Bearer test')
    if (path === '/auth/login') return route.fulfill({json:{access_token:'test'}})
    if (path === '/auth/me') return route.fulfill({json:users[0]})
    if (path === '/catalog') {
      expect(url.searchParams.get('purpose')).toBe('projects')
      return route.fulfill({json:{groups:['Заявки']}})
    }
    if (path === '/users') return route.fulfill({json:users})
    if (path === '/documents') {
      if (method === 'GET') return route.fulfill({json:doc && !url.searchParams.has('section') ? [doc] : []})
      const data = req.postDataJSON()
      expect(data.subject).toBe('Заявка на ремонт')
      expect(data.assignee_id).toBe('1')
      calls.push('create')
      doc = {...data,id:'d',number:'П-99',revision:1,attachments,status:'Черновик'}
      return route.fulfill({json:doc})
    }
    if (path === '/documents/d') return route.fulfill({json:{document:doc}})
    if (path === '/documents/d/workflow') {
      if (method === 'POST') {
        const data = req.postDataJSON()
        expect(data.revision).toBe(doc.revision)
        expect(data.reviewers.map((s:any)=>s.user_id)).toEqual(['2'])
        steps.push({...data.reviewers[0],id:'s'})
        calls.push('start '+doc.revision++)
        doc.status = 'На согласовании'
      }
      return route.fulfill({json:steps.length ? {steps} : {workflow:null}})
    }
    if (path.startsWith('/documents/d/attachments')) {
      if (method === 'GET') return route.fulfill({body:'Загружено с сервера',contentType:'text/plain'})
      expect(Number(url.searchParams.get('revision'))).toBe(doc.revision)
      if (method === 'DELETE') {
        expect(path).toBe('/documents/d/attachments/1')
        calls.push('delete '+doc.revision++)
        attachments.shift()
        return route.fulfill({json:{revision:doc.revision}})
      }
      expect(req.headers()['content-type']).toContain('multipart/form-data')
      const filename = req.postDataBuffer()!.toString().match(/name="file"; filename="([^"]+)"/)![1]
      calls.push(filename+' '+doc.revision)
      if (filename==='b.txt' && fail) {
        fail = false
        return route.abort('failed')
      }
      const attachment = {id:String(doc.revision++),filename}
      attachments.push(attachment)
      return route.fulfill({json:{attachment,revision:doc.revision}})
    }
    return route.fulfill({status:404})
  })
  async function login() {
    await page.goto('/')
    await page.getByLabel('Логин').fill('clerk')
    await page.getByLabel('Пароль',{exact:true}).fill('test')
    await page.getByText('Войти',{exact:true}).click()
  }
  await login()
  await page.getByText('Регистрация',{exact:true}).click()
  await page.getByText('Регистрация проекта',{exact:true}).click()
  await page.getByLabel('Название проекта').fill('Заявка на ремонт')
  await page.getByLabel('Найти визирующего').fill('тестовый визирующий')
  await page.getByRole('option',{name:/Тестовый визирующий/}).click()
  const file = (name:string) => ({name,mimeType:'text/plain',buffer:Buffer.from(name)})
  await page.getByLabel('Загрузить файлы').setInputFiles([file('a.txt'),file('b.txt')])
  await page.getByText('Сохранить черновик').click()
  await expect(page.getByRole('alert')).toContainText('b.txt')
  expect(calls).toEqual(['create','a.txt 1','b.txt 2'])
  await page.getByText('Повторить',{exact:true}).click()
  await page.getByText('Изменить черновик').click()
  await page.getByLabel('Выбрать замену').setInputFiles(file('c.txt'))
  await page.getByText('На согласование',{exact:true}).click()
  await page.getByText('Отправить на согласование',{exact:true}).click()
  await expect(page.locator('.status')).toHaveText('На согласовании')
  expect(calls).toEqual(['create','a.txt 1','b.txt 2','b.txt 2','c.txt 3','delete 4','start 5'])
  await page.reload()
  await page.locator('a[href="#/list/projects/0"]').click()
  await page.getByText('П-99',{exact:true}).click()
  await expect(page.locator('.viewer')).toHaveText('Загружено с сервера')
  await expect(page.getByTitle('Заменить файл')).toHaveCount(0)
})
