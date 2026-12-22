import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'

type R2Config = {
  r2AccountId: string
  r2AccessKeyId: string
  r2SecretAccessKey: string
  r2Bucket: string
  r2Endpoint: string
}

export function isR2Configured(config: R2Config) {
  return Boolean(
    config.r2AccountId
    && config.r2AccessKeyId
    && config.r2SecretAccessKey
    && config.r2Bucket
  )
}

export function createR2Client(config: R2Config) {
  const endpoint = config.r2Endpoint || `https://${config.r2AccountId}.r2.cloudflarestorage.com`

  return new S3Client({
    region: 'auto',
    endpoint,
    credentials: {
      accessKeyId: config.r2AccessKeyId,
      secretAccessKey: config.r2SecretAccessKey
    }
  })
}

export async function checkR2(config: R2Config) {
  const client = createR2Client(config)
  try {
    await client.send(new HeadBucketCommand({ Bucket: config.r2Bucket }))
  } finally {
    client.destroy()
  }
}
