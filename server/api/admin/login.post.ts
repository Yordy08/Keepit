import { createAdminSession, adminAuthConfigured } from '../../utils/admin-auth'
import { verifyPassword } from '../../utils/admin-password'
import { AdminUser } from '../../models/AdminUser'
import { connectDatabase } from '../../utils/mongodb'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  if (!adminAuthConfigured(config.sessionPassword)) {
    throw createError({ statusCode: 503, statusMessage: 'Configura NUXT_SESSION_PASSWORD con al menos 32 caracteres' })
  }
  const body = await readBody<{ username?: string, password?: string }>(event)
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  if (!username || typeof body?.password !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Usuario y contraseña requeridos' })
  }
  await connectDatabase(config.mongodbUri)
  const user = await AdminUser.findOne({ username }).select('+passwordHash')
  if (!user || !await verifyPassword(body.password, user.passwordHash)) {
    throw createError({ statusCode: 401, statusMessage: 'Usuario o contraseña incorrectos' })
  }
  createAdminSession(event, config.sessionPassword, user.id)
  return { authenticated: true, username: user.username }
})
