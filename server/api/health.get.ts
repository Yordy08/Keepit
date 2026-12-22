export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  const checks = await Promise.all([
    (async () => {
      if (!config.mongodbUri) return 'not-configured'
      try {
        await connectDatabase(config.mongodbUri)
        return 'connected'
      } catch {
        console.error('MongoDB health check failed')
        return 'unavailable'
      }
    })(),
    (async () => {
      if (!isCloudinaryConfigured(config)) return 'not-configured'
      try {
        await checkCloudinary(config)
        return 'connected'
      } catch (error) {
        if (isCloudinaryUnauthorized(error)) {
          return 'unauthorized'
        }
        console.error('Cloudinary health check failed')
        return 'unavailable'
      }
    })(),
    (async () => {
      if (!isR2Configured(config)) return 'not-configured'
      try {
        await checkR2(config)
        return 'connected'
      } catch {
        console.error('Cloudflare R2 health check failed')
        return 'unavailable'
      }
    })()
  ])

  const [database, cloudinary, r2] = checks
  const status = checks.every((check) => check === 'connected') ? 'ok' : 'degraded'

  if (status !== 'ok') {
    setResponseStatus(event, 503)
  }

  return { status, services: { database, cloudinary, r2 } }
})
