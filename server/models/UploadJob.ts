import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose'

const dimensionsSchema = new Schema({
  width: { type: Number, min: 0 },
  height: { type: Number, min: 0 }
}, { _id: false })

const providerResourceSchema = new Schema({
  publicId: { type: String },
  secureUrl: { type: String },
  resourceType: { type: String, enum: ['image', 'video', 'raw'] },
  format: { type: String },
  bytes: { type: Number, min: 0 },
  dimensions: { type: dimensionsSchema, default: undefined },
  durationSeconds: { type: Number, min: 0 }
}, { _id: false })

const r2ResourceSchema = new Schema({
  bucket: { type: String },
  objectKey: { type: String },
  bytes: { type: Number, min: 0 },
  checksumSha256: { type: String, match: /^[a-f0-9]{64}$/i },
  verifiedAt: { type: Date }
}, { _id: false })

const activeStatuses = [
  'receiving',
  'validating',
  'optimizing',
  'uploading-cloudinary',
  'uploading-r2',
  'verifying-backup',
  'registering-media'
] as const

const schema = new Schema({
  idempotencyKey: { type: String, required: true, unique: true, maxlength: 128 },
  status: {
    type: String,
    enum: [
      'pending',
      ...activeStatuses,
      'retrying',
      'duplicate',
      'completed',
      'failed',
      'cancelled'
    ],
    default: 'pending',
    required: true
  },
  resumeStatus: { type: String, enum: activeStatuses },
  originalName: { type: String, maxlength: 255 },
  album: { type: Schema.Types.ObjectId, ref: 'Album', default: null },
  directUpload: { type: Boolean, default: false },
  clientOptimized: { type: Boolean, default: false },
  clientMetadata: { type: Schema.Types.Mixed, default: undefined },
  mimeType: { type: String },
  mediaType: { type: String, enum: ['image', 'video'] },
  format: { type: String },
  originalSize: { type: Number, min: 0 },
  masterSize: { type: Number, min: 0 },
  originalSha256: { type: String, match: /^[a-f0-9]{64}$/i },
  masterSha256: { type: String, match: /^[a-f0-9]{64}$/i },
  stagingPath: { type: String },
  masterPath: { type: String },
  stageProgress: { type: Number, min: 0, max: 100, default: 0 },
  allowDuplicates: { type: Boolean, default: false },
  duplicateMediaIds: [{ type: Schema.Types.ObjectId, ref: 'Media' }],
  retryable: { type: Boolean, default: false },
  capturedAt: { type: Date },
  dimensions: { type: dimensionsSchema, default: undefined },
  durationSeconds: { type: Number, min: 0 },
  metadata: {
    original: { type: Schema.Types.Mixed, default: {} },
    corrected: { type: Schema.Types.Mixed, default: {} }
  },
  optimization: {
    status: { type: String, enum: ['unchanged', 'optimized', 'failed'], default: 'unchanged' },
    format: { type: String },
    bytesSaved: { type: Number, min: 0, default: 0 }
  },
  cloudinary: { type: providerResourceSchema, default: undefined },
  r2: { type: r2ResourceSchema, default: undefined },
  mediaId: { type: Schema.Types.ObjectId, ref: 'Media' },
  attempts: { type: Number, min: 0, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  leaseOwner: { type: String },
  leaseUntil: { type: Date },
  cancelRequested: { type: Boolean, default: false },
  lastErrorCode: { type: String },
  lastErrorMessage: { type: String }
}, {
  collection: 'upload_jobs',
  timestamps: true
})

schema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 })
schema.index({ status: 1, leaseUntil: 1 })
schema.index({ originalSha256: 1 })
schema.index({ mediaId: 1 }, { sparse: true })

type UploadJobRecord = InferSchemaType<typeof schema>
export const UploadJob = (mongoose.models.UploadJob as Model<UploadJobRecord> | undefined)
  ?? mongoose.model<UploadJobRecord>('UploadJob', schema)
