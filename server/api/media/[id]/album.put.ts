import { connectDatabase } from '../../../utils/mongodb'
import { requireAdmin } from '../../../utils/admin-auth'
import { Album } from '../../../models/Album'
import { Media } from '../../../models/Media'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del recuerdo no es válido.' })
  }
  const body = await readBody<{ albumId?: unknown }>(event)
  if (typeof body?.albumId !== 'string' || !/^[a-f\d]{24}$/i.test(body.albumId)) {
    throw createError({ statusCode: 400, statusMessage: 'Selecciona un álbum válido.' })
  }
  const [media, album] = await Promise.all([
    Media.findById(id),
    Album.findById(body.albumId)
  ])
  if (!media || media.trash) throw createError({ statusCode: 404, statusMessage: 'No se encontró el recuerdo activo.' })
  if (!album) throw createError({ statusCode: 404, statusMessage: 'No se encontró el álbum.' })

  media.album = album._id
  await media.save()
  return { success: true, albumId: String(album._id), albumName: album.name }
})
