import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'

export function openPdf(data:ArrayBuffer) {
  if (!GlobalWorkerOptions.workerSrc.startsWith('blob:')) {
    GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([worker], {type:'text/javascript'}))
  }
  return getDocument({data,isEvalSupported:false})
}
