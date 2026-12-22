import { CopyObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { v2 as cloudinary } from 'cloudinary'
import type { MediaDocument } from '../models/Media'
import { UploadJob } from '../models/UploadJob'
import { createR2Client } from '../utils/r2'

type Config = {
  cloudinaryCloudName: string
  cloudinaryApiKey: string
  cloudinaryApiSecret: string
  r2AccountId: string
  r2AccessKeyId: string
  r2SecretAccessKey: string
  r2Bucket: string
  r2Endpoint: string
}

function configureCloudinary(config: Config) {
  cloudinary.config({
    cloud_name: config.cloudinaryCloudName,
    api_key: config.cloudinaryApiKey,
    api_secret: config.cloudinaryApiSecret,
    secure: true
  })
}

async function moveR2Object(config: Config, source: string, destination: string) {
  const client = createR2Client(config)
  let copied = false
  try {
    await client.send(new CopyObjectCommand({
      Bucket: config.r2Bucket,
      CopySource: `${config.r2Bucket}/${source.split('/').map(encodeURIComponent).join('/')}`,
      Key: destination,
      MetadataDirective: 'COPY'
    }))
    copied = true
    await client.send(new DeleteObjectCommand({ Bucket: config.r2Bucket, Key: source }))
  } catch (error) {
    if (copied) {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: config.r2Bucket, Key: destination }))
      } catch { /* retain the original failure */ }
    }
    throw error
  } finally {
    client.destroy()
  }
}

export async function moveMediaToTrash(media: MediaDocument, config: Config) {
  if (media.trash) throw createError({ statusCode: 409, statusMessage: 'El recuerdo ya está en la papelera.' })
  configureCloudinary(config)
  const oldPublicId = media.cloudinary.publicId
  const oldObjectKey = media.r2?.objectKey
  const newPublicId = `keepit/trash/${media._id}/${oldPublicId.split('/').pop()}`
  const newObjectKey = oldObjectKey ? `trash/${media._id}/${oldObjectKey.split('/').pop()}` : undefined
  let cloudinaryMoved = false
  let r2Moved = false

  try {
    const moved = await cloudinary.uploader.rename(oldPublicId, newPublicId, {
      resource_type: media.cloudinary.resourceType,
      type: 'upload',
      overwrite: false
    })
    cloudinaryMoved = true

    if (oldObjectKey && newObjectKey && media.r2) {
      await moveR2Object(config, oldObjectKey, newObjectKey)
      r2Moved = true
    }

    media.trash = {
      deletedAt: new Date(),
      cloudinaryPublicId: oldPublicId,
      r2ObjectKey: oldObjectKey
    }
    media.cloudinary.publicId = moved.public_id
    media.cloudinary.secureUrl = moved.secure_url
    if (media.r2 && newObjectKey) media.r2.objectKey = newObjectKey
    await media.save()
  } catch (error) {
    if (r2Moved && oldObjectKey && newObjectKey) {
      try { await moveR2Object(config, newObjectKey, oldObjectKey) } catch { /* retain original failure */ }
    }
    if (cloudinaryMoved) {
      try {
        await cloudinary.uploader.rename(newPublicId, oldPublicId, {
          resource_type: media.cloudinary.resourceType,
          type: 'upload',
          overwrite: false
        })
      } catch { /* retain original failure */ }
    }
    throw error
  }
}

export async function restoreMediaFromTrash(media: MediaDocument, config: Config) {
  const trash = media.trash
  if (!trash) throw createError({ statusCode: 409, statusMessage: 'El recuerdo no está en la papelera.' })
  configureCloudinary(config)
  const trashPublicId = media.cloudinary.publicId
  const trashObjectKey = media.r2?.objectKey
  const originalPublicId = trash.cloudinaryPublicId
  const originalObjectKey = trash.r2ObjectKey
  let cloudinaryMoved = false
  let r2Moved = false

  try {
    const moved = await cloudinary.uploader.rename(trashPublicId, originalPublicId, {
      resource_type: media.cloudinary.resourceType,
      type: 'upload',
      overwrite: false
    })
    cloudinaryMoved = true
    if (trashObjectKey && originalObjectKey && media.r2) {
      await moveR2Object(config, trashObjectKey, originalObjectKey)
      r2Moved = true
    }

    media.cloudinary.publicId = moved.public_id
    media.cloudinary.secureUrl = moved.secure_url
    if (media.r2 && originalObjectKey) media.r2.objectKey = originalObjectKey
    media.trash = undefined
    await media.save()
  } catch (error) {
    if (r2Moved && trashObjectKey && originalObjectKey) {
      try { await moveR2Object(config, originalObjectKey, trashObjectKey) } catch { /* retain original failure */ }
    }
    if (cloudinaryMoved) {
      try {
        await cloudinary.uploader.rename(originalPublicId, trashPublicId, {
          resource_type: media.cloudinary.resourceType,
          type: 'upload',
          overwrite: false
        })
      } catch { /* retain original failure */ }
    }
    throw error
  }
}

export async function permanentlyDeleteMedia(media: MediaDocument, config: Config) {
  if (!media.trash) {
    throw createError({ statusCode: 409, statusMessage: 'El recuerdo debe estar en la papelera para eliminarlo definitivamente.' })
  }

  configureCloudinary(config)
  const cloudinaryResult = await cloudinary.uploader.destroy(media.cloudinary.publicId, {
    resource_type: media.cloudinary.resourceType,
    type: 'upload',
    invalidate: true
  })
  if (cloudinaryResult.result !== 'ok' && cloudinaryResult.result !== 'not found') {
    throw createError({ statusCode: 502, statusMessage: 'Cloudinary no confirmó la eliminación del archivo.' })
  }

  if (media.r2?.objectKey) {
    const client = createR2Client(config)
    try {
      await client.send(new DeleteObjectCommand({
        Bucket: media.r2.bucket || config.r2Bucket,
        Key: media.r2.objectKey
      }))
    } finally {
      client.destroy()
    }
  }

  const mediaId = media._id
  await UploadJob.updateMany(
    { duplicateMediaIds: mediaId },
    { $pull: { duplicateMediaIds: mediaId } }
  )
  await UploadJob.updateMany(
    { mediaId },
    { $unset: { mediaId: '' } }
  )
  await UploadJob.deleteOne({ _id: media.uploadJobId })
  await media.deleteOne()
}
