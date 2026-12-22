import { AdminUser } from '../../models/AdminUser'
import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const userId = requireAdmin(event, config.sessionPassword)
  await connectDatabase(config.mongodbUri)

  const user = await AdminUser.findById(userId).select('username').lean()
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'No se encontró la cuenta de administración.' })
  }

  return { username: user.username }
})
