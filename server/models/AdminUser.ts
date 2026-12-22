import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose'

const schema = new Schema({
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  createdAt: { type: Date, default: Date.now }
}, { collection: 'admin_users' })

type AdminUserRecord = InferSchemaType<typeof schema>
export const AdminUser = (mongoose.models.AdminUser as Model<AdminUserRecord> | undefined)
  ?? mongoose.model<AdminUserRecord>('AdminUser', schema)
