import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose'

const schema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80, unique: true },
  normalizedName: { type: String, required: true, unique: true }
}, {
  collection: 'albums',
  timestamps: true
})

type AlbumRecord = InferSchemaType<typeof schema>
export const Album = (mongoose.models.Album as Model<AlbumRecord> | undefined)
  ?? mongoose.model<AlbumRecord>('Album', schema)
