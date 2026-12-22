import { v2 as cloudinary } from 'cloudinary'
import { connectDatabase } from '../../../../utils/mongodb'
import { requireAdmin } from '../../../../utils/admin-auth'
import { UploadJob } from '../../../../models/UploadJob'
import { isCloudinaryConfigured } from '../../../../utils/cloudinary'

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
  if (job.status === 'completed' || job.status === 'cancelled' || (job.status === 'failed' && !job.retryable)) {
    throw createError({ statusCode: 409, statusMessage: 'Este trabajo ya no está disponible para carga directa.' })
  }
  const maxBytes = Number(config.uploadDirectMaxFileBytes) || 100_000_000
  if (!job.originalSize || job.originalSize > maxBytes) {
    throw createError({ statusCode: 413, statusMessage: 'El archivo supera el límite permitido para carga directa.' })
  }
  if (!isCloudinaryConfigured(config)) {
    throw createError({ statusCode: 503, statusMessage: 'Cloudinary no está configurado.' })
  }

  cloudinary.config({
    cloud_name: config.cloudinaryCloudName,
    api_key: config.cloudinaryApiKey,
    api_secret: config.cloudinaryApiSecret,
    secure: true
  })
  const timestamp = Math.floor(Date.now() / 1000)
  const folder = 'keepit'
  const publicId = `${job._id}-${job.idempotencyKey.slice(0, 12)}`
  const allowedFormats = job.mediaType === 'image'
    ? 'jpg,jpeg,png,webp,gif,avif,heic,heif,tif,tiff'
    : 'mp4,mov,webm,m4v,mkv,avi,3gp'
  const params = { timestamp, folder, public_id: publicId, allowed_formats: allowedFormats }
  const signature = cloudinary.utils.api_sign_request(params, config.cloudinaryApiSecret)

  return {
    cloudName: config.cloudinaryCloudName,
    apiKey: config.cloudinaryApiKey,
    timestamp,
    folder,
    publicId,
    allowedFormats,
    resourceType: job.mediaType,
    signature
  }
})
