import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('section')).toHaveCount(3)
})

test('рабочее место показывает три блока по центру и компактную шапку', async ({ page }) => {
  await expect(page).toHaveTitle('ДелоАОКБ')
  const logo = page.getByRole('img', { name: 'ДелоАОКБ' })
  await expect.poll(() => logo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  for (const [width, height] of [[900, 436], [1280, 720], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    const positions = await page.locator('section').evaluateAll(elements =>
      elements.map(element => element.getBoundingClientRect()))
    expect(new Set(positions.map(col => col.y)).size).toBe(1)
    expect(Math.abs(positions[0].left - (width - positions[2].right))).toBeLessThan(1)
    expect(positions[0].left).toBeGreaterThan(width * .05)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width)
    const header = await page.locator('header').boundingBox()
    expect(header!.height).toBeLessThan(width * .05)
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
  await page.getByText('Регистрировать документ', { exact: true }).click()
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

test('настройка главной страницы', async ({ page }) => {
  await page.getByLabel('Настройки').click()
  await page.getByLabel('На визирование').uncheck()
  await page.getByText('Сохранить').click()
  await expect(page.locator('section')).toHaveCount(2)
})

test('кабинет, переключение DOCX и PDF, загрузка и удаление файлов', async ({page}) => {
  await page.getByRole('button', {name:'Кабинет'}).click()
  await page.getByRole('navigation').getByText('Мои проекты документов').click()
  await page.getByText('П-12',{exact:true}).click()
  await expect(page.locator('.viewer')).toContainText('ПОВЕСТКА ДНЯ')
  await page.getByLabel('Список файлов').click()
  await page.getByText('Материалы совещания.pdf').click()
  await expect(page.locator('canvas')).toHaveAttribute('width','1400')
  await page.getByTitle('Следующая страница').click()
  await expect(page.getByLabel('Страница',{exact:true})).toHaveValue('2')
  await page.getByLabel('Загрузить файлы').setInputFiles(['Первый','Второй'].map(text =>
    ({name:text+'.txt', mimeType:'text/plain', buffer:Buffer.from(text)})))
  await expect(page.locator('.viewer')).toHaveText('Первый')
  await page.getByLabel('Список файлов').click()
  await page.getByText('Второй.txt').click()
  await expect(page.locator('.viewer')).toHaveText('Второй')
  await page.keyboard.press('Escape')
  await page.getByText('П-12',{exact:true}).click()
  await page.getByLabel('Список файлов').click()
  await page.getByText('Второй.txt').click()
  await page.getByTitle('Удалить файл').click()
  await page.getByRole('button',{name:'Удалить',exact:true}).click()
  await expect(page.locator('.viewer')).toHaveText('Первый')
})

test('регистрация из файла, управление версиями и просмотр вложений', async ({page}) => {
  await page.getByText('Регистрация', { exact: true }).hover()
  await page.getByText('Из электронных источников').click()
  await page.getByText('Протоколы совещаний').click()
  await page.locator('dialog input[type=file]').setInputFiles(['src/agenda.pdf','src/protocol.docx'])
  await page.getByLabel('Корреспондент').fill('Канцелярия')
  await page.getByText('Зарегистрировать').click()
  await expect(page.locator('canvas')).toHaveAttribute('width','1400')
  await page.getByTitle('Управление файлами').click()
  await page.getByText('protocol.docx').click()
  await expect(page.locator('.viewer')).toContainText('ПОВЕСТКА ДНЯ')
  await page.keyboard.press('Escape')
  await page.getByText('Кабинет').hover()
  await page.getByRole('navigation').getByText('Мои проекты документов').click()
  await page.getByText('П-12',{exact:true}).click()
  await page.getByText('Новая версия').click()
  await page.getByLabel('Версия:', {exact:false}).selectOption('0')
  await expect(page.getByTitle('Добавить файлы')).toHaveCount(0)
})
