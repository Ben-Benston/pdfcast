import { pdfjs } from 'react-pdf'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
).toString()

// Without these, JPEG 2000 / JBIG2 scans and non-embedded fonts render as blank pages.
// The folders are copied out of pdfjs-dist by vite.config.ts.
export const PDF_OPTIONS = {
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
}

/** Refuses files the display could not show, before anything is uploaded. */
export async function checkPdf(file: File): Promise<void> {
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_OPTIONS })
    try {
        await task.promise
    } catch (err) {
        if (err instanceof Error && err.name === 'PasswordException') {
            throw new Error('This PDF is password-protected. Remove the password and upload it again.')
        }
        throw new Error('This file could not be opened as a PDF.')
    } finally {
        await task.destroy()
    }
}
