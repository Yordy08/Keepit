import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { Media } from '../../../models/Media'
import { restoreMediaFromTrash } from '../../../services/media-trash'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del recuerdo no es válido.' })
  }
  const media = await Media.findById(id)
  if (!media) throw createError({ statusCode: 404, statusMessage: 'No se encontró el recuerdo.' })
  await restoreMediaFromTrash(media, config)
  return { success: true }
})
