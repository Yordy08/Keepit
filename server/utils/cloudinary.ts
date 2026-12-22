import { v2 as cloudinary } from 'cloudinary'

type CloudinaryConfig = {
  cloudinaryCloudName: string
  cloudinaryApiKey: string
  cloudinaryApiSecret: string
}

export function isCloudinaryConfigured(config: CloudinaryConfig) {
  return Boolean(
    config.cloudinaryCloudName
    && config.cloudinaryApiKey
    && config.cloudinaryApiSecret
  )
}

export function isCloudinaryUnauthorized(error: unknown) {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const nestedError = 'error' in error ? error.error : undefined
  return typeof nestedError === 'object'
    && nestedError !== null
    && 'http_code' in nestedError
    && nestedError.http_code === 401
}

export async function checkCloudinary(config: CloudinaryConfig) {
  cloudinary.config({
    cloud_name: config.cloudinaryCloudName,
    api_key: config.cloudinaryApiKey,
    api_secret: config.cloudinaryApiSecret,
    secure: true
  })

  await cloudinary.api.ping()
}
