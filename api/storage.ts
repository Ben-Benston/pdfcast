import { S3Client, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export function isObjectStorageConfigured(): boolean {
  return Boolean(
    process.env.AWS_ENDPOINT_URL_S3 &&
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY
  )
}

function getS3Client(): S3Client {
  return new S3Client({
    region: process.env.AWS_REGION || 'us-east-2',
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
    forcePathStyle: true,
    // Otherwise presigned URLs carry a checksum of an empty body and the browser upload is rejected
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
}

export async function uploadToStorage(
  fileName: string,
  buffer: Buffer,
  contentType: string = 'application/pdf'
): Promise<string> {
  const bucketName = process.env.NEON_STORAGE_BUCKET || 'pdfs'
  const client = getS3Client()

  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: fileName,
      Body: buffer,
      ContentType: contentType,
    })
  )

  return getPublicUrl(fileName)
}

export function getPublicUrl(fileName: string): string {
  const bucketName = process.env.NEON_STORAGE_BUCKET || 'pdfs'
  const endpoint = (process.env.AWS_ENDPOINT_URL_S3 || '').replace(/\/+$/, '')
  return `${endpoint}/${bucketName}/${encodeURIComponent(fileName)}`
}

// Must match the header sent by the browser in src/utils/api.ts
const PDF_CACHE_CONTROL = 'public, max-age=86400'

/** Short-lived URL the browser can PUT one PDF of exactly `size` bytes to. */
export async function createUploadUrl(fileName: string, size: number): Promise<string> {
  return getSignedUrl(
    getS3Client(),
    new PutObjectCommand({
      Bucket: process.env.NEON_STORAGE_BUCKET || 'pdfs',
      Key: fileName,
      ContentType: 'application/pdf',
      ContentLength: size,
      CacheControl: PDF_CACHE_CONTROL,
    }),
    { expiresIn: 300, signableHeaders: new Set(['content-type', 'content-length', 'cache-control']), unhoistableHeaders: new Set(['cache-control']) }
  )
}

export async function existsInStorage(fileName: string): Promise<boolean> {
  try {
    await getS3Client().send(
      new HeadObjectCommand({ Bucket: process.env.NEON_STORAGE_BUCKET || 'pdfs', Key: fileName })
    )
    return true
  } catch {
    return false
  }
}

export async function deleteFromStorage(fileName: string): Promise<void> {
  if (!isObjectStorageConfigured()) return
  try {
    const bucketName = process.env.NEON_STORAGE_BUCKET || 'pdfs'
    const client = getS3Client()
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: fileName,
      })
    )
  } catch (err) {
    console.error('Failed to delete from object storage:', err)
  }
}
