import { test, expect } from '@playwright/test'

test('вход на компьютере и телефоне, показ пароля, ошибка и помощь', async ({page}) => {
  await page.route('**/api/v1/auth/login', route => route.fulfill({
    status:401, json:{detail:'Неверный логин или пароль'},
  }))
  await page.goto('/')
  const form = page.getByRole('form',{name:'Вход в систему'})
  const brand = page.getByRole('img',{name:'ДелоАОКБ'})
  await expect(form).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  for (const [width,height] of [[1366,768],[768,1024],[390,844],[320,568]]) {
    await page.setViewportSize({width,height})
    expect(await page.evaluate(()=>document.body.scrollWidth)).toBe(width)
    const logo = (await brand.boundingBox())!
    const fields = (await form.boundingBox())!
    if (width>740) expect(logo.x+logo.width).toBeLessThan(fields.x)
    else expect(logo.y+logo.height).toBeLessThan(fields.y)
  }
  const login = page.getByLabel('Логин')
  const password = page.getByLabel('Пароль',{exact:true})
  await login.fill('test')
  await password.fill('example')
  await expect(password).toHaveAttribute('type','password')
  await page.getByRole('button',{name:'Показать пароль'}).click()
  await expect(password).toHaveAttribute('type','text')
  await password.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Неверный логин или пароль')
  await expect(login).toHaveValue('test')
  await expect(password).toHaveValue('')
  await expect(password).toHaveAttribute('type','password')
  await page.getByRole('button',{name:'Не удаётся войти?'}).click()
  await expect(page.getByText(/обратитесь к администратору/)).toBeVisible()
})
