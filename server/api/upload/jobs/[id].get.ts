import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { UploadJob } from '../../../models/UploadJob'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)
  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del trabajo no es válido.' })
  }
  const job = await UploadJob.findById(id).select('status stageProgress retryable lastErrorMessage')
  if (!job) throw createError({ statusCode: 404, statusMessage: 'No se encontró el trabajo de carga.' })
  return {
    status: job.status,
    progress: job.stageProgress,
    retryable: job.retryable,
    message: job.lastErrorMessage
  }
})
