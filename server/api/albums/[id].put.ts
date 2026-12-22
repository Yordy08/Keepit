import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Album } from '../../models/Album'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const id = getRouterParam(event, 'id')
  if (!id || !/^[a-f\d]{24}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'El identificador del álbum no es válido.' })
  }
  const body = await readBody<{ name?: unknown }>(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) {
    throw createError({ statusCode: 400, statusMessage: 'El nombre debe tener entre 1 y 80 caracteres.' })
  }

  try {
    const album = await Album.findByIdAndUpdate(
      id,
      { $set: { name, normalizedName: name.toLocaleLowerCase('es') } },
      { returnDocument: 'after', runValidators: true }
    ).lean()
    if (!album) throw createError({ statusCode: 404, statusMessage: 'No se encontró el álbum.' })
    return { id: String(album._id), name: album.name }
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw createError({ statusCode: 409, statusMessage: 'Ya existe un álbum con ese nombre.' })
    }
    throw error
  }
})
