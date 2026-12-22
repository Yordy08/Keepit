import { createHash } from 'node:crypto'
import { stat, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Writable } from 'node:stream'
import exifr from 'exifr'
import sharp from 'sharp'

type OptimizationResult = {
  path: string
  format: string
  bytes: number
  status: 'unchanged' | 'optimized' | 'failed'
  bytesSaved: number
  reason?: string
}

const relevantExifTags = [
  'DateTimeOriginal',
  'CreateDate',
  'OffsetTimeOriginal',
  'Make',
  'Model',
  'Orientation',
  'GPSLatitude',
  'GPSLongitude'
]

async function pixelDigest(filePath: string) {
  const hash = createHash('sha256')
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      hash.update(chunk)
      callback()
    }
  })

  await pipeline(sharp(filePath).raw(), sink)
  return hash.digest('hex')
}

async function relevantExif(filePath: string) {
  const parsed = await exifr.parse(filePath, {
    exif: true,
    gps: true,
    pick: relevantExifTags,
    translateValues: false
  }) as Record<string, unknown> | undefined

  return parsed ?? {}
}

function sameRelevantExif(left: Record<string, unknown>, right: Record<string, unknown>) {
  return relevantExifTags.every((tag) => JSON.stringify(left[tag]) === JSON.stringify(right[tag]))
}

async function removeIfPresent(filePath: string) {
  await unlink(filePath).catch(() => undefined)
}

export async function optimizeMediaFile(
  sourcePath: string,
  format: string,
  originalBytes: number
): Promise<OptimizationResult> {
  const normalizedFormat = format.toLowerCase()
  if (!['png', 'webp'].includes(normalizedFormat)) {
    return {
      path: sourcePath,
      format: normalizedFormat,
      bytes: originalBytes,
      status: 'unchanged',
      bytesSaved: 0,
      reason: 'No se aplicó una recompresión potencialmente destructiva.'
    }
  }

  const outputPath = join(dirname(sourcePath), `${basename(sourcePath, extname(sourcePath))}.optimized.${normalizedFormat}`)
  try {
    const originalMetadata = await sharp(sourcePath).metadata()
    if (!originalMetadata.width || !originalMetadata.height || (originalMetadata.pages ?? 1) > 1) {
      return {
        path: sourcePath,
        format: normalizedFormat,
        bytes: originalBytes,
        status: 'unchanged',
        bytesSaved: 0,
        reason: 'No se optimizaron archivos animados o sin dimensiones verificables.'
      }
    }

    const originalExif = await relevantExif(sourcePath)
    const output = sharp(sourcePath).withMetadata()
    if (normalizedFormat === 'png') {
      output.png({ compressionLevel: 9, adaptiveFiltering: true })
    } else {
      output.webp({ lossless: true, effort: 6 })
    }
    await output.toFile(outputPath)

    const [optimizedInfo, outputStats, beforePixels, afterPixels, outputExif] = await Promise.all([
      sharp(outputPath).metadata(),
      stat(outputPath),
      pixelDigest(sourcePath),
      pixelDigest(outputPath),
      relevantExif(outputPath)
    ])
    const sameDimensions = optimizedInfo.width === originalMetadata.width
      && optimizedInfo.height === originalMetadata.height
      && optimizedInfo.orientation === originalMetadata.orientation

    if (!sameDimensions || beforePixels !== afterPixels || !sameRelevantExif(originalExif, outputExif)) {
      await removeIfPresent(outputPath)
      return {
        path: sourcePath,
        format: normalizedFormat,
        bytes: originalBytes,
        status: 'failed',
        bytesSaved: 0,
        reason: 'No se pudo verificar la conservación exacta de píxeles, dimensiones y EXIF.'
      }
    }

    if (outputStats.size >= originalBytes) {
      await removeIfPresent(outputPath)
      return {
        path: sourcePath,
        format: normalizedFormat,
        bytes: originalBytes,
        status: 'unchanged',
        bytesSaved: 0,
        reason: 'La recompresión sin pérdida no redujo el tamaño.'
      }
    }

    return {
      path: outputPath,
      format: normalizedFormat,
      bytes: outputStats.size,
      status: 'optimized',
      bytesSaved: originalBytes - outputStats.size
    }
  } catch {
    await removeIfPresent(outputPath)
    return {
      path: sourcePath,
      format: normalizedFormat,
      bytes: originalBytes,
      status: 'failed',
      bytesSaved: 0,
      reason: 'La optimización no pudo verificarse; se conservará el original.'
    }
  }
}
