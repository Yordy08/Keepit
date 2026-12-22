import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Media } from '../../models/Media'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const items = await Media.find({ 'trash.deletedAt': { $exists: true } })
    .sort({ 'trash.deletedAt': -1 })
    .select('originalName mediaType format originalSize uploadedAt capturedAt cloudinary.secureUrl trash.deletedAt')
    .lean()

  return items.map(item => ({
    id: String(item._id),
    name: item.originalName,
    type: item.mediaType,
    format: item.format,
    size: item.originalSize,
    url: item.cloudinary.secureUrl,
    uploadedAt: item.uploadedAt,
    capturedAt: item.capturedAt,
    deletedAt: item.trash?.deletedAt
  }))
})
