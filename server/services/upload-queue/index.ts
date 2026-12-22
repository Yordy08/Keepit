import { Media } from '../../models/Media'
import { UploadJob } from '../../models/UploadJob'

export async function createOrGetUploadJob(input: {
  idempotencyKey: string
  originalName: string
  originalSize: number
  albumId?: string
  directUpload?: boolean
  clientOptimized?: boolean
  mediaType?: 'image' | 'video'
  clientMetadata?: Record<string, unknown>
}) {
  try {
    return await UploadJob.findOneAndUpdate(
      { idempotencyKey: input.idempotencyKey },
      {
        $setOnInsert: {
          idempotencyKey: input.idempotencyKey,
          originalName: input.originalName,
          originalSize: input.originalSize,
          album: input.albumId || undefined,
          directUpload: input.directUpload ?? false,
          clientOptimized: input.clientOptimized ?? false,
          mediaType: input.mediaType,
          clientMetadata: input.clientMetadata,
          status: 'receiving',
          nextAttemptAt: new Date()
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
  } catch (error: unknown) {
    if (!isDuplicateKeyError(error)) throw error

    const existing = await UploadJob.findOne({ idempotencyKey: input.idempotencyKey })
    if (!existing) throw error
    return existing
  }
}

export async function findDuplicateMedia(originalSha256: string) {
  if (!/^[a-f0-9]{64}$/i.test(originalSha256)) {
    throw new TypeError('A valid SHA-256 hash is required.')
  }

  return Media.find({ originalSha256 })
    .select('_id originalName mediaType uploadedAt backupStatus')
    .sort({ uploadedAt: -1 })
    .limit(10)
    .lean()
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 11000
}
