import { AdminUser } from '../../models/AdminUser'
import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { hashPassword, verifyPassword } from '../../utils/admin-password'

type ProfileUpdateBody = {
  currentPassword?: unknown
  username?: unknown
  newPassword?: unknown
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const userId = requireAdmin(event, config.sessionPassword)
  const body = await readBody<ProfileUpdateBody>(event)

  if (typeof body?.currentPassword !== 'string' || body.currentPassword.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Escribe tu contraseña actual para confirmar el cambio.' })
  }

  let username: string | undefined
  if (body.username !== undefined) {
    if (typeof body.username !== 'string') {
      throw createError({ statusCode: 400, statusMessage: 'El nombre de usuario no es válido.' })
    }
    username = body.username.trim().toLowerCase()
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      throw createError({ statusCode: 400, statusMessage: 'El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.' })
    }
  }

  let newPassword: string | undefined
  if (body.newPassword !== undefined) {
    if (typeof body.newPassword !== 'string') {
      throw createError({ statusCode: 400, statusMessage: 'La nueva contraseña no es válida.' })
    }
    if (body.newPassword.length > 0 && (body.newPassword.length < 12 || body.newPassword.length > 256)) {
      throw createError({ statusCode: 400, statusMessage: 'La nueva contraseña debe tener entre 12 y 256 caracteres.' })
    }
    if (body.newPassword.length > 0) newPassword = body.newPassword
  }

  if (!username && !newPassword) {
    throw createError({ statusCode: 400, statusMessage: 'Indica un usuario nuevo o una contraseña nueva.' })
  }

  await connectDatabase(config.mongodbUri)
  const user = await AdminUser.findById(userId).select('+passwordHash')
  if (!user || !await verifyPassword(body.currentPassword, user.passwordHash)) {
    throw createError({ statusCode: 401, statusMessage: 'La contraseña actual es incorrecta.' })
  }

  if (username && username === user.username && !newPassword) {
    throw createError({ statusCode: 400, statusMessage: 'No hay cambios para guardar.' })
  }

  if (username) user.username = username
  if (newPassword) user.passwordHash = await hashPassword(newPassword)

  try {
    await user.save()
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw createError({ statusCode: 409, statusMessage: 'Ese nombre de usuario ya está en uso.' })
    }
    throw error
  }

  return { username: user.username }
})
