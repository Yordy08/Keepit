import mongoose from 'mongoose'

declare global {
  var __keepitMongoose: Promise<typeof mongoose> | undefined
}

export async function connectDatabase(uri: string) {
  if (mongoose.connection.readyState === 1) {
    return mongoose
  }

  if (globalThis.__keepitMongoose) {
    return globalThis.__keepitMongoose
  }

  const connection = mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000
  }).then(() => mongoose).catch((error: unknown) => {
    if (globalThis.__keepitMongoose === connection) {
      globalThis.__keepitMongoose = undefined
    }
    throw error
  })

  globalThis.__keepitMongoose = connection
  return connection
}
