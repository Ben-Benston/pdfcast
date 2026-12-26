const MIN_BYTES = 2 * 1024 * 1024
const SCALE = 0.6
const QUALITY = 0.65

/**
 * Shrinks a PDF by re-encoding its colour images as smaller JPEGs. Text, fonts and links are
 * not touched. Returns the original file if anything goes wrong or little would be saved.
 */
export async function compressPdf(file: File): Promise<File> {
  if (file.size < MIN_BYTES) return file
  try {
    const { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray, decodePDFRawStream } = await import('pdf-lib')
    const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
    const name = (s: string) => PDFName.of(s)

    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue
      const dict = obj.dict
      if (dict.get(name('Subtype')) !== name('Image')) continue
      if (dict.get(name('BitsPerComponent'))?.toString() !== '8') continue
      if (dict.has(name('Decode')) || dict.has(name('Mask')) || dict.has(name('DecodeParms'))) continue

      // Only 3-channel images: the canvas cannot write greyscale JPEGs (used by transparency masks)
      const space = dict.lookup(name('ColorSpace'))
      let isRgb = space === name('DeviceRGB')
      if (space instanceof PDFArray && space.get(0) === name('ICCBased')) {
        const profile = space.lookup(1)
        isRgb = profile instanceof PDFRawStream && profile.dict.get(name('N'))?.toString() === '3'
      }
      if (!isRgb) continue

      const width = Number(dict.get(name('Width'))?.toString())
      const height = Number(dict.get(name('Height'))?.toString())
      const filter = dict.get(name('Filter'))

      let source: ImageBitmap
      if (filter === name('DCTDecode')) {
        source = await createImageBitmap(new Blob([new Uint8Array(obj.contents)], { type: 'image/jpeg' }))
      } else if (filter === name('FlateDecode')) {
        const rgb = decodePDFRawStream(obj).decode()
        if (rgb.length !== width * height * 3) continue
        const pixels = new ImageData(width, height)
        for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) {
          pixels.data.set([rgb[j], rgb[j + 1], rgb[j + 2], 255], i)
        }
        source = await createImageBitmap(pixels)
      } else {
        continue
      }

      const scale = width > 300 ? SCALE : 1
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      const context = canvas.getContext('2d')!
      context.imageSmoothingQuality = 'high'
      context.drawImage(source, 0, 0, canvas.width, canvas.height)
      source.close()
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', QUALITY))
      if (!blob || blob.type !== 'image/jpeg' || blob.size >= obj.contents.length) continue

      const smaller = dict.clone(doc.context)
      smaller.set(name('Filter'), name('DCTDecode'))
      smaller.set(name('ColorSpace'), name('DeviceRGB'))
      smaller.set(name('Width'), PDFNumber.of(canvas.width))
      smaller.set(name('Height'), PDFNumber.of(canvas.height))
      doc.context.assign(ref, PDFRawStream.of(smaller, new Uint8Array(await blob.arrayBuffer())))
    }

    const bytes = await doc.save()
    if (bytes.length > file.size * 0.9) return file
    return new File([new Uint8Array(bytes)], file.name, { type: 'application/pdf' })
  } catch (err) {
    console.warn('Could not compress PDF, uploading the original:', err)
    return file
  }
}
