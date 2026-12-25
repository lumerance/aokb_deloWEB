import {test, expect, type Page} from '@playwright/test'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'

test('Два сеанса, решение, новая версия, рассылка и перезапуск реального сервера',async({browser},info)=>{
  const password=randomUUID()
  const run=()=>spawn('python3',['backend/server.py','--port','0','--data-dir',info.outputPath('db')],{
    env:{...process.env,DELO_ADMIN_PASSWORD:password},stdio:['ignore','pipe','inherit'],
  })
  let server=run()
  let url=''
  async function ready(){
    const [line]=await once(server.stdout,'data')
    url=line.toString().match(/http:\/\/[^ ]+/)[0]
  }
  async function stop(){
    if (server.exitCode===null) {
      const stopped=once(server,'exit')
      server.kill()
      await stopped
    }
  }
  const admin=await browser.newPage()
  const user=await browser.newPage()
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
    await click(admin,'Регистрация')
    await click(admin,'Проект документа')
    await admin.getByLabel('Название проекта').fill('Заявка на ремонт')
    await admin.getByLabel('Содержание').fill('Испытание прототипа')
    await admin.getByLabel('Найти визирующего').fill('тестовый')
    await admin.getByRole('option',{name:/Тестовый визирующий/}).click()
    await admin.getByLabel('Загрузить файлы').setInputFiles({name:'Смета.txt',mimeType:'text/plain',buffer:Buffer.from('Сумма 10')})
    await send()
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
    await login(admin,'admin')
    await click(admin,'Входящий документ')
    await form.getByLabel('Рег. №').fill('К-739')
    await form.getByLabel('Содержание').fill('Инструкция по учёту')
    await form.getByLabel('Загрузить файлы').setInputFiles(['src/protocol.docx','src/agenda.pdf'])
    await form.getByLabel('Найти получателя').fill('тестовый')
    await form.getByRole('option',{name:/Тестовый визирующий/}).click()
    await click(admin,'Отправить на ознакомление')
    await click(admin,'Отправить')
    await expect(form.getByText('Журнал передачи',{exact:false})).toBeVisible()
    await open(user,'incoming',/^К-739$/)
    await expect(user.locator('dialog')).toContainText('1/2')
    await user.locator('dialog').getByText('Отметить ознакомление').click()
    await expect(user.locator('dialog').getByText('Ознакомлен',{exact:true})).toBeVisible()
    await stop()
    server=run()
    await ready()
    await login(admin,'admin')
    await open(admin,'incoming',/^К-739$/)
    await expect(form).toContainText('Ознакомились 1 из 1')
    await expect(form).toContainText('1/2')
    await admin.keyboard.press('Escape')
    await open(admin,'projects',number)
    await expect(form.locator('.status')).toHaveText('Согласован')
    await expect(form.locator('.viewer')).toContainText('Сумма 15')
    await click(admin,'История проекта')
    await click(admin,'Открыть версию 1')
    await expect(form.locator('.viewer')).toContainText('Сумма 10')
  } finally {
    await stop()
    await admin.close()
    await user.close()
  }
})
