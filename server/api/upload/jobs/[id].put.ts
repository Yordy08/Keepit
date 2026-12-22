import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { UploadJob } from '../../../models/UploadJob'
import { receiveAndProcessUpload } from '../../../services/media-upload/process'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const jobId = getRouterParam(event, 'id')
  if (!jobId || !/^[a-f\d]{24}$/i.test(jobId)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del trabajo no es válido.' })
  }

  const job = await UploadJob.findById(jobId).select('_id')
  if (!job) throw createError({ statusCode: 404, statusMessage: 'No se encontró el trabajo de carga.' })
  return receiveAndProcessUpload(event, jobId)
})
