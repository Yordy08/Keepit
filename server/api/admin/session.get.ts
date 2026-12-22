import { adminAuthConfigured, requireAdmin } from '../../utils/admin-auth'

export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event)
  if (!adminAuthConfigured(config.sessionPassword)) {
    return { configured: false, authenticated: false }
  }
  try {
    requireAdmin(event, config.sessionPassword)
    return { configured: true, authenticated: true }
  } catch {
    return { configured: true, authenticated: false }
  }
})
