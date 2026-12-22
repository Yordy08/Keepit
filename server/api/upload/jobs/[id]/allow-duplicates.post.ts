import { connectDatabase } from '../../../../utils/mongodb'
import { requireAdmin } from '../../../../utils/admin-auth'
import { UploadJob } from '../../../../models/UploadJob'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const jobId = getRouterParam(event, 'id')
  if (!jobId || !/^[a-f\d]{24}$/i.test(jobId)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del trabajo no es válido.' })
  }

  const job = await UploadJob.findById(jobId)
  if (!job) throw createError({ statusCode: 404, statusMessage: 'No se encontró el trabajo de carga.' })
  if (job.status !== 'duplicate') {
    throw createError({ statusCode: 409, statusMessage: 'Este trabajo no está marcado como duplicado.' })
  }
  job.allowDuplicates = true
  job.status = 'receiving'
  job.duplicateMediaIds = []
  await job.save()
  return { jobId: String(job._id), status: job.status }
})
