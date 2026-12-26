/**
 * Pre-event health check of the live site: upload, read, control, download.
 * Usage: npm run check   (or SITE_URL=https://... npm run check)
 * Creates one small test room, which expires after 24 hours.
 */
const SITE = process.env.SITE_URL || 'https://relaypdf.vercel.app'
const code = String(Math.floor(100000 + Math.random() * 900000))
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')

async function step(label, run) {
  const start = Date.now()
  try {
    const result = await run()
    console.log(`ok    ${label} (${Date.now() - start} ms)`)
    return result
  } catch (err) {
    console.error(`FAIL  ${label}: ${err.message}`)
    process.exit(1)
  }
}

async function request(url, options = {}) {
  const res = await fetch(new URL(url, SITE), { ...options, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 150)}`)
  return res
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

await step('site loads', () => request('/'))
const count = await step('database answers', async () => (await (await request('/api/rooms')).json()).count)
console.log(`      ${count} of 50 rooms in use`)
const { uploadUrl } = await step('upload link issued', async () =>
  (await request('/api/rooms', json('POST', { action: 'upload-url', roomCode: code, pdfName: 'check.pdf', size: pdf.length }))).json())
await step('file stored', async () => {
  if (!uploadUrl) throw new Error('object storage is not configured')
  await request(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=86400' }, body: pdf })
})
await step('room created', () => request('/api/rooms', json('POST', { roomCode: code, pdfName: 'check.pdf', roomPassword: null, uploaded: true })))
await step('page change saved', async () => {
  await request(`/api/rooms/${code}`, json('PATCH', { currentPage: 2 }))
  const room = await (await request(`/api/rooms/${code}`)).json()
  if (room.currentPage !== 2) throw new Error(`page is ${room.currentPage}`)
})
await step('file downloads', async () => {
  const room = await (await request(`/api/rooms/${code}`)).json()
  const bytes = Buffer.from(await (await request(room.pdfUrl)).arrayBuffer())
  if (!bytes.equals(pdf)) throw new Error('downloaded file differs')
})
console.log('\nAll checks passed.')
