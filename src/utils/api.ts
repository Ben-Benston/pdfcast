import type { Room } from '../types'

export async function getActiveRoomsCount(): Promise<number> {
  const res = await fetch('/api/rooms', { method: 'GET' })
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || `Failed to fetch rooms count (HTTP ${res.status})`)
  }
  const data = await res.json()
  return data.count ?? 0
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1])
    reader.onerror = () => reject(new Error('Failed to read PDF file'))
    reader.readAsDataURL(file)
  })
}

/** Sends the PDF straight to object storage, or through the API when storage is not configured. */
export async function uploadPdf(
  roomCode: string,
  file: File
): Promise<{ uploaded: true } | { pdfBase64: string }> {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'upload-url', roomCode, pdfName: file.name, size: file.size }),
  })
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || 'Failed to start upload')
  }

  const { uploadUrl } = await res.json()
  if (!uploadUrl) return { pdfBase64: await readAsBase64(file) }

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=86400' },
    body: file,
  })
  if (!put.ok) throw new Error(`Failed to upload PDF (HTTP ${put.status})`)
  return { uploaded: true }
}

export async function createRoom(payload: {
  roomCode: string
  pdfName: string
  roomPassword: string | null
  pdfBase64?: string
  uploaded?: boolean
}): Promise<{ roomCode: string; pdfUrl: string }> {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || 'Failed to create room')
  }

  return res.json()
}

export async function getRoom(roomCode: string): Promise<Room | null> {
  const res = await fetch(`/api/rooms/${roomCode}`, {
    method: 'GET',
    headers: { 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(5000),
  })

  if (res.status === 404) return null
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || 'Failed to fetch room')
  }

  return res.json()
}

export async function updateRoom(
  roomCode: string,
  updates: Partial<Room>
): Promise<Room> {
  const res = await fetch(`/api/rooms/${roomCode}`, {
    method: 'PATCH',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  })

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}))
    throw new Error(errorData.error || 'Failed to update room')
  }

  return res.json()
}
