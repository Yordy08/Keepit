import { ListObjectsV2Command } from '@aws-sdk/client-s3'
import { v2 as cloudinary } from 'cloudinary'
import { connectDatabase } from '../../utils/mongodb'
import { createR2Client, isR2Configured } from '../../utils/r2'
import { isCloudinaryConfigured } from '../../utils/cloudinary'
import { requireAdmin } from '../../utils/admin-auth'
import { StorageSettings } from '../../models/StorageSettings'

let cache: { at: number, data: unknown } | undefined
let previousErrors: string[] = []

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  if (cache && Date.now() - cache.at < 60_000) return cache.data

  const services: Record<string, unknown> = {}
  const errors: string[] = []
  if (isCloudinaryConfigured(config)) {
    try {
      cloudinary.config({
        cloud_name: config.cloudinaryCloudName, api_key: config.cloudinaryApiKey,
        api_secret: config.cloudinaryApiSecret, secure: true
      })
      const raw = await cloudinary.api.usage() as Record<string, any>
      const storage = raw.storage ?? {}
      const resources = raw.resources ?? {}
      services.cloudinary = {
        status: 'connected',
        plan: raw.plan ?? null,
        storageBytes: storage.usage ?? null,
        storageLimitBytes: storage.limit ?? null,
        resourceCount: resources.usage ?? null,
        imageCount: null,
        videoCount: null,
        bandwidthBytes: raw.bandwidth?.usage ?? null,
        transformations: raw.transformations?.usage ?? null,
        rawMetricsAvailable: true
      }
    } catch {
      errors.push('Cloudinary: no se pudieron consultar las métricas de uso.')
      services.cloudinary = { status: 'unavailable' }
    }
  } else services.cloudinary = { status: 'not-configured' }

  if (isR2Configured(config)) {
    const client = createR2Client(config)
    try {
      let continuationToken: string | undefined
      let objectCount = 0
      let storageBytes = 0
      do {
        const page = await client.send(new ListObjectsV2Command({
          Bucket: config.r2Bucket, ContinuationToken: continuationToken
        }))
        objectCount += page.KeyCount ?? 0
        storageBytes += (page.Contents ?? []).reduce((sum, item) => sum + (item.Size ?? 0), 0)
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (continuationToken)
      services.r2 = {
        status: 'connected', bucket: config.r2Bucket, storageBytes, objectCount,
        freeQuotaBytes: null, billableStorageBytes: null, readOperations: null, writeOperations: null
      }
    } catch {
      errors.push('Cloudflare R2: no se pudo enumerar el bucket.')
      services.r2 = { status: 'unavailable', bucket: config.r2Bucket }
    } finally {
      client.destroy()
    }
  } else services.r2 = { status: 'not-configured' }

  let settings
  try {
    await connectDatabase(config.mongodbUri)
    settings = await StorageSettings.findOneAndUpdate({}, { $setOnInsert: {} }, {
      upsert: true, new: true, setDefaultsOnInsert: true
    }).lean()
  } catch {
    errors.push('MongoDB: no se pudieron cargar las preferencias.')
  }
  previousErrors = errors
  const data = { services, settings: settings ?? null, checkedAt: new Date().toISOString(), errors, previousErrors }
  cache = { at: Date.now(), data }
  return data
})
