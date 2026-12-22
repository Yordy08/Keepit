import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { Album } from '../../models/Album'
import { Media } from '../../models/Media'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const [albums, counts] = await Promise.all([
    Album.find({}).sort({ name: 1 }).lean(),
    Media.aggregate([
      { $match: { album: { $ne: null }, 'trash.deletedAt': { $exists: false } } },
      { $group: { _id: '$album', count: { $sum: 1 } } }
    ])
  ])
  const countByAlbum = new Map(counts.map(item => [String(item._id), item.count]))
  return albums.map(album => ({
    id: String(album._id),
    name: album.name,
    count: countByAlbum.get(String(album._id)) ?? 0
  }))
})
