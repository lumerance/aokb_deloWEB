import { readFileSync, writeFileSync } from 'node:fs'

const html = readFileSync('dist/index.html', 'utf8')
  .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_, path) => {
    const source = readFileSync('dist' + path, 'utf8').replace(/<\/script/gi, '<\\/script')
    return '<script type="module">' + source + '</script>'
  })
  .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/, (_, path) =>
    '<style>' + readFileSync('dist' + path, 'utf8') + '</style>')
  .replace(/\/delo(?:-aokb)?\.svg/g, path =>
    'data:image/svg+xml;base64,' + readFileSync('dist' + path).toString('base64'))

if (html.includes('/assets/')) throw new Error('В сборке остались внешние зависимости')
writeFileSync('dist/DeloAOKB.html', html)
