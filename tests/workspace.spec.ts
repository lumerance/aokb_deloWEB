import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('section')).toHaveCount(8)
})

test('рабочее место сохраняет геометрию трех колонок', async ({ page }) => {
  await expect(page).toHaveTitle('ДелоАОКБ')
  const logo = page.getByRole('img', { name: 'ДелоАОКБ' })
  await expect.poll(() => logo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  for (const [width, height] of [[900, 436], [1280, 720], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    const positions = await page.locator('section').evaluateAll(elements =>
      elements.map(element => element.getBoundingClientRect()))
    const columns = [positions[0], positions[3], positions[5]]
    expect(new Set(columns.map(col => col.y)).size).toBe(1)
    for (let i = 0; i < columns.length; i++) {
      expect(Math.abs(columns[i].x - width * [6, 304, 603][i] / 900)).toBeLessThan(3)
    }
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width)
    expect(await page.evaluate(() => document.body.scrollHeight)).toBe(height)
    if (width === 900) {
      expect(Math.abs(columns[0].y - 78)).toBeLessThan(1)
      expect(Math.abs(positions[2].bottom - 403)).toBeLessThan(2)
      expect(Math.abs(positions[7].bottom - 381)).toBeLessThan(2)
    }
  }
})

test('счетчики соответствуют спискам и меняются при ознакомлении', async ({ page }) => {
  const links = await page.locator('section a[href*="/list/"]').evaluateAll(anchors =>
    anchors.map(a => ({ href: a.getAttribute('href')!, count: Number(a.querySelector('span')?.textContent || 0) })))
  for (const { href, count } of links) {
    await page.locator('section a[href="' + href + '"]').click()
    await expect(page.locator('table')).toBeVisible()
    await expect(page.locator('tbody tr')).toHaveCount(count)
    await page.getByLabel('ДелоАОКБ — главная страница').click()
  }
  await page.locator('a[href="#/list/inbox/1"]').click()
  await page.getByLabel('Отметить В-58').check()
  await page.getByText('Отметить ознакомление').click()
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await page.getByLabel('ДелоАОКБ — главная страница').click()
  await expect(page.locator('a[href="#/list/inbox/1"] span')).toHaveText('3')
})

test('регистрация, резолюция и быстрый поиск', async ({ page }) => {
  await page.getByText('Регистрация', { exact: true }).click()
  await page.getByLabel('Поиск по перечню').fill('недоступная категория')
  await expect(page.getByText('Группы не найдены')).toBeVisible()
  await page.getByLabel('Поиск по перечню').fill('разных')
  await page.getByText('Входящие из разных организаций', { exact: false }).click()
  await page.getByLabel('Корреспондент').fill('Отдел снабжения')
  await page.getByLabel('Содержание').fill('Расчет стоимости / закупки')
  await page.getByText('Зарегистрировать').click()
  await page.getByRole('button', { name: 'Ввести резолюцию' }).click()
  await page.getByLabel('Текст поручения').fill('Проверить расчеты')
  await page.getByText('Записать').click()
  await expect(page.getByText('Проверить расчеты')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Быстрый поиск').fill('стоимости / закупки')
  await page.getByLabel('Быстрый поиск').press('Enter')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('tbody')).toContainText('Проверить расчеты')
})

test('расширенный поиск, личная папка и настройка главной страницы', async ({ page }) => {
  await page.getByRole('navigation').getByText('Поиск').click()
  await page.getByLabel('Рег. №').fill('В-58')
  await page.locator('main').getByText('Найти').click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Отметить все').check()
  await page.getByText('Добавить в личную папку').click()
  await page.getByText('Личные папки').click()
  await expect(page.locator('tbody')).toContainText('В-58')
  await page.getByLabel('ДелоАОКБ — главная страница').click()
  await page.getByLabel('Настройки').click()
  await page.getByLabel('На визирование').uncheck()
  await page.getByText('Сохранить').click()
  await expect(page.locator('section')).toHaveCount(7)
})
