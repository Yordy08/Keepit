import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Album } from '../../models/Album'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const body = await readBody<{ name?: unknown }>(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) {
    throw createError({ statusCode: 400, statusMessage: 'El nombre debe tener entre 1 y 80 caracteres.' })
  }
  const normalizedName = name.toLocaleLowerCase('es')
  try {
    const album = await Album.create({ name, normalizedName })
    return { id: String(album._id), name: album.name, count: 0 }
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw createError({ statusCode: 409, statusMessage: 'Ya existe un álbum con ese nombre.' })
    }
    throw error
  }
})
