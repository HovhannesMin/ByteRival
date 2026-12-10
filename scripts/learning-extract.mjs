import { parentPort, workerData } from 'node:worker_threads'
import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'

const maxCharacters = 12_000
const bytes = new Uint8Array(workerData.buffer)
async function read() {
  if (workerData.kind === 'pdf') {
    if (new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-') throw Error('Invalid PDF')
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false,
      disableFontFace: true, useWorkerFetch: false, stopAtErrors: true, verbosity: 0 })
    try {
      const document = await task.promise
      if (document.numPages > 20) throw Error('Too many pages')
      const content = []
      for (let page = 1, size = 0; page <= document.numPages && size < maxCharacters; page++) {
        const result = await (await document.getPage(page)).getTextContent()
        const paragraph = result.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ')
        content.push(paragraph)
        size += paragraph.length
      }
      return content.join('\n')
    } finally { await task.destroy() }
  }
  let documents = 0
  const entries = unzipSync(bytes, { filter: entry => {
    if (entry.name !== 'word/document.xml') return false
    if (++documents !== 1 || entry.originalSize > 2_000_000) throw Error('Invalid document structure')
    return true
  } })
  if (documents !== 1 || !entries['word/document.xml']) throw Error('No Word text')
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(entries['word/document.xml'])
  const parser = new SaxesParser({ xmlns: true })
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  let inside = false
  let output = ''
  parser.on('doctype', () => { throw Error('Document definitions are unsupported') })
  parser.on('opentag', tag => { inside = tag.uri === word && tag.local === 't' })
  parser.on('text', text => { if (inside && output.length < maxCharacters) output += text })
  parser.on('closetag', tag => { inside = false; if (tag.uri === word && tag.local === 'p' && output.length < maxCharacters) output += '\n' })
  parser.write(xml).close()
  return output
}
try { parentPort.postMessage({ text: (await read()).slice(0,maxCharacters) }) }
catch { parentPort.postMessage({ error: true }) }
