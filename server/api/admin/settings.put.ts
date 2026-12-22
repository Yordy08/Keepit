import { connectDatabase } from '../../utils/mongodb'
import { requireAdmin } from '../../utils/admin-auth'
import { StorageSettings } from '../../models/StorageSettings'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  requireAdmin(event, config.sessionPassword)
  const body = await readBody(event)
  const warningPercent = Number(body?.warningPercent)
  const alertPercent = Number(body?.alertPercent)
  const criticalPercent = Number(body?.criticalPercent)
  const refreshMinutes = Number(body?.refreshMinutes)
  if (![warningPercent, alertPercent, criticalPercent].every(Number.isFinite)
    || !(warningPercent > 0 && warningPercent < alertPercent && alertPercent < criticalPercent && criticalPercent <= 100)
    || !Number.isInteger(refreshMinutes) || refreshMinutes < 5 || refreshMinutes > 1440
    || typeof body?.alertsEnabled !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'Configuración inválida: niveles crecientes, frecuencia entre 5 y 1440 minutos.' })
  }
  await connectDatabase(config.mongodbUri)
  const settings = await StorageSettings.findOneAndUpdate({}, {
    warningPercent, alertPercent, criticalPercent, refreshMinutes,
    alertsEnabled: body.alertsEnabled, updatedAt: new Date()
  }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean()
  return settings
})
