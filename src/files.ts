import { unzipSync, strFromU8 } from 'fflate'
import agenda from './agenda.pdf?inline'
import protocol from './protocol.docx?inline'

function sample(data: string, name: string) {
  const bytes = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0))
  return new File([bytes], name, { type: data.slice(5, data.indexOf(';')) })
}

export function demoFiles(id: string, subject: string, sender: string) {
  const note = new File([sender + '\n\n№ ' + id + '\n\n' + subject], subject + '.txt', { type: 'text/plain' })
  if (id === 'П-12' || id === 'В-58') {
    const files = [sample(protocol, 'Протокол рабочего совещания.docx'), sample(agenda, 'Материалы совещания.pdf')]
    if (id === 'В-58') files.reverse()
    return [...files, note]
  }
  return [note]
}

export function extension(file: File) {
  return file.name.split('.').pop()!.toLowerCase()
}

export function download(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

type Block = { text: string; center: boolean; bold: boolean } | { rows: string[][] }

// Extract document text and tables only. No embedded HTML or external resources.
export function readWord(bytes: Uint8Array): Block[][] {
  const path = 'word/document.xml'
  const xml = unzipSync(bytes, { filter: f => f.name === path && f.originalSize <= 16_000_000 })[path]
  if (!xml) throw Error()
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml')
  const elements = (node: Element | Document, name: string) => Array.from(node.getElementsByTagNameNS('*', name))
  const value = (node: Element, name: string) => node.getAttributeNS(node.namespaceURI, name)
  const text = (node: Element) => elements(node, 't').map(t => t.textContent).join('')
  const pages: Block[][] = [[]]
  for (const child of elements(doc, 'body')[0].children) {
    const page = pages[pages.length - 1]
    if (child.localName === 'tbl') {
      page.push({ rows: elements(child, 'tr').map(tr => elements(tr, 'tc').map(text)) })
    } else if (child.localName === 'p') {
      const content = elements(child, '*').map(el => el.localName === 't' ? el.textContent :
        el.localName === 'br' ? '\n' : el.localName === 'tab' ? '\t' : '').join('')
      page.push({ text: content, center: elements(child, 'jc').some(el => value(el, 'val') === 'center'),
        bold: elements(child, 'b').length > 0 })
      if (elements(child, 'br').some(el => value(el, 'type') === 'page')) pages.push([])
    }
  }
  if (!pages[0].length) throw Error()
  return pages
}
