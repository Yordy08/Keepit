import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose'

const schema = new Schema({
  warningPercent: { type: Number, default: 70, min: 1, max: 99 },
  alertPercent: { type: Number, default: 85, min: 1, max: 99 },
  criticalPercent: { type: Number, default: 95, min: 1, max: 100 },
  refreshMinutes: { type: Number, default: 30, min: 5, max: 1440 },
  alertsEnabled: { type: Boolean, default: true },
  updatedAt: { type: Date, default: Date.now }
}, { collection: 'storage_settings' })

type StorageSettingsRecord = InferSchemaType<typeof schema>
export const StorageSettings = (mongoose.models.StorageSettings as Model<StorageSettingsRecord> | undefined)
  ?? mongoose.model<StorageSettingsRecord>('StorageSettings', schema)
