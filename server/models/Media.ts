import mongoose, { Schema, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose'

const dimensionsSchema = new Schema({
  width: { type: Number, min: 0 },
  height: { type: Number, min: 0 }
}, { _id: false })

const cloudinarySchema = new Schema({
  publicId: { type: String, required: true },
  secureUrl: { type: String, required: true },
  resourceType: { type: String, enum: ['image', 'video', 'raw'], required: true },
  format: { type: String, required: true },
  bytes: { type: Number, required: true, min: 0 },
  dimensions: { type: dimensionsSchema, default: undefined },
  durationSeconds: { type: Number, min: 0 }
}, { _id: false })

const r2Schema = new Schema({
  bucket: { type: String, required: true },
  objectKey: { type: String, required: true },
  bytes: { type: Number, required: true, min: 0 },
  checksumSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
  verifiedAt: { type: Date }
}, { _id: false })

const trashSchema = new Schema({
  deletedAt: { type: Date, required: true },
  cloudinaryPublicId: { type: String, required: true },
  r2ObjectKey: { type: String }
}, { _id: false })

const schema = new Schema({
  uploadJobId: {
    type: Schema.Types.ObjectId,
    ref: 'UploadJob',
    required: true,
    unique: true
  },
  originalName: { type: String, required: true, maxlength: 255 },
  mediaType: { type: String, enum: ['image', 'video'], required: true },
  mimeType: { type: String, required: true },
  format: { type: String, required: true },
  originalSize: { type: Number, required: true, min: 0 },
  masterSize: { type: Number, required: true, min: 0 },
  originalSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
  masterSha256: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
  capturedAt: { type: Date },
  groupDate: { type: Date },
  uploadedAt: { type: Date, required: true, default: Date.now },
  dimensions: { type: dimensionsSchema, default: undefined },
  durationSeconds: { type: Number, min: 0 },
  metadata: {
    original: { type: Schema.Types.Mixed, default: {} },
    corrected: { type: Schema.Types.Mixed, default: {} }
  },
  metadataStatus: { type: String, enum: ['complete', 'partial', 'unavailable'], default: 'partial' },
  optimization: {
    status: { type: String, enum: ['unchanged', 'optimized', 'failed'], default: 'unchanged' },
    format: { type: String },
    bytesSaved: { type: Number, min: 0, default: 0 }
  },
  cloudinary: { type: cloudinarySchema, required: true },
  r2: { type: r2Schema, default: undefined },
  backupStatus: { type: String, enum: ['pending', 'verified', 'failed'], default: 'pending' },
  album: { type: Schema.Types.ObjectId, ref: 'Album', default: null },
  trash: { type: trashSchema, default: undefined }
}, {
  collection: 'media',
  timestamps: true
})

schema.index({ originalSha256: 1 })
schema.index({ capturedAt: -1 })
schema.index({ backupStatus: 1, uploadedAt: -1 })
schema.index({ 'cloudinary.publicId': 1 }, { sparse: true })
schema.index({ 'r2.objectKey': 1 }, { sparse: true })

type MediaRecord = InferSchemaType<typeof schema>
export type MediaDocument = HydratedDocument<MediaRecord>
export const Media = (mongoose.models.Media as Model<MediaRecord> | undefined)
  ?? mongoose.model<MediaRecord>('Media', schema)
