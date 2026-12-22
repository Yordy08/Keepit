import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import exifr from 'exifr'
import sharp, { type Metadata } from 'sharp'

const execFileAsync = promisify(execFile)
const exifTags = [
  'DateTimeOriginal',
  'CreateDate',
  'OffsetTimeOriginal',
  'Make',
  'Model',
  'Orientation',
  'GPSLatitude',
  'GPSLongitude'
]

type MetadataResult = {
  status: 'complete' | 'partial' | 'unavailable'
  capturedAt?: Date
  dimensions?: { width: number, height: number }
  durationSeconds?: number
  metadata: Record<string, unknown>
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

export function parseExifCaptureDate(value: unknown, offset?: unknown) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : new Date(value.getTime())
  }
  if (typeof value !== 'string') return undefined
  const match = value.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/)
  if (!match) {
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return undefined
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
  }

  const [, yearText = '', monthText = '', dayText = '', hourText = '', minuteText = '', secondText = '', fraction = ''] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const second = Number(secondText)
  if (![year, month, day, hour, minute, second].every(Number.isFinite)
    || month < 1 || month > 12 || day < 1 || day > 31
    || hour > 23 || minute > 59 || second > 59) {
    return undefined
  }
  const milliseconds = Number(`0.${fraction}`) * 1000
  let parsed: Date
  if (typeof offset === 'string' && /^[+-]\d{2}:\d{2}$/.test(offset)) {
    const iso = `${yearText}-${monthText}-${dayText}T${hourText}:${minuteText}:${secondText}${fraction ? `.${fraction}` : ''}${offset}`
    parsed = new Date(iso)
  } else {
    parsed = new Date(year, month - 1, day, hour, minute, second, milliseconds)
    if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1
      || parsed.getDate() !== day || parsed.getHours() !== hour
      || parsed.getMinutes() !== minute || parsed.getSeconds() !== second) {
      return undefined
    }
  }
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

function quickTimeLocation(value: unknown) {
  if (typeof value !== 'string') return undefined
  const match = value.match(/([+-]\d{1,2}\.\d+)([+-]\d{1,3}\.\d+)/)
  if (!match) return undefined
  return { latitude: Number(match[1]), longitude: Number(match[2]) }
}

function frameRate(value: unknown) {
  if (typeof value !== 'string') return undefined
  const [numerator = Number.NaN, denominator = Number.NaN] = value.split('/').map(Number)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return undefined
  return numerator / denominator
}

async function imageMetadata(filePath: string): Promise<MetadataResult> {
  let image: Metadata
  try {
    image = await sharp(filePath).metadata()
  } catch {
    return { status: 'unavailable', metadata: {} }
  }

  let exif: Record<string, unknown> = {}
  let exifReadStatus: 'read' | 'missing' | 'unreadable' = 'missing'
  if (image.exif) {
    const header = image.exif.subarray(0, 6).toString('ascii')
    const tiffData = header === 'Exif\u0000\u0000' ? image.exif.subarray(6) : image.exif
    try {
      exif = record(await exifr.parse(tiffData, {
        exif: true,
        gps: true,
        pick: exifTags,
        translateValues: false
      }))
      exifReadStatus = 'read'
    } catch {
      exifReadStatus = 'unreadable'
    }
  }

  const originalCaptureDate = exif.DateTimeOriginal ?? exif.CreateDate
  const capturedAt = parseExifCaptureDate(originalCaptureDate, exif.OffsetTimeOriginal)
  const gps = typeof exif.GPSLatitude === 'number' && typeof exif.GPSLongitude === 'number'
    ? { latitude: exif.GPSLatitude, longitude: exif.GPSLongitude }
    : undefined
  const metadata: Record<string, unknown> = {
    format: image.format,
    exifReadStatus,
    orientation: exif.Orientation ?? image.orientation,
    make: exif.Make,
    model: exif.Model,
    captureDateText: originalCaptureDate instanceof Date ? originalCaptureDate.toISOString() : originalCaptureDate,
    timezoneOffset: exif.OffsetTimeOriginal,
    gps
  }
  const hasExif = Object.values(exif).some(value => value !== undefined)

  return {
    status: hasExif ? 'complete' : 'partial',
    capturedAt,
    dimensions: image.width && image.height ? { width: image.width, height: image.height } : undefined,
    metadata
  }
}

async function videoMetadata(filePath: string, ffprobePath: string): Promise<MetadataResult> {
  let probe: Record<string, unknown>
  try {
    const { stdout } = await execFileAsync(ffprobePath || 'ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration,format_name:format_tags=creation_time,location:stream=codec_type,codec_name,width,height,avg_frame_rate,bit_rate,channels,sample_rate',
      '-of', 'json',
      filePath
    ], { timeout: 20_000, maxBuffer: 1_000_000, windowsHide: true })
    probe = JSON.parse(stdout) as Record<string, unknown>
  } catch (error: unknown) {
    const missingBinary = typeof error === 'object' && error !== null
      && 'code' in error && error.code === 'ENOENT'
    return {
      status: 'unavailable',
      metadata: { extraction: missingBinary ? 'ffprobe-not-installed' : 'video-metadata-unavailable' }
    }
  }

  const streams = Array.isArray(probe.streams) ? probe.streams.map(record) : []
  const format = record(probe.format)
  const tags = record(format.tags)
  const video = streams.find(stream => stream.codec_type === 'video')
  const audio = streams.find(stream => stream.codec_type === 'audio')
  const captureText = tags.creation_time
  const capturedAt = typeof captureText === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(captureText)
    ? new Date(captureText)
    : undefined
  const duration = Number(format.duration ?? video?.duration)
  const location = quickTimeLocation(tags.location)
  const metadata: Record<string, unknown> = {
    format: format.format_name,
    videoCodec: video?.codec_name,
    audioCodec: audio?.codec_name,
    frameRate: frameRate(video?.avg_frame_rate),
    bitrate: video?.bit_rate ? Number(video.bit_rate) : undefined,
    audioChannels: audio?.channels,
    audioSampleRate: audio?.sample_rate,
    captureDateText: captureText,
    gps: location
  }
  const hasDetails = Boolean(video?.codec_name || tags.creation_time || location)

  return {
    status: hasDetails ? 'complete' : 'partial',
    capturedAt: capturedAt && !Number.isNaN(capturedAt.getTime()) ? capturedAt : undefined,
    dimensions: typeof video?.width === 'number' && typeof video.height === 'number'
      ? { width: video.width, height: video.height }
      : undefined,
    durationSeconds: Number.isFinite(duration) ? duration : undefined,
    metadata
  }
}

export async function extractMediaMetadata(
  filePath: string,
  mediaType: 'image' | 'video',
  ffprobePath = ''
) {
  return mediaType === 'image'
    ? imageMetadata(filePath)
    : videoMetadata(filePath, ffprobePath)
}
