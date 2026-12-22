import { stat } from 'node:fs/promises'
import { fileTypeFromTokenizer } from 'file-type'
import { fromFile } from 'strtok3'
import { createError } from 'h3'

const supportedTypes: Record<string, 'image' | 'video'> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
  'image/avif': 'image',
  'image/heic': 'image',
  'image/heif': 'image',
  'image/tiff': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
  'video/x-matroska': 'video',
  'video/x-msvideo': 'video',
  'video/3gpp': 'video',
  'video/x-m4v': 'video'
}

export async function validateMediaFile(filePath: string, maxFileBytes = 0) {
  const fileInfo = await stat(filePath)
  if (!fileInfo.isFile() || fileInfo.size === 0) {
    throw createError({ statusCode: 400, statusMessage: 'El archivo está vacío o no es válido.' })
  }
  if (maxFileBytes > 0 && fileInfo.size > maxFileBytes) {
    throw createError({ statusCode: 413, statusMessage: 'El archivo supera el límite configurado.' })
  }

  const tokenizer = await fromFile(filePath, { regularFileOnly: true })
  let detected
  try {
    detected = await fileTypeFromTokenizer(tokenizer)
  } finally {
    await tokenizer.close()
  }
  const mediaType = detected ? supportedTypes[detected.mime] : undefined
  if (!detected || !mediaType) {
    throw createError({ statusCode: 415, statusMessage: 'El contenido real del archivo no es un formato multimedia compatible.' })
  }

  return {
    bytes: fileInfo.size,
    mediaType,
    mimeType: detected.mime,
    format: detected.ext
  }
}
