import {test, expect, type Page} from '@playwright/test'
import {execFileSync,spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'

test('Два сеанса, решение, новая версия, рассылка и перезапуск реального сервера',async({browser},info)=>{
  const compose = process.env.DELO_TEST_COMPOSE==='1'
  if (compose && !/^delo-ci-\d+-\d+$/.test(process.env.COMPOSE_PROJECT_NAME ?? '')) {
    throw Error('Для теста требуется отдельный проект Docker Compose')
  }
  const password=compose
    ? process.env.DELO_TEST_PASSWORD!
    : randomUUID()
  const run=()=>spawn('python3',['backend/server.py','--port',url ? new URL(url).port : '0','--data-dir',info.outputPath('db')],{
    env:{...process.env,DELO_DB:process.env.DELO_TEST_POSTGRES==='1'?'postgres':'sqlite',DELO_ADMIN_PASSWORD:password},stdio:['ignore','pipe','inherit'],
  })
  let url=compose ? 'https://localhost:8443/' : ''
  let server=compose ? undefined : run()
  async function ready(){
    if (!server) return
    const [line]=await once(server.stdout,'data')
    url=line.toString().match(/http:\/\/[^ ]+/)[0]
  }
  async function stop(){
    if (server?.exitCode===null) {
      const stopped=once(server,'exit')
      server.kill()
      await stopped
    }
  }
  const adminContext=await browser.newContext({ignoreHTTPSErrors:compose})
  const admin=await adminContext.newPage()
  const user=await browser.newPage({ignoreHTTPSErrors:compose})
  const signals:string[]=[]
  user.on('websocket',ws=>{
    if (ws.url().endsWith('/api/v1/events')) ws.on('framereceived',frame=>signals.push(String(frame.payload)))
  })
  for (const p of [admin,user]) {
    p.on('pageerror',e=>console.error(e.message))
    p.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())})
  }
  async function login(p:Page,name:string) {
    await p.goto(url)
    if (!await p.getByLabel('Логин').count()) await p.reload()
    await p.getByLabel('Логин').fill(name)
    await p.getByLabel('Пароль',{exact:true}).fill(password)
    await p.getByText('Войти',{exact:true}).click()
    await expect(p.getByLabel('Напоминания')).toBeVisible()
  }
  async function open(p:Page,section:string,number:RegExp){
    await p.goto(url+'#/list/'+section+'/0')
    await Promise.all([p.waitForResponse(r=>r.url().includes('documents?limit=')),p.getByText('Обновить',{exact:true}).click()])
    await p.getByRole('button',{name:number}).click()
    await expect(p.locator('.document-window')).toBeVisible()
  }
  const click=(p:Page,name:string)=>p.getByText(name,{exact:true}).click()
  const send=async()=>{
    await admin.getByText(/^На (повторное )?согласование$/).click()
    await click(admin,'Отправить на согласование')
    await expect(admin.locator('dialog .status')).toHaveText(/согласовании/)
    await admin.keyboard.press('Escape')
  }
  const number=/^П-1\//
  try {
    await ready()
    await login(admin,'admin')
    await admin.goto(url+'#/users')
    await click(admin,'Добавить пользователя')
    const form=admin.locator('dialog')
    await form.getByLabel('ФИО').fill('Тестовый визирующий')
    await form.getByLabel('Логин').fill('reviewer')
    await form.getByLabel('Должность').fill('Заместитель')
    await form.getByLabel('Пароль').fill(password)
    await click(admin,'Создать')
    await expect(admin.locator('tbody')).toContainText('Заместитель')
    await login(user,'reviewer')
    await expect.poll(()=>signals).toContain('ready')
    await click(admin,'Регистрация')
    await click(admin,'Регистрация проекта')
    await admin.getByLabel('Название проекта').fill('Заявка на ремонт')
    await admin.getByLabel('Содержание').fill('Испытание прототипа')
    await admin.getByLabel('Найти визирующего').fill('тестовый')
    await admin.getByRole('option',{name:/Тестовый визирующий/}).click()
    await admin.getByLabel('Загрузить файлы').setInputFiles({name:'Смета.txt',mimeType:'text/plain',buffer:Buffer.from('Сумма 10')})
    await send()
    await expect(user.locator('a[href="#/list/review/0"] span')).toHaveText('1')
    await open(user,'review',number)
    await expect(user.locator('dialog')).toContainText('Испытание прототипа')
    await expect(user.locator('dialog')).toContainText('Смета.txt')
    await expect(user.locator('.viewer')).toContainText('Сумма 10')
    await click(user,'Визировать')
    await user.getByLabel('Примечание').fill('Уточнить сумму')
    await click(user,'Не согласен')
    await expect(user.getByText('Изменить решение')).toBeVisible()
    await user.keyboard.press('Escape')
    await open(admin,'projects',number)
    await click(admin,'Новая версия')
    await click(admin,'Создать версию')
    await click(admin,'Изменить черновик')
    await admin.getByLabel('Название проекта').fill('Исправленная заявка')
    await admin.getByLabel('Выбрать замену').setInputFiles({name:'Итог.txt',mimeType:'text/plain',buffer:Buffer.from('Сумма 15')})
    await send()
    await open(user,'review',number)
    await expect(user.locator('.viewer')).toContainText('Сумма 15')
    await click(user,'Визировать')
    await user.getByLabel('Примечание').fill('Исправить дату')
    await click(user,'Согласен с замечанием')
    await expect(user.getByText('Изменить решение')).toBeVisible()
    await user.keyboard.press('Escape')
    await admin.goto(url+'#/reports')
    await admin.reload()
    await expect(admin.getByRole('heading',{name:'Отчёты',exact:true})).toBeVisible()
    const reportLinks=admin.getByRole('navigation',{name:'Виды отчётов'}).getByRole('link')
    await expect(reportLinks).toHaveCount(3)
    await expect(admin.locator('main section')).toHaveCount(0)
    expect((await reportLinks.first().boundingBox())!.height).toBeLessThan(140)
    await admin.getByText('Сведения о документообороте').click()
    await expect(admin.locator('tbody tr').last()).toContainText('Всего')
    await admin.goto(url+'#/')
    await click(admin,'Регистрация')
    await click(admin,'Регистрация документа')
    await click(admin,'Входящие документы')
    const first='В-1/'+(await form.getByLabel('Дата регистрации').inputValue()).slice(0,4)
    const second=first.replace('В-1/','В-2/')
    await expect(form.getByLabel('Рег. №')).toHaveValue(first)
    const parallel=await admin.context().newPage()
    await login(parallel,'admin')
    await click(parallel,'Регистрация')
    await click(parallel,'Регистрация документа')
    await click(parallel,'Входящие документы')
    await expect(parallel.getByLabel('Рег. №')).toHaveValue(second)
    await Promise.all([parallel.waitForResponse(r=>r.request().method()==='DELETE' && r.url().includes('/incoming/number/')),parallel.keyboard.press('Escape')])
    await parallel.close()
    await user.goto(url+'#/list/incoming/1')
    await expect(user.getByRole('button',{name:first})).toHaveCount(0)
    signals.length=0
    await form.getByLabel('Содержание').fill('Инструкция по учёту')
    await form.getByLabel('Загрузить файлы').setInputFiles(['src/protocol.docx','src/agenda.pdf'])
    await form.getByLabel('Найти получателя').fill('тестовый')
    await form.getByRole('option',{name:/Тестовый визирующий/}).click()
    await click(admin,'Отправить на ознакомление')
    await click(admin,'Отправить')
    await expect(form.getByText('Журнал передачи',{exact:false})).toBeVisible()
    await expect.poll(()=>signals.some(signal=>/^doc:[0-9a-f]{32}$/.test(signal))).toBe(true)
    await expect(user.locator('.reminders b')).toHaveText('1')
    await user.getByRole('button',{name:first}).click()
    await expect(user.locator('dialog')).toContainText('1/2')
    if (compose || process.env.DELO_PREVIEW_SOCKET) {
      await expect(user.locator('canvas')).toHaveAttribute('width','1400',{timeout:35000})
    }
    await user.getByTitle('Управление файлами').click()
    await user.getByText('agenda.pdf', {exact:true}).click()
    await expect(user.locator('canvas')).toHaveAttribute('width','1400')
    await user.locator('dialog').getByText('Ознакомился').click()
    await expect(user.locator('dialog').getByText('Ознакомлен',{exact:true})).toBeVisible()
    await expect(form).toContainText('Ознакомились 1 из 1')
    await user.keyboard.press('Escape')
    await user.goto(url+'#/')
    await expect(user.locator('a[href="#/list/incoming/1"] span')).toHaveCount(0)
    await expect(user.locator('a[href="#/list/incoming/2"] span')).toHaveText('1')
    await expect(user.locator('.reminders b')).toHaveCount(0)
    await admin.keyboard.press('Escape')
    await click(admin,'Регистрация')
    await click(admin,'Регистрация документа')
    await click(admin,'Входящие документы')
    await expect(form.getByLabel('Рег. №')).toHaveValue(second)
    await form.getByLabel('Название',{exact:true}).fill('Отмена инструкции')
    await form.getByLabel('Вид документа').fill('Приказ')
    await form.getByLabel('Исполнитель документа').fill('Тестовый исполнитель')
    await form.getByLabel('Связки').fill(first)
    await form.getByRole('button',{name:'№ '+first+' от'}).click()
    await form.getByLabel('Найти получателя').fill('тестовый')
    await form.getByRole('option',{name:/Тестовый визирующий/}).click()
    await click(admin,'Отправить на ознакомление')
    await click(admin,'Отправить')
    await expect(form.getByText('Журнал передачи',{exact:false})).toBeVisible()
    await expect(user.locator('a[href="#/list/incoming/1"] span')).toHaveText('1')
    await user.getByLabel('Напоминания').click()
    await user.getByRole('button',{name:/Отмена инструкции/}).click()
    await expect(user.locator('.reminders b')).toHaveText('1')
    await user.getByRole('button',{name:'№ '+first+' от'}).click()
    const prior=user.getByRole('dialog',{name:'Входящий документ № '+first})
    await expect(prior).toContainText(second)
    await expect(prior).toContainText('1/2')
    await expect(prior.locator('.incoming')).not.toHaveAttribute('inert','')
    await prior.getByRole('button',{name:'Закрыть',exact:true}).first().click()
    await expect(prior).toHaveCount(0)
    await expect(user.locator('.reminders b')).toHaveText('1')
    await user.locator('dialog').getByText('Ознакомился').click()
    await expect(user.locator('.reminders b')).toHaveCount(0)
    await user.keyboard.press('Escape')
    await click(user,'Выход')
    await click(user,'Да')
    await expect(user.getByLabel('Логин')).toBeVisible()
    await user.reload()
    await expect(user.getByLabel('Логин')).toBeVisible()
    let resumed=false
    admin.on('websocket', ws=>ws.on('framereceived',frame=>{
      if (frame.payload==='ready') resumed=true
    }))
    if (compose) {
      execFileSync('docker',['compose','restart','websocket'],{timeout:30000})
    } else {
      await stop()
      server=run()
      await ready()
    }
    await expect.poll(()=>resumed,{timeout:30000}).toBe(true)
    await admin.keyboard.press('Escape')
    await open(admin,'incoming',new RegExp(first))
    await expect(form).toContainText('Ознакомились 1 из 1')
    await expect(form).toContainText('1/2')
    await admin.keyboard.press('Escape')
    await open(admin,'projects',number)
    await expect(form.locator('.status')).toHaveText('Согласован')
    await expect(form.locator('.viewer')).toContainText('Сумма 15')
    await click(admin,'История проекта')
    await click(admin,'Открыть версию 1')
    await expect(form.locator('.viewer')).toContainText('Сумма 10')
    await admin.goto(url+'#/users')
    signals.length=0
    await login(user,'reviewer')
    await expect.poll(()=>signals).toContain('ready')
    await click(admin,'Сбросить пароль')
    const replacement=randomUUID()
    await form.getByLabel('Новый пароль').fill(replacement)
    await form.getByLabel('Подтверждение').fill(replacement)
    await form.getByRole('button',{name:'Сбросить пароль'}).click()
    await expect(user.getByLabel('Логин')).toBeVisible({timeout:5000})
    await user.reload()
    await expect(user.getByLabel('Логин')).toBeVisible()
  } finally {
    await stop()
    await adminContext.close()
    await user.close()
  }
})
