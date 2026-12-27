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

export function fileSize(bytes:number) {
  return bytes < 1024 ? bytes+' Б' : bytes < 1048576 ? Math.ceil(bytes/1024)+' КБ' : (bytes/1048576).toFixed(2)+' МБ'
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

type Block = { text: string; center: boolean; bold: boolean } | { rows: string[][] } | { picture: string }

function xmlDoc(bytes: Uint8Array) {
  const text = strFromU8(bytes)
  if (/<!DOCTYPE/i.test(text)) throw Error('Недопустимый формат XML')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error()
  return doc
}
function elements(node: Element | Document, name: string) {
  return Array.from(node.getElementsByTagNameNS('*', name))
}
function attr(node: Element, name: string) {
  return Array.from(node.attributes).find(a => a.localName === name)?.value
}

// Only parse local OOXML parts. Never render document-provided HTML or load external links.
export function readWord(bytes: Uint8Array, urls: string[]): Block[][] {
  let remaining = 48_000_000
  const files = unzipSync(bytes, {filter: f => {
    if (!/^word\/(?:(_rels\/)?(document|header\d*|footer\d*)\.xml(\.rels)?|media\/[^/]+\.(png|jpe?g|gif|webp|bmp))$/i.test(f.name)) return false
    remaining -= f.originalSize
    if (remaining < 0) throw Error()
    return true
  }})
  if (!files['word/document.xml']) throw Error()
  const pages: Block[][] = [[]]
  const pictures = new Map<string,string>()
  function renderPart(path: string) {
    const doc = xmlDoc(files[path])
    const links = files[path.replace('word/','word/_rels/')+'.rels']
    const media = new Map<string,string>()
    if (links) {
      for (const rel of elements(xmlDoc(links),'Relationship')) {
        const target = rel.getAttribute('Target') ?? ''
        if (rel.getAttribute('TargetMode') === 'External') continue
        if (/^(?:\/word\/|\.\/)?media\/[^/]+$/.test(target))
          media.set(rel.getAttribute('Id') ?? '', 'word/'+target.replace(/^(\/word\/|\.\/)/,''))
      }
    }
    function addPicture(node: Element) {
      const file = media.get(attr(node,'embed') ?? attr(node,'id') ?? '')
      if (!file || !files[file]) return
      let picture = pictures.get(file)
      if (!picture) {
        const type = file.split('.').pop()!.toLowerCase().replace(/^jpg$/,'jpeg')
        picture = URL.createObjectURL(new Blob([new Uint8Array(files[file])], {type:'image/'+type}))
        urls.push(picture)
        pictures.set(file,picture)
      }
      pages[pages.length-1].push({picture})
    }
    function visit(node: Element) {
      if (['del','Fallback','moveFrom'].includes(node.localName)) return
      if (node.localName === 'tbl') {
        const rows = elements(node,'tr').map(tr => elements(tr,'tc').map(tc =>
          elements(tc,'t').map(t => t.textContent).join('')))
        if (rows.some(row => row.some(cell => cell.trim()))) pages[pages.length-1].push({rows})
        elements(node,'blip').forEach(addPicture)
        elements(node,'imagedata').forEach(addPicture)
      } else if (node.localName === 'p') {
        const center = elements(node,'jc').some(el => attr(el,'val') === 'center')
        const bold = elements(node,'b').length > 0
        let text = ''
        function flush() {
          if (text.trim()) pages[pages.length-1].push({text,center,bold})
          text = ''
        }
        for (const el of elements(node,'*')) {
          if (el.localName === 't') text += el.textContent
          if (el.localName === 'tab') text += '\t'
          if (el.localName === 'br' && attr(el,'type') === 'page') {
            flush()
            if (pages[pages.length-1].length) pages.push([])
          } else if (el.localName === 'br') text += '\n'
          if (['blip','imagedata'].includes(el.localName)) { flush(); addPicture(el) }
        }
        flush()
      } else Array.from(node.children).forEach(visit)
    }
    visit(doc.documentElement)
  }
  const parts = Object.keys(files)
  parts.filter(p => /^word\/header\d*\.xml$/.test(p)).forEach(renderPart)
  renderPart('word/document.xml')
  parts.filter(p => /^word\/footer\d*\.xml$/.test(p)).forEach(renderPart)
  if (!pages[0].length) throw Error()
  return pages.filter(page => page.length)
}

// A read-only structural preview. Only local XML is parsed. Formulas use the
// last saved value, without executing workbook code or following references.
export const officeFormats = ['xlsx','pptx','odt','ods','odp']
export function readOffice(bytes:Uint8Array, ext:string):Block[][] {
  let remaining=32_000_000
  const files=unzipSync(bytes,{filter:f=>{
    if (!/^(content|xl\/(sharedStrings|workbook|worksheets\/sheet\d+)|ppt\/slides\/slide\d+)\.xml$/.test(f.name)) return false
    remaining-=f.originalSize
    if (remaining<0) throw Error()
    return true
  }})
  const parts=(prefix:string)=>Object.keys(files).filter(p=>p.startsWith(prefix)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
  const line=(text:string,bold=false)=>({text,bold,center:false})
  const strings=(el:Element)=>elements(el,'t').map(t=>t.textContent).join('')
  let cells=0
  const pages:Block[][]=[]
  if (ext==='xlsx') {
    const shared=files['xl/sharedStrings.xml'] ? elements(xmlDoc(files['xl/sharedStrings.xml']),'si').map(strings) : []
    const names=files['xl/workbook.xml'] ? elements(xmlDoc(files['xl/workbook.xml']),'sheet').map(s=>attr(s,'name')) : []
    for (const [i,path] of parts('xl/worksheets/').entries()) {
      const rows=elements(xmlDoc(files[path]),'row').map(row=>{
        const values:string[]=[]
        for (const c of elements(row,'c')) {
          const ref=attr(c,'r')?.match(/^[A-Z]+/)?.[0]
          const col=ref ? [...ref].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1 : values.length
          if (col>=512) throw Error()
          while (values.length<col) values.push('')
          const value=elements(c,'v')[0]?.textContent ?? ''
          const type=attr(c,'t')
          values[col]=type==='s' ? shared[Number(value)] ?? '' : type==='inlineStr' ? strings(c) :
            type==='b' ? (value==='1'?'Да':'Нет') : value || (elements(c,'f').length?'Нет рассчитанного значения':'')
        }
        cells+=values.length
        if (cells>50000) throw Error()
        return values
      }).filter(r=>r.length)
      pages.push([line(names[i] ?? 'Лист '+(i+1),true),{rows}])
    }
  } else if (ext==='pptx') {
    for (const [i,path] of parts('ppt/slides/').entries()) {
      const lines=elements(xmlDoc(files[path]),'p').map(strings).filter(Boolean)
      if (!lines.length) throw Error()
      pages.push([line('Слайд '+(i+1),true),...lines.map(t=>line(t))])
    }
  } else if (files['content.xml']) {
    const doc=xmlDoc(files['content.xml'])
    const sections=elements(doc,ext==='ods'?'table':ext==='odp'?'page':'text')
    for (const section of sections) {
      if (ext==='ods') {
        const rows=elements(section,'table-row').map(r=>{
          const values=elements(r,'table-cell').map(c=>c.textContent ?? '')
          cells+=values.length
          if (cells>50000) throw Error()
          return values
        })
        pages.push([line(attr(section,'name')||'Лист',true),{rows}])
      } else {
        const lines=elements(section,'*').filter(el=>['h','p'].includes(el.localName))
          .map(el=>line(el.textContent??'',el.localName==='h'))
        if (lines.length) pages.push(lines)
      }
    }
  }
  if (!pages.length) throw Error()
  return pages
}
