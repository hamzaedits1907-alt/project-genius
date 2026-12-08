// What they hand over: photos, PDFs, notes. Everything is read here, on this computer.
export type Given = { name: string; images: string[]; text: string }

const MOST = 60_000
const PAGES = 120

async function toJpeg(img: ImageBitmap): Promise<string> {
  const k = Math.min(1600 / Math.max(img.width, img.height), 1)
  const c = document.createElement('canvas')
  c.width = img.width * k
  c.height = img.height * k
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

async function readPdf(file: File): Promise<Given> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useWasm: false }).promise
  try {
    let text = ''
    const pages = Math.min(doc.numPages, PAGES)
    for (let n = 1; n <= pages && text.length < MOST; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent()
      const words = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').trim()
      if (words) text += `\n[Sayfa ${n}]\n${words}\n`
    }
    if (text.length > 80 * Math.min(pages, 3)) return { name: file.name, images: [], text: text.slice(0, MOST) }
    // A scan: the first pages as pictures.
    const images: string[] = []
    for (let n = 1; n <= Math.min(doc.numPages, 2); n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: 1.8 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, viewport }).promise
      images.push(await toJpeg(await createImageBitmap(canvas)))
    }
    return { name: file.name, images, text: '' }
  } finally {
    void doc.loadingTask.destroy()
  }
}

export const PICKABLE = 'image/*,.pdf,.txt,.md,.csv,.srt'

/** Throws what to tell them if it cannot be read. */
export async function readGiven(file: File): Promise<Given> {
  if (file.size > 40_000_000) throw new Error('Bu dosya çok büyük, 40 MB en fazla.')
  if (file.type.startsWith('image/')) return { name: file.name, images: [await toJpeg(await createImageBitmap(file))], text: '' }
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdf(file).catch((e) => { throw new Error(/password/i.test(String(e)) ? 'Bu PDF şifreli.' : 'Bu PDF açılamadı.') })
  if (/\.(txt|md|csv|srt|json|html?|py|js|ts|c|cpp|java|cs)$/i.test(file.name) || file.type.startsWith('text/')) {
    const text = (await file.text()).slice(0, MOST)
    if (!text.trim()) throw new Error('Bu dosya boş.')
    return { name: file.name, images: [], text }
  }
  throw new Error('Bunu okuyamıyorum. Fotoğraf, PDF ya da düz yazı ver.')
}

/** What can be done with it, and the words that ask for it. */
export const deeds = (g: { images: unknown[]; text: string }): [string, string][] =>
  g.text
    ? [['Özetle', 'Bu dosyayı özetle: önce tek cümlede ne olduğu, sonra en önemli noktalar.'], ['Test yap', 'Bu dosyadan bana 8 soruluk bir test yap (quiz).'], ['Kart yap', 'Bu dosyadan ezberlenecek 10 kart yap (flashcards).'], ['Anlat', 'Bu dosyayı bana sıfırdan, örneklerle anlat.']]
    : [['Çöz', 'Bu soruyu adım adım çöz ve anlat.'], ['İpucu ver', 'Bu soruda bana sadece bir ipucu ver, çözme.'], ['Kontrol et', 'Çözümümü kontrol et, soruyu doğru mu çözmüşüm? Yanlışım varsa hangi satırda olduğunu söyle.'], ['Anlat', 'Bu resimde ne var, anlat.']]
