import { Readable } from 'node:stream'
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
  const media = await Media.findById(id).select('originalName mimeType cloudinary.secureUrl')
  if (!media) throw createError({ statusCode: 404, statusMessage: 'No se encontró el recuerdo.' })

  const upstream = await fetch(media.cloudinary.secureUrl)
  if (!upstream.ok || !upstream.body) {
    throw createError({ statusCode: 502, statusMessage: 'No se pudo descargar el archivo original desde Cloudinary.' })
  }

  const encodedName = encodeURIComponent(media.originalName).replace(/['()*]/g, char =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
  setHeader(event, 'Content-Type', media.mimeType || upstream.headers.get('content-type') || 'application/octet-stream')
  setHeader(event, 'Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`)
  setHeader(event, 'Cache-Control', 'private, no-store')
  return sendStream(event, Readable.fromWeb(upstream.body as ReadableStream<Uint8Array>))
})
