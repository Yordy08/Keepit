import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { createOrGetUploadJob } from '../../../services/upload-queue'
import { validateUploadJobInput } from '../../../services/media-upload/process'
import { Album } from '../../../models/Album'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const input = validateUploadJobInput(await readBody(event))
  if (input.albumId && !await Album.exists({ _id: input.albumId })) {
    throw createError({ statusCode: 404, statusMessage: 'No se encontró el álbum seleccionado.' })
  }
  if (!input.directUpload && config.uploadMaxFileBytes && input.originalSize > Number(config.uploadMaxFileBytes)) {
    throw createError({ statusCode: 413, statusMessage: 'El archivo supera el límite configurado.' })
  }
  const job = await createOrGetUploadJob(input)
  return {
    jobId: String(job._id),
    status: job.status,
    retryable: job.retryable,
    originalName: job.originalName
  }
})
