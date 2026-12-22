import { createHash } from 'node:crypto'
import { PassThrough, Readable, Transform } from 'node:stream'
import { Upload } from '@aws-sdk/lib-storage'
import { v2 as cloudinary } from 'cloudinary'
import { connectDatabase } from '../../../../utils/mongodb'
import { requireAdmin } from '../../../../utils/admin-auth'
import { UploadJob } from '../../../../models/UploadJob'
import { Media } from '../../../../models/Media'
import { findDuplicateMedia } from '../../../../services/upload-queue'
import { createR2Client, isR2Configured } from '../../../../utils/r2'
import { isCloudinaryConfigured } from '../../../../utils/cloudinary'
import { parseExifCaptureDate } from '../../../../services/media-metadata'

type CloudinaryAsset = {
  public_id: string
  secure_url: string
  resource_type: string
  format: string
  bytes: number
  width?: number
  height?: number
  duration?: number
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del trabajo no es válido.' })
  }
  const job = await UploadJob.findById(id)
  if (!job || !job.directUpload || !job.mediaType) {
    throw createError({ statusCode: 404, statusMessage: 'No se encontró el trabajo de carga directa.' })
  }
  if (job.status === 'completed') return { jobId: String(job._id), status: 'completed' }
  if (!isCloudinaryConfigured(config) || !isR2Configured(config)) {
    throw createError({ statusCode: 503, statusMessage: 'Cloudinary y R2 deben estar configurados.' })
  }

  cloudinary.config({
    cloud_name: config.cloudinaryCloudName,
    api_key: config.cloudinaryApiKey,
    api_secret: config.cloudinaryApiSecret,
    secure: true
  })
  const expectedPublicId = `${job._id}-${job.idempotencyKey.slice(0, 12)}`
  let asset: CloudinaryAsset
  try {
    asset = await cloudinary.api.resource(expectedPublicId, { resource_type: job.mediaType }) as CloudinaryAsset
  } catch {
    throw createError({ statusCode: 409, statusMessage: 'Cloudinary todavía no confirma el archivo. Revisa la conexión e inténtalo de nuevo.' })
  }
  const allowedFormats = job.mediaType === 'image'
    ? ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', 'tif', 'tiff']
    : ['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi', '3gp']
  const maxBytes = Number(config.uploadDirectMaxFileBytes) || 100_000_000
  if (asset.public_id !== expectedPublicId || asset.resource_type !== job.mediaType
    || !allowedFormats.includes(asset.format.toLowerCase()) || asset.bytes > maxBytes
    || asset.bytes !== job.originalSize) {
    throw createError({ statusCode: 415, statusMessage: 'Cloudinary recibió un tipo de archivo o tamaño no permitido.' })
  }

  job.status = 'uploading-r2'
  job.retryable = false
  job.cloudinary = {
    publicId: asset.public_id,
    secureUrl: asset.secure_url,
    resourceType: asset.resource_type,
    format: asset.format,
    bytes: asset.bytes,
    dimensions: asset.width && asset.height ? { width: asset.width, height: asset.height } : undefined,
    durationSeconds: asset.duration
  }
  await job.save()

  const client = createR2Client(config)
  const objectKey = `direct/${job._id}/${asset.public_id.replace(/[^a-zA-Z0-9_-]/g, '_')}.${asset.format}`
  const mimeType = asset.format.toLowerCase() === 'jpg' ? 'image/jpeg'
    : asset.format.toLowerCase() === 'jpeg' ? 'image/jpeg'
      : asset.format.toLowerCase() === 'png' ? 'image/png'
        : asset.format.toLowerCase() === 'webp' ? 'image/webp'
          : asset.format.toLowerCase() === 'gif' ? 'image/gif'
            : asset.format.toLowerCase() === 'avif' ? 'image/avif'
              : asset.format.toLowerCase() === 'mp4' ? 'video/mp4'
                : asset.format.toLowerCase() === 'mov' ? 'video/quicktime'
                  : asset.format.toLowerCase() === 'webm' ? 'video/webm'
                    : `${job.mediaType}/${asset.format.toLowerCase()}`
  let currentStage: 'uploading-r2' | 'verifying-backup' | 'registering-media' = 'uploading-r2'
  try {
    const response = await fetch(asset.secure_url)
    if (!response.ok || !response.body) throw new Error('Cloudinary no permitió leer el archivo para el respaldo.')

    const hash = createHash('sha256')
    const source = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
    const hashingStream = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk)
        callback(null, chunk)
      }
    })
    const body = new PassThrough()
    const upload = new Upload({
      client,
      params: {
        Bucket: config.r2Bucket,
        Key: objectKey,
        Body: body,
        ContentLength: asset.bytes,
        ContentType: mimeType,
        Metadata: { source: 'cloudinary-direct' }
      },
      queueSize: 2,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false
    })
    const uploadPromise = upload.done()
    const streamPromise = import('node:stream/promises').then(({ pipeline }) => pipeline(source, hashingStream, body))
    await Promise.all([uploadPromise, streamPromise])
    const originalSha256 = hash.digest('hex')

    currentStage = 'verifying-backup'
    job.status = currentStage
    await job.save()
    const { Body } = await client.send(new (await import('@aws-sdk/client-s3')).GetObjectCommand({
      Bucket: config.r2Bucket,
      Key: objectKey
    }))
    if (!Body || !(Symbol.asyncIterator in Object(Body))) throw new Error('No se pudo verificar el respaldo en R2.')
    const remoteHash = createHash('sha256')
    for await (const chunk of Body as AsyncIterable<Uint8Array>) remoteHash.update(chunk)
    const verifiedHash = remoteHash.digest('hex')
    if (verifiedHash !== originalSha256) throw new Error('La integridad del respaldo en R2 no coincide.')

    const duplicates = await findDuplicateMedia(originalSha256)
    const otherDuplicates = duplicates.filter(item => String(item._id) !== String(job.mediaId ?? ''))
    if (otherDuplicates.length && !job.allowDuplicates) {
      job.status = 'duplicate'
      job.duplicateMediaIds = otherDuplicates.map(item => item._id)
      await job.save()
      return { jobId: String(job._id), status: 'duplicate', duplicates: otherDuplicates }
    }

    currentStage = 'registering-media'
    job.status = currentStage
    await job.save()
    const clientMetadata = job.clientMetadata && typeof job.clientMetadata === 'object'
      ? job.clientMetadata as Record<string, unknown>
      : {}
    const capturedAt = parseExifCaptureDate(clientMetadata.captureDateText, clientMetadata.timezoneOffset)
    const dimensions = asset.width && asset.height
      ? { width: asset.width, height: asset.height }
      : typeof clientMetadata.width === 'number' && typeof clientMetadata.height === 'number'
        ? { width: clientMetadata.width, height: clientMetadata.height }
        : undefined
    const verifiedAt = new Date()
    let media = job.mediaId ? await Media.findById(job.mediaId) : null
    if (!media) {
      media = await Media.create({
        uploadJobId: job._id,
        originalName: job.originalName,
        album: job.album ?? undefined,
        mediaType: job.mediaType,
        mimeType,
        format: asset.format,
        originalSize: asset.bytes,
        masterSize: asset.bytes,
        originalSha256,
        masterSha256: originalSha256,
        capturedAt,
        dimensions,
        durationSeconds: asset.duration,
        metadata: { original: clientMetadata, corrected: {} },
        metadataStatus: Object.keys(clientMetadata).length ? 'complete' : 'partial',
        optimization: { status: 'unchanged', format: asset.format, bytesSaved: 0 },
        cloudinary: {
          publicId: asset.public_id,
          secureUrl: asset.secure_url,
          resourceType: asset.resource_type,
          format: asset.format,
          bytes: asset.bytes,
          dimensions,
          durationSeconds: asset.duration
        },
        r2: {
          bucket: config.r2Bucket,
          objectKey,
          bytes: asset.bytes,
          checksumSha256: verifiedHash,
          verifiedAt
        },
        backupStatus: 'verified'
      })
    } else {
      media.r2 = { bucket: config.r2Bucket, objectKey, bytes: asset.bytes, checksumSha256: verifiedHash, verifiedAt }
      media.backupStatus = 'verified'
      await media.save()
    }
    job.mediaId = media._id
    job.r2 = { bucket: config.r2Bucket, objectKey, bytes: asset.bytes, checksumSha256: verifiedHash, verifiedAt }
    job.originalSha256 = originalSha256
    job.masterSha256 = originalSha256
    job.originalSize = asset.bytes
    job.masterSize = asset.bytes
    job.status = 'completed'
    job.retryable = false
    await job.save()
    return { jobId: String(job._id), mediaId: String(media._id), status: 'completed' }
  } catch (error: unknown) {
    job.status = 'failed'
    job.retryable = true
    job.lastErrorCode = currentStage === 'registering-media' ? 'DIRECT_MEDIA_REGISTRATION_FAILED' : 'DIRECT_R2_BACKUP_FAILED'
    job.lastErrorMessage = currentStage === 'registering-media'
      ? 'El respaldo está en R2, pero no se pudo guardar el registro en MongoDB. Puedes reintentar.'
      : 'Cloudinary recibió el archivo, pero el respaldo en R2 falló. Puedes reintentar sin volver a cargarlo.'
    await job.save()
    throw createError({ statusCode: 502, statusMessage: job.lastErrorMessage, cause: error })
  } finally {
    client.destroy()
  }
})
