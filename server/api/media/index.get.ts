import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Media } from '../../models/Media'
import { parseExifCaptureDate } from '../../services/media-metadata'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const items = await Media.find({ 'trash.deletedAt': { $exists: false } })
    .sort({ capturedAt: -1, uploadedAt: -1 })
    .limit(100)
    .select('originalName mediaType format originalSize uploadedAt capturedAt groupDate dimensions durationSeconds cloudinary.secureUrl metadata.original album')
    .lean()

  return items.map((item) => {
    const originalMetadata = item.metadata?.original
    const captureDateFromMetadata = parseExifCaptureDate(
      originalMetadata?.captureDateText,
      originalMetadata?.timezoneOffset
    )
    return {
      id: String(item._id),
      name: item.originalName,
      type: item.mediaType,
      format: item.format,
      size: item.originalSize,
      url: item.cloudinary.secureUrl,
      uploadedAt: item.uploadedAt,
      capturedAt: item.capturedAt ?? captureDateFromMetadata,
      groupDate: item.groupDate
        ? `${item.groupDate.getUTCFullYear()}-${String(item.groupDate.getUTCMonth() + 1).padStart(2, '0')}-${String(item.groupDate.getUTCDate()).padStart(2, '0')}`
        : null,
      dimensions: item.dimensions,
      durationSeconds: item.durationSeconds,
      albumId: item.album ? String(item.album) : null
    }
  })
})
