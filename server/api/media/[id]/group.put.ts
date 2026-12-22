import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { Media } from '../../../models/Media'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del recuerdo no es válido.' })
  }

  const body = await readBody<{ date?: unknown }>(event)
  if (typeof body?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona una fecha válida para el grupo.' })
  }
  const [year, month, day] = body.date.split('-').map(Number)
  const groupDate = new Date(Date.UTC(year, month - 1, day, 12))
  if (
    groupDate.getUTCFullYear() !== year
    || groupDate.getUTCMonth() !== month - 1
    || groupDate.getUTCDate() !== day
  ) {
    throw createError({ statusCode: 400, statusMessage: 'La fecha seleccionada no es válida.' })
  }

  const media = await Media.findById(id)
  if (!media || media.trash) {
    throw createError({ statusCode: 404, statusMessage: 'No se encontró el recuerdo activo.' })
  }

  media.groupDate = groupDate
  await media.save()
  return { success: true, groupDate: body.date }
})
