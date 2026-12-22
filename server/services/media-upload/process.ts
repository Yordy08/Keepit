import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { v2 as cloudinary, type UploadApiOptions, type UploadApiResponse } from 'cloudinary'
import { createError, type H3Event } from 'h3'
import { Media } from '../../models/Media'
import { UploadJob } from '../../models/UploadJob'
import { findDuplicateMedia } from '../upload-queue'
import { extractMediaMetadata, parseExifCaptureDate } from '../media-metadata'
import { optimizeMediaFile } from '../media-optimizer'
import { validateMediaFile } from './validation'
import { connectDatabase } from '../../utils/mongodb'
import { createR2Client, isR2Configured } from '../../utils/r2'
import { isCloudinaryConfigured } from '../../utils/cloudinary'

function safeOriginalName(value: string) {
  const normalized = basename(value.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim()
  if (!normalized || normalized.length > 255) {
    throw createError({ statusCode: 400, statusMessage: 'El nombre del archivo no es válido.' })
  }
  return normalized
}

function hashFile(filePath: string) {
  const hash = createHash('sha256')
  return pipeline(
    createReadStream(filePath),
    new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk)
        callback(null, chunk)
      }
    }),
    new Transform({
      transform(_chunk, _encoding, callback) {
        callback()
      },
      flush(callback) {
        callback()
      }
    })
  ).then(() => hash.digest('hex'))
}

async function hashRemoteObject(client: ReturnType<typeof createR2Client>, bucket: string, key: string) {
  const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  if (!Body || !(Symbol.asyncIterator in Object(Body))) {
    throw new Error('R2 no devolvió un flujo legible para verificar el respaldo.')
  }
  const hash = createHash('sha256')
  for await (const chunk of Body as AsyncIterable<Uint8Array>) hash.update(chunk)
  return hash.digest('hex')
}

function uploadToCloudinary(filePath: string, options: UploadApiOptions) {
  return new Promise<UploadApiResponse>((resolvePromise, reject) => {
    cloudinary.uploader.upload_chunked(filePath, options, (error, result) => {
      if (error) reject(error)
      else if (!result) reject(new Error('Cloudinary terminó sin devolver el recurso subido.'))
      else resolvePromise(result)
    })
  })
}

export async function receiveAndProcessUpload(event: H3Event, jobId: string) {
  const config = useRuntimeConfig(event)
  if (!config.uploadTempDir) {
    throw createError({ statusCode: 503, statusMessage: 'Configura NUXT_UPLOAD_TEMP_DIR con una carpeta persistente para las cargas.' })
  }
  const maxFileBytes = Number(config.uploadMaxFileBytes) || 0
  const configuredTempDir = String(config.uploadTempDir)
  const tempRoot = process.env.VERCEL && configuredTempDir === '.data/uploads'
    ? '/tmp/keepit-uploads'
    : resolve(configuredTempDir)

  await connectDatabase(config.mongodbUri)
  const currentJob = await UploadJob.findById(jobId)
  if (!currentJob) throw createError({ statusCode: 404, statusMessage: 'No se encontró el trabajo de carga.' })
  if (!['receiving', 'retrying'].includes(currentJob.status) && !(currentJob.status === 'failed' && currentJob.retryable)) {
    throw createError({ statusCode: 409, statusMessage: 'Este trabajo no está disponible para recibir archivos.' })
  }
  if (!isCloudinaryConfigured(config) || !isR2Configured(config)) {
    throw createError({ statusCode: 503, statusMessage: 'Configura Cloudinary y R2 antes de subir archivos.' })
  }

  const requestLength = Number(event.node.req.headers['content-length'])
  if (!Number.isSafeInteger(requestLength) || requestLength <= 0) {
    throw createError({ statusCode: 411, statusMessage: 'No se pudo determinar el tamaño del archivo.' })
  }
  if (requestLength !== currentJob.originalSize) {
    throw createError({ statusCode: 400, statusMessage: 'El tamaño recibido no coincide con el trabajo de carga.' })
  }
  if (maxFileBytes > 0 && requestLength > maxFileBytes) {
    throw createError({ statusCode: 413, statusMessage: 'El archivo supera el límite configurado.' })
  }

  await mkdir(tempRoot, { recursive: true, mode: 0o700 })
  const safeName = safeOriginalName(currentJob.originalName ?? 'recuerdo')
  const stagingPath = join(tempRoot, `${currentJob.id}-${randomUUID()}${extname(safeName)}`)
  const previousStagingPath = currentJob.stagingPath
  const previousMasterPath = currentJob.masterPath
  const job = await UploadJob.findOneAndUpdate(
    {
      _id: jobId,
      $or: [
        { status: { $in: ['receiving', 'retrying'] } },
        { status: 'failed', retryable: true }
      ]
    },
    {
      $set: {
        status: 'validating',
        retryable: false,
        stagingPath,
      },
      $unset: {
        masterPath: 1,
        lastErrorCode: 1,
        lastErrorMessage: 1
      }
    },
    { new: true }
  )
  if (!job) {
    throw createError({ statusCode: 409, statusMessage: 'Este trabajo no está disponible para recibir archivos.' })
  }

  if (previousStagingPath && previousStagingPath !== stagingPath) await rm(previousStagingPath, { force: true })
  if (previousMasterPath && previousMasterPath !== previousStagingPath) await rm(previousMasterPath, { force: true })

  const hash = createHash('sha256')
  let receivedBytes = 0
  const maxBytesError = new Error('UPLOAD_MAX_BYTES')
  const byteCounter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.length
      if (maxFileBytes > 0 && receivedBytes > maxFileBytes) {
        callback(maxBytesError)
        return
      }
      hash.update(chunk)
      callback(null, chunk)
    }
  })

  try {
    await pipeline(event.node.req, byteCounter, createWriteStream(stagingPath, { flags: 'wx', mode: 0o600 }))
  } catch (error: unknown) {
    await rm(stagingPath, { force: true })
    job.status = 'failed'
    job.retryable = false
    job.lastErrorCode = error === maxBytesError ? 'FILE_TOO_LARGE' : 'INCOMPLETE_UPLOAD'
    job.lastErrorMessage = error === maxBytesError
      ? 'El archivo supera el límite configurado.'
      : 'La recepción del archivo fue interrumpida.'
    await job.save()
    throw createError({
      statusCode: error === maxBytesError ? 413 : 400,
      statusMessage: job.lastErrorMessage
    })
  }

  if (receivedBytes !== job.originalSize) {
    await rm(stagingPath, { force: true })
    job.status = 'failed'
    job.lastErrorCode = 'SIZE_MISMATCH'
    job.lastErrorMessage = 'El tamaño recibido no coincide con el trabajo de carga.'
    await job.save()
    throw createError({ statusCode: 400, statusMessage: job.lastErrorMessage })
  }

  job.originalSha256 = hash.digest('hex')
  job.stageProgress = 100

  let detected: Awaited<ReturnType<typeof validateMediaFile>>
  try {
    detected = await validateMediaFile(stagingPath, maxFileBytes)
  } catch (error: unknown) {
    await rm(stagingPath, { force: true })
    job.status = 'failed'
    job.lastErrorCode = 'UNSUPPORTED_OR_INVALID_MEDIA'
    job.lastErrorMessage = 'El contenido del archivo no es un formato multimedia compatible.'
    await job.save()
    throw error
  }
  if (detected.bytes !== job.originalSize) {
    throw createError({ statusCode: 400, statusMessage: 'El tamaño del archivo validado no coincide.' })
  }
  const existingMedia = await Media.findOne({ uploadJobId: job._id })
  const duplicateMedia = await findDuplicateMedia(job.originalSha256)
  const otherDuplicates = duplicateMedia.filter(item => String(item._id) !== String(existingMedia?._id))
  if (otherDuplicates.length && !job.allowDuplicates) {
    job.status = 'duplicate'
    job.duplicateMediaIds = otherDuplicates.map(item => item._id)
    await job.save()
    await rm(stagingPath, { force: true })
    return {
      jobId: String(job._id),
      status: job.status,
      duplicates: otherDuplicates
    }
  }

  job.mimeType = detected.mimeType
  job.mediaType = detected.mediaType
  job.format = detected.format
  job.originalSize = detected.bytes
  job.status = 'validating'
  await job.save()

  const [metadata, optimization] = await Promise.all([
    extractMediaMetadata(stagingPath, detected.mediaType, config.ffprobePath),
    job.clientOptimized
      ? Promise.resolve({
          path: stagingPath,
          format: detected.format,
          bytes: detected.bytes,
          status: 'unchanged' as const,
          bytesSaved: 0,
          reason: 'La imagen ya fue optimizada localmente.'
        })
      : Promise.resolve(optimizeMediaFile(stagingPath, detected.format, detected.bytes))
  ])
  const clientMetadata = job.clientMetadata && typeof job.clientMetadata === 'object'
    ? job.clientMetadata as Record<string, unknown>
    : {}
  const originalMetadata = { ...metadata.metadata, ...clientMetadata }
  const clientCaptureDate = parseExifCaptureDate(clientMetadata.captureDateText, clientMetadata.timezoneOffset)
  const capturedAt = metadata.capturedAt ?? clientCaptureDate
  const clientDimensions = typeof clientMetadata.width === 'number' && typeof clientMetadata.height === 'number'
    ? { width: clientMetadata.width, height: clientMetadata.height }
    : undefined
  const optimized = await optimization
  const masterPath = optimized.path
  const masterStats = await stat(masterPath)
  const masterSha256 = masterPath === stagingPath ? job.originalSha256 : await hashFile(masterPath)
  job.masterPath = masterPath
  job.masterSize = masterStats.size
  job.masterSha256 = masterSha256
  job.capturedAt = capturedAt
  job.dimensions = clientDimensions ?? metadata.dimensions
  job.durationSeconds = metadata.durationSeconds
  job.metadata = { original: originalMetadata, corrected: {} }
  job.optimization = {
    status: optimized.status,
    format: optimized.format,
    bytesSaved: optimized.bytesSaved
  }
  job.status = 'optimizing'
  await job.save()

  let media = existingMedia
  if (!media) {
    cloudinary.config({
      cloud_name: config.cloudinaryCloudName,
      api_key: config.cloudinaryApiKey,
      api_secret: config.cloudinaryApiSecret,
      secure: true
    })
    try {
      job.status = 'uploading-cloudinary'
      await job.save()
      const cloudinaryResult = await uploadToCloudinary(masterPath, {
        resource_type: detected.mediaType,
        chunk_size: 6_000_000,
        folder: 'keepit',
        public_id: `${job._id}-${job.originalSha256.slice(0, 16)}`,
        overwrite: true
      })
      job.status = 'registering-media'
      await job.save()
      const createdMedia = await Media.create({
        uploadJobId: job._id,
        originalName: safeName,
        mediaType: detected.mediaType,
        album: job.album ?? undefined,
        mimeType: detected.mimeType,
        format: cloudinaryResult.format || detected.format,
        originalSize: detected.bytes,
        masterSize: masterStats.size,
        originalSha256: job.originalSha256,
        masterSha256,
        capturedAt,
        dimensions: clientDimensions ?? metadata.dimensions,
        durationSeconds: metadata.durationSeconds ?? cloudinaryResult.duration,
        metadata: job.metadata,
        metadataStatus: metadata.status,
        optimization: job.optimization,
        cloudinary: {
          publicId: cloudinaryResult.public_id,
          secureUrl: cloudinaryResult.secure_url,
          resourceType: detected.mediaType,
          format: cloudinaryResult.format || detected.format,
          bytes: cloudinaryResult.bytes,
          dimensions: cloudinaryResult.width && cloudinaryResult.height
            ? { width: cloudinaryResult.width, height: cloudinaryResult.height }
            : metadata.dimensions,
          durationSeconds: cloudinaryResult.duration
        },
        backupStatus: 'pending'
      })
      job.cloudinary = {
        publicId: cloudinaryResult.public_id,
        secureUrl: cloudinaryResult.secure_url,
        resourceType: detected.mediaType,
        format: cloudinaryResult.format || detected.format,
        bytes: cloudinaryResult.bytes,
        dimensions: cloudinaryResult.width && cloudinaryResult.height
          ? { width: cloudinaryResult.width, height: cloudinaryResult.height }
          : metadata.dimensions,
        durationSeconds: cloudinaryResult.duration
      }
      media = createdMedia
      job.mediaId = createdMedia._id
      await job.save()
    } catch (error: unknown) {
      job.status = 'failed'
      job.retryable = true
      job.lastErrorCode = 'CLOUDINARY_UPLOAD_FAILED'
      job.lastErrorMessage = 'No se pudo subir el archivo a Cloudinary; puedes reintentar.'
      await job.save()
      throw createError({ statusCode: 502, statusMessage: job.lastErrorMessage, cause: error })
    }
  }
  if (!media) throw new Error('El recurso multimedia no quedó registrado en MongoDB.')

  const client = createR2Client(config)
  const objectKey = `media/${job.originalSha256.slice(0, 2)}/${job.originalSha256}`
  try {
    job.status = 'uploading-r2'
    await job.save()
    await new Upload({
      client,
      params: {
        Bucket: config.r2Bucket,
        Key: objectKey,
        Body: createReadStream(masterPath),
        ContentLength: masterStats.size,
        ContentType: detected.mimeType,
        Metadata: { sha256: masterSha256 }
      },
      queueSize: 2,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false
    }).done()

    job.status = 'verifying-backup'
    await job.save()
    const verifiedHash = await hashRemoteObject(client, config.r2Bucket, objectKey)
    if (verifiedHash !== masterSha256) {
      throw new Error('El SHA-256 del respaldo no coincide con el archivo maestro.')
    }

    const verifiedAt = new Date()
    media.r2 = {
      bucket: config.r2Bucket,
      objectKey,
      bytes: masterStats.size,
      checksumSha256: verifiedHash,
      verifiedAt
    }
  media.backupStatus = 'verified'
    if (job.album) media.album = job.album
    await media.save()
    job.r2 = {
      bucket: config.r2Bucket,
      objectKey,
      bytes: masterStats.size,
      checksumSha256: verifiedHash,
      verifiedAt
    }
    job.status = 'completed'
    job.retryable = false
    job.mediaId = media._id
    await job.save()
    await rm(stagingPath, { force: true })
    if (masterPath !== stagingPath) await rm(masterPath, { force: true })

    return { jobId: String(job._id), mediaId: String(media._id), status: job.status }
  } catch (error: unknown) {
    job.status = 'failed'
    job.retryable = true
    job.lastErrorCode = 'R2_BACKUP_FAILED'
    job.lastErrorMessage = 'Cloudinary se guardó, pero no fue posible verificar el respaldo en R2. Puedes reintentar.'
    if (media) {
      media.backupStatus = 'pending'
      await media.save()
    }
    await job.save()
    throw createError({ statusCode: 502, statusMessage: job.lastErrorMessage, cause: error })
  } finally {
    client.destroy()
  }
}

export function validateUploadJobInput(body: unknown) {
  if (!body || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'La solicitud de carga no es válida.' })
  }
  const input = body as Record<string, unknown>
  if (typeof input.idempotencyKey !== 'string' || !/^[\w-]{16,128}$/.test(input.idempotencyKey)) {
    throw createError({ statusCode: 400, statusMessage: 'La clave idempotente no es válida.' })
  }
  if (typeof input.name !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Falta el nombre del archivo.' })
  }
  const size = input.size
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'El tamaño del archivo no es válido.' })
  }
  if (input.albumId !== undefined && (typeof input.albumId !== 'string' || !/^[a-f\d]{24}$/i.test(input.albumId))) {
    throw createError({ statusCode: 400, statusMessage: 'El álbum seleccionado no es válido.' })
  }
  if (input.directUpload !== undefined && typeof input.directUpload !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'La ruta de carga no es válida.' })
  }
  if (input.clientOptimized !== undefined && typeof input.clientOptimized !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'El estado de optimización no es válido.' })
  }
  if (input.directUpload === true && input.mediaType !== 'image' && input.mediaType !== 'video') {
    throw createError({ statusCode: 400, statusMessage: 'El tipo de archivo no es válido para la carga directa.' })
  }
  const clientMetadata = input.clientMetadata
  if (clientMetadata !== undefined
    && (!clientMetadata || typeof clientMetadata !== 'object' || Array.isArray(clientMetadata)
      || JSON.stringify(clientMetadata).length > 10_000)) {
    throw createError({ statusCode: 400, statusMessage: 'Los metadatos del archivo no son válidos.' })
  }
  return {
    idempotencyKey: input.idempotencyKey,
    originalName: safeOriginalName(input.name),
    originalSize: size,
    albumId: typeof input.albumId === 'string' ? input.albumId : undefined,
    directUpload: input.directUpload === true,
    clientOptimized: input.clientOptimized === true,
    mediaType: input.mediaType as 'image' | 'video' | undefined,
    clientMetadata: clientMetadata as Record<string, unknown> | undefined
  }
}
