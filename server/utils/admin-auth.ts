import { createHmac, timingSafeEqual } from 'node:crypto'
import { createError, getCookie, setCookie } from 'h3'

const cookieName = 'keepit_admin'
const maxAge = 60 * 60 * 12

function signature(payload: string, secret: string) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function createAdminSession(event: Parameters<typeof setCookie>[0], secret: string, userId: string) {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Date.now() + maxAge * 1000 })).toString('base64url')
  setCookie(event, cookieName, `${payload}.${signature(payload, secret)}`, {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
    path: '/', maxAge
  })
}

export function clearAdminSession(event: Parameters<typeof setCookie>[0]) {
  setCookie(event, cookieName, '', { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 0 })
}

export function requireAdmin(event: Parameters<typeof getCookie>[0], secret: string) {
  const value = getCookie(event, cookieName)
  if (!value || !secret) throw createError({ statusCode: 401, statusMessage: 'Se requiere acceso de administración' })
  const [payload, supplied] = value.split('.')
  if (!payload || !supplied) throw createError({ statusCode: 401, statusMessage: 'Sesión inválida' })
  const expected = signature(payload, secret)
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw createError({ statusCode: 401, statusMessage: 'Sesión inválida' })
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (typeof session.sub !== 'string' || session.exp < Date.now()) throw new Error()
    return session.sub as string
  } catch {
    throw createError({ statusCode: 401, statusMessage: 'Sesión expirada' })
  }
}

export function adminAuthConfigured(secret: string) {
  return Boolean(secret && secret.length >= 32)
}
