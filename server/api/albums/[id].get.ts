import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Album } from '../../models/Album'
import { Media } from '../../models/Media'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del álbum no es válido.' })
  }
  const album = await Album.findById(id).lean()
  if (!album) throw createError({ statusCode: 404, statusMessage: 'No se encontró el álbum.' })
  const items = await Media.find({ album: album._id, 'trash.deletedAt': { $exists: false } })
    .sort({ capturedAt: -1, uploadedAt: -1 })
    .select('originalName mediaType format originalSize uploadedAt capturedAt cloudinary.secureUrl')
    .lean()

  return {
    album: { id: String(album._id), name: album.name },
    items: items.map(item => ({
      id: String(item._id),
      name: item.originalName,
      type: item.mediaType,
      format: item.format,
      size: item.originalSize,
      url: item.cloudinary.secureUrl,
      uploadedAt: item.uploadedAt,
      capturedAt: item.capturedAt
    }))
  }
})
