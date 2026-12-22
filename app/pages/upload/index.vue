<script setup lang="ts">
import compressionWorkerLibraryUrl from 'browser-image-compression/dist/browser-image-compression.js?url'

definePageMeta({ middleware: 'admin' })

type MediaKind = 'image' | 'video'
type PreparationStatus = 'analyzing' | 'extracting' | 'compressing' | 'verifying' | 'ready' | 'over-limit' | 'error'
type SelectedFile = {
  id: string
  file: File
  originalFile: File
  kind: MediaKind
  previewUrl: string | null
  idempotencyKey: string
  jobId?: string
  status: PreparationStatus | 'uploading' | 'completed' | 'duplicate' | 'failed'
  progress: number
  originalWidth?: number
  originalHeight?: number
  preparedSize?: number
  clientOptimized?: boolean
  savedBytes?: number
  reductionPercent?: number
  clientMetadata?: Record<string, unknown>
  route?: 'server' | 'direct'
  message?: string
  duplicateCount?: number
}

const TARGET_IMAGE_BYTES = 4_000_000
const MAX_DIRECT_BYTES = 100_000_000
const selectedFiles = ref<SelectedFile[]>([])
const route = useRoute()
const albumId = computed(() => typeof route.query.albumId === 'string' ? route.query.albumId : '')
const albumName = ref('')
const albumLoading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const selectionError = ref('')
const uploading = ref(false)
const processingCount = ref(0)
let preparationQueue: SelectedFile[] = []
let preparationQueueRunning = false
const activeCompression = computed(() => selectedFiles.value.find(item => item.status === 'compressing'))

const imageCount = computed(() => selectedFiles.value.filter(item => item.kind === 'image').length)
const videoCount = computed(() => selectedFiles.value.filter(item => item.kind === 'video').length)
const totalSize = computed(() => selectedFiles.value.reduce((total, item) => total + item.originalFile.size, 0))
const processingFiles = computed(() => selectedFiles.value.some(item =>
  ['analyzing', 'extracting', 'compressing', 'verifying'].includes(item.status)
))
const readyToSave = computed(() => selectedFiles.value.length > 0
  && selectedFiles.value.every(item => item.status === 'ready' || item.status === 'completed' || item.status === 'duplicate'))

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function mediaKind(file: File): MediaKind | null {
  const mimeType = file.type.toLowerCase()
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.startsWith('video/')) return 'video'

  const extension = file.name.split('.').pop()?.toLowerCase()
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif', 'tif', 'tiff'].includes(extension ?? '')) {
    return 'image'
  }
  if (['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', '3gp'].includes(extension ?? '')) {
    return 'video'
  }
  return null
}

function addFiles(files: FileList | null) {
  selectionError.value = ''
  if (!files) return

  const rejected: string[] = []
  const additions: SelectedFile[] = []

  for (const file of Array.from(files)) {
    const kind = mediaKind(file)
    if (!kind) {
      rejected.push(file.name)
      continue
    }

    const extension = file.name.split('.').pop()?.toLowerCase()
    const canPreview = !(kind === 'image' && ['heic', 'heif', 'tif', 'tiff'].includes(extension ?? ''))
    const item: SelectedFile = {
      id: crypto.randomUUID(),
      file,
      originalFile: file,
      kind,
      previewUrl: canPreview ? URL.createObjectURL(file) : null,
      idempotencyKey: crypto.randomUUID(),
      status: 'analyzing',
      progress: 0,
      preparedSize: file.size
    }
    additions.push(item)
  }

  selectedFiles.value.push(...additions)
  void prepareQueue(additions)
  if (rejected.length) {
    selectionError.value = `${rejected.length} archivo(s) no parecen ser imágenes o videos compatibles.`
  }
}

function handleFileInput(event: Event) {
  const input = event.target as HTMLInputElement
  addFiles(input.files)
  input.value = ''
}

function handleDrop(event: DragEvent) {
  dragging.value = false
  addFiles(event.dataTransfer?.files ?? null)
}

function removeFile(id: string) {
  const item = selectedFiles.value.find(file => file.id === id)
  if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl)
  selectedFiles.value = selectedFiles.value.filter(file => file.id !== id)
}

function clearSelection() {
  for (const item of selectedFiles.value) {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
  }
  selectedFiles.value = []
  selectionError.value = ''
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = bytes / 1024
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex++
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`
}

function uploadFile(item: SelectedFile) {
  return new Promise<{ status: string, duplicates?: unknown[] }>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', `/api/upload/jobs/${encodeURIComponent(item.jobId!)}`)
    request.withCredentials = true
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) item.progress = Math.round(event.loaded / event.total * 100)
    }
    request.onload = () => {
      if (request.status === 413) {
        reject(new Error('Vercel rechazó el archivo porque supera el límite de carga de esta función. En el plan Hobby el límite predeterminado es 4,5 MB por archivo.'))
        return
      }
      let response: { status?: string, duplicates?: unknown[], statusMessage?: string }
      try {
        response = JSON.parse(request.responseText)
      } catch {
        reject(new Error('El servidor devolvió una respuesta no válida.'))
        return
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(response.statusMessage || 'No se pudo completar la subida.'))
        return
      }
      resolve({ status: response.status ?? 'completed', duplicates: response.duplicates })
    }
    request.onerror = () => reject(new Error('No se pudo conectar con el servidor.'))
    request.onabort = () => reject(new Error('La subida fue cancelada.'))
    request.send(item.file)
  })
}

function uploadDirectToCloudinary(item: SelectedFile, signature: {
  cloudName: string
  apiKey: string
  timestamp: number
  folder: string
  publicId: string
  allowedFormats: string
  resourceType: 'image' | 'video'
  signature: string
}) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData()
    form.append('file', item.file)
    form.append('api_key', signature.apiKey)
    form.append('timestamp', String(signature.timestamp))
    form.append('folder', signature.folder)
    form.append('public_id', signature.publicId)
    form.append('allowed_formats', signature.allowedFormats)
    form.append('signature', signature.signature)
    const request = new XMLHttpRequest()
    request.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/${signature.resourceType}/upload`)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) item.progress = Math.round(event.loaded / event.total * 100)
    }
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        reject(new Error('Cloudinary no pudo recibir el archivo. Comprueba la configuración del proveedor e inténtalo de nuevo.'))
        return
      }
      resolve()
    }
    request.onerror = () => reject(new Error('Se interrumpió la conexión con Cloudinary. Puedes reintentar sin volver a comprimir.'))
    request.onabort = () => reject(new Error('La carga directa fue cancelada.'))
    request.send(form)
  })
}

async function startUpload(item: SelectedFile) {
  item.status = 'uploading'
  item.progress = 0
  item.message = undefined
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let polling = false
  try {
    if (!item.jobId) {
      const job = await $fetch<{ jobId: string, status: string }>('/api/upload/jobs', {
        method: 'POST',
        body: {
          idempotencyKey: item.idempotencyKey,
          name: item.file.name,
          size: item.file.size,
          directUpload: item.route === 'direct',
          clientOptimized: item.clientOptimized === true,
          mediaType: item.kind,
          clientMetadata: item.clientMetadata,
          ...(albumId.value ? { albumId: albumId.value } : {})
        }
      })
      item.jobId = job.jobId
      if (job.status === 'completed') {
        item.status = 'completed'
        item.progress = 100
        return
      }
      if (job.status === 'duplicate') {
        item.status = 'duplicate'
        item.message = 'Este archivo ya está guardado.'
        return
      }
    }
    pollTimer = setInterval(async () => {
      if (!item.jobId || polling) return
      polling = true
      try {
        const state = await $fetch<{ status: string }>(`/api/upload/jobs/${encodeURIComponent(item.jobId)}`)
        const labels: Record<string, string> = {
          validating: 'Validando el archivo…',
          optimizing: 'Verificando y preparando el archivo…',
          'uploading-cloudinary': 'Subiendo a Cloudinary…',
          'uploading-r2': 'Creando respaldo en Cloudflare R2…',
          'verifying-backup': 'Verificando integridad del respaldo…',
          'registering-media': 'Guardando información en MongoDB…'
        }
        if (labels[state.status]) item.message = labels[state.status]
      } catch {
        // The upload request remains authoritative; status polling is best-effort.
      } finally {
        polling = false
      }
    }, 900)
    if (item.route === 'direct') {
      item.message = 'Solicitando autorización de carga segura…'
      const signature = await $fetch<{
        cloudName: string
        apiKey: string
        timestamp: number
        folder: string
        publicId: string
        allowedFormats: string
        resourceType: 'image' | 'video'
        signature: string
      }>(`/api/upload/jobs/${encodeURIComponent(item.jobId!)}/direct-signature`, { method: 'POST' })
      item.message = 'Subiendo a Cloudinary…'
      await uploadDirectToCloudinary(item, signature)
      item.message = 'Creando respaldo en Cloudflare R2…'
      const result = await $fetch<{ status: string, duplicates?: unknown[] }>(
        `/api/upload/jobs/${encodeURIComponent(item.jobId!)}/direct-complete`,
        { method: 'POST' }
      )
      if (result.status === 'duplicate') {
        item.status = 'duplicate'
        item.duplicateCount = result.duplicates?.length ?? 0
        item.message = 'Ya existe un archivo con el mismo contenido.'
        return
      }
    } else {
      const result = await uploadFile(item)
      if (result.status === 'duplicate') {
        item.status = 'duplicate'
        item.duplicateCount = result.duplicates?.length ?? 0
        item.message = 'Ya existe un archivo con el mismo contenido.'
        return
      }
    }
    item.status = 'completed'
    item.progress = 100
  } catch (error: unknown) {
    item.status = 'failed'
    item.message = error instanceof Error ? error.message : 'La subida no pudo completarse.'
  } finally {
    if (pollTimer) clearInterval(pollTimer)
  }
}

async function saveSelectedFiles() {
  if (uploading.value) return
  uploading.value = true
  for (const item of selectedFiles.value) {
    if (item.status === 'completed' || item.status === 'duplicate') continue
    await startUpload(item)
  }
  uploading.value = false
}

async function saveDuplicate(item: SelectedFile) {
  if (!item.jobId || uploading.value) return
  uploading.value = true
  try {
    await $fetch(`/api/upload/jobs/${encodeURIComponent(item.jobId)}/allow-duplicates`, { method: 'POST' })
    item.status = 'ready'
    await startUpload(item)
  } catch (error: unknown) {
    item.message = error instanceof Error ? error.message : 'No se pudo autorizar el duplicado.'
  } finally {
    uploading.value = false
  }
}

async function readImageMetadata(file: File) {
  let width: number | undefined
  let height: number | undefined
  try {
    const bitmap = await createImageBitmap(file)
    width = bitmap.width
    height = bitmap.height
    bitmap.close()
  } catch {
    // Unsupported formats such as HEIC remain eligible for direct upload.
  }
  let tags: Record<string, unknown> = {}
  try {
    const { default: exifr } = await import('exifr')
    const parsed = await withTimeout(
      exifr.parse(file, { gps: true, exif: true, translateValues: false }),
      12_000,
      'La lectura de metadatos tardó demasiado.'
    )
    if (parsed && typeof parsed === 'object') {
      const value = parsed as Record<string, unknown>
      const date = value.DateTimeOriginal ?? value.CreateDate
      const gps = typeof value.latitude === 'number' && typeof value.longitude === 'number'
        ? { latitude: value.latitude, longitude: value.longitude }
        : undefined
      tags = {
        format: file.type.split('/')[1] || file.name.split('.').pop()?.toLowerCase(),
        captureDateText: date instanceof Date ? date.toISOString() : date,
        timezoneOffset: value.OffsetTimeOriginal,
        orientation: value.Orientation,
        make: value.Make,
        model: value.Model,
        gps,
        width,
        height
      }
    }
  } catch {
    tags = { format: file.type.split('/')[1] || file.name.split('.').pop()?.toLowerCase(), width, height }
  }
  if (!Object.keys(tags).length) tags = { format: file.type.split('/')[1] || file.name.split('.').pop()?.toLowerCase(), width, height }
  return { width, height, tags }
}

async function prepareOne(item: SelectedFile) {
  item.status = 'analyzing'
  item.progress = 0
  try {
    if (item.kind === 'video') {
      item.clientMetadata = { format: item.originalFile.type.split('/')[1], width: undefined, height: undefined }
      item.file = item.originalFile
      item.preparedSize = item.originalFile.size
      if (item.originalFile.size > TARGET_IMAGE_BYTES) {
        item.status = 'over-limit'
        item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
        item.message = item.route
          ? 'El video usará carga directa y no pasará por Vercel.'
          : 'El video supera el límite de carga directa configurado.'
      } else {
        item.status = 'ready'
        item.route = 'server'
      }
      return
    }

    item.status = 'extracting'
    await nextTick()
    const metadata = await readImageMetadata(item.originalFile)
    item.originalWidth = metadata.width
    item.originalHeight = metadata.height
    item.clientMetadata = metadata.tags

    if (item.originalFile.size <= TARGET_IMAGE_BYTES) {
      item.file = item.originalFile
      item.preparedSize = item.originalFile.size
      item.route = 'server'
      item.status = 'ready'
      return
    }

    const compressionType = item.originalFile.type.toLowerCase()
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(compressionType)) {
      item.file = item.originalFile
      item.preparedSize = item.originalFile.size
      item.status = 'over-limit'
      item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
      item.message = 'Este formato no se recompone localmente para evitar una conversión o pérdida de animación; puedes usar carga directa.'
      return
    }
    if (typeof Worker === 'undefined') {
      item.status = 'over-limit'
      item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
      item.message = 'Este navegador no dispone de Web Workers; puedes usar la carga directa sin comprimir.'
      return
    }
    if (compressionType === 'image/png') {
      const header = new Uint8Array(await item.originalFile.slice(0, 65_536).arrayBuffer())
      let headerText = ''
      for (const byte of header) headerText += String.fromCharCode(byte)
      if (headerText.includes('acTL')) {
        item.file = item.originalFile
        item.preparedSize = item.originalFile.size
        item.status = 'over-limit'
        item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
        item.message = 'La imagen PNG contiene animación y se conservará sin recomprimir; puedes usar carga directa.'
        return
      }
    }

    item.status = 'compressing'
    item.progress = 0
    await nextTick()
    const { default: imageCompression } = await import('browser-image-compression')
    const compressionController = new AbortController()
    const compressionTimeout = setTimeout(() => {
      compressionController.abort(new Error('La optimización superó el tiempo permitido.'))
    }, 120_000)
    let compressed: File
    try {
      compressed = await imageCompression(item.originalFile, {
      maxSizeMB: TARGET_IMAGE_BYTES / 1_000_000,
      maxWidthOrHeight: Math.max(metadata.width ?? 0, metadata.height ?? 0) || undefined,
      useWebWorker: true,
      libURL: compressionWorkerLibraryUrl,
      signal: compressionController.signal,
      preserveExif: true,
      alwaysKeepResolution: true,
      initialQuality: 0.95,
      maxIteration: compressionType === 'image/png' ? 1 : 4,
      fileType: item.originalFile.type || undefined,
      onProgress: (progress: number) => {
        item.progress = Math.max(0, Math.min(100, Math.round(progress)))
      }
      })
    } finally {
      clearTimeout(compressionTimeout)
    }
    item.status = 'verifying'
    item.progress = 100
    const bitmap = await createImageBitmap(compressed)
    const dimensionsMatch = !metadata.width || !metadata.height
      || (bitmap.width === metadata.width && bitmap.height === metadata.height)
      || (bitmap.width === metadata.height && bitmap.height === metadata.width)
    bitmap.close()
    if (!dimensionsMatch) throw new Error('La imagen optimizada no conservó sus dimensiones originales.')
    if (compressed.size >= item.originalFile.size) {
      item.file = item.originalFile
      item.preparedSize = item.originalFile.size
      item.status = 'over-limit'
      item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
      item.message = 'La optimización no redujo el archivo lo suficiente; puedes usar carga directa con el original.'
      return
    }
    item.file = new File([compressed], item.originalFile.name, {
      type: compressed.type || item.originalFile.type,
      lastModified: item.originalFile.lastModified
    })
    item.clientOptimized = true
    item.preparedSize = item.file.size
    item.savedBytes = item.originalFile.size - item.file.size
    item.reductionPercent = Math.round(item.savedBytes / item.originalFile.size * 1000) / 10
    if (item.file.size > TARGET_IMAGE_BYTES) {
      item.status = 'over-limit'
      item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
      item.message = 'No se alcanzó el objetivo de 4 MB conservando la resolución; puedes usar carga directa con el original.'
    } else {
      item.status = 'ready'
      item.route = 'server'
    }
  } catch (error: unknown) {
    item.status = 'error'
    item.file = item.originalFile
    item.preparedSize = item.originalFile.size
    item.route = item.originalFile.size <= MAX_DIRECT_BYTES ? 'direct' : undefined
    item.message = item.route
      ? `No se pudo optimizar en este dispositivo. Puedes usar la carga directa. ${error instanceof Error ? error.message : ''}`.trim()
      : 'No se pudo optimizar y el archivo supera el límite de carga directa.'
  }
}

async function prepareQueue(items: SelectedFile[]) {
  preparationQueue.push(...items)
  if (preparationQueueRunning) return
  preparationQueueRunning = true
  const concurrency = Math.min(2, Math.max(1, navigator.hardwareConcurrency ? Math.floor(navigator.hardwareConcurrency / 2) : 1))
  const workers = Array.from({ length: concurrency }, async () => {
    while (preparationQueue.length) {
      const item = preparationQueue.shift()
      if (!item || !selectedFiles.value.includes(item)) continue
      processingCount.value++
      try {
        await prepareOne(item)
      } finally {
        processingCount.value--
      }
    }
  })
  await Promise.all(workers)
  preparationQueueRunning = false
  if (preparationQueue.length) void prepareQueue([])
}

function useDirectUpload(item: SelectedFile) {
  if (item.originalFile.size > MAX_DIRECT_BYTES) return
  item.file = item.originalFile
  item.preparedSize = item.originalFile.size
  item.route = 'direct'
  item.status = 'ready'
  item.message = 'Se enviará directamente a Cloudinary, sin pasar el binario por Vercel.'
}

onMounted(async () => {
  if (!albumId.value) return
  albumLoading.value = true
  try {
    const detail = await $fetch<{ album: { id: string, name: string } }>(`/api/albums/${encodeURIComponent(albumId.value)}`)
    albumName.value = detail.album.name
  } catch {
    selectionError.value = 'No se pudo abrir el álbum seleccionado. Vuelve al álbum e inténtalo de nuevo.'
  } finally {
    albumLoading.value = false
  }
})

onBeforeUnmount(clearSelection)
</script>

<template>
  <main class="min-h-[calc(100svh-65px)] bg-[#0b0d12] text-white">
    <div class="mx-auto max-w-6xl space-y-5 px-5 py-5 sm:px-8 sm:py-7">
      <header>
        <NuxtLink to="/" class="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white">
          <span aria-hidden="true">←</span> Volver al inicio
        </NuxtLink>
        <p class="text-[11px] font-bold tracking-[0.22em] text-violet-300">KEEPIT · CARGA PRIVADA</p>
        <h1 class="mt-1.5 text-3xl font-semibold tracking-tight sm:text-4xl">{{ albumId && albumName ? `Subir a ${albumName}` : 'Agrega tus recuerdos' }}</h1>
        <p class="mt-1.5 text-sm text-slate-400 sm:text-base">{{ albumId && albumName ? 'Las fotos y videos se guardarán en este álbum.' : 'Selecciona fotografías y videos para guardarlos de forma segura.' }}</p>
      </header>

      <section v-if="processingFiles" role="status" aria-live="polite" class="rounded-xl border border-violet-400/15 bg-violet-400/[0.05] px-4 py-3">
        <div class="flex items-center justify-between gap-3 text-xs">
          <p class="font-medium text-violet-100">
            {{ activeCompression ? `Comprimiendo ${activeCompression.originalFile.name}` : `Preparando archivos… (${processingCount} en proceso)` }}
          </p>
          <span v-if="activeCompression" class="shrink-0 tabular-nums text-violet-300">{{ activeCompression.progress }}%</span>
        </div>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            class="h-full rounded-full bg-violet-400 transition-[width] duration-200"
            :class="activeCompression?.progress ? '' : 'w-1/3 animate-pulse'"
            :style="activeCompression?.progress ? { width: `${activeCompression.progress}%` } : undefined"
          />
        </div>
      </section>

      <section
        class="relative isolate overflow-hidden rounded-2xl border border-dashed p-6 text-center transition duration-200 sm:p-8"
        :class="dragging ? 'border-violet-400/80 bg-violet-400/[0.08] shadow-[0_0_36px_rgba(139,92,246,0.13)]' : 'border-white/15 bg-white/[0.025] hover:border-violet-400/50 hover:bg-violet-400/[0.035]'"
        @dragenter.prevent="dragging = true"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="handleDrop"
      >
        <input ref="fileInput" class="hidden" type="file" accept="image/*,video/*" multiple @change="handleFileInput">
        <input ref="folderInput" class="hidden" type="file" accept="image/*,video/*" multiple webkitdirectory directory @change="handleFileInput">
        <div aria-hidden="true" class="pointer-events-none absolute left-1/2 top-12 -z-10 size-40 -translate-x-1/2 rounded-full bg-violet-500/15 blur-3xl" />
        <div class="mx-auto flex size-12 items-center justify-center rounded-2xl border border-violet-400/25 bg-violet-400/[0.1] text-violet-200 shadow-[0_0_28px_rgba(139,92,246,0.13)]">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="size-7">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 16V4m0 0L8 8m4-4 4 4M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4" />
          </svg>
        </div>
        <p class="mt-3 font-semibold text-slate-100">Arrastra tus archivos aquí</p>
        <p class="mt-1 text-sm text-slate-500">o selecciónalos desde tu dispositivo</p>
        <div class="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500" @click="fileInput?.click()">
            Seleccionar archivos
          </button>
          <button type="button" class="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800" @click="folderInput?.click()">
            Seleccionar carpeta
          </button>
        </div>
        <p class="mt-3 text-xs text-slate-400">No hay un límite artificial de cantidad de archivos.</p>
        <p class="mt-1 text-[11px] tracking-wide text-slate-600">JPG · PNG · HEIC · MP4 · MOV y más</p>
      </section>

      <p v-if="selectionError" role="status" class="rounded-xl border border-amber-900/60 bg-amber-950/30 p-3 text-sm text-amber-200">
        {{ selectionError }}
      </p>

      <section aria-label="Resumen de selección" class="grid grid-cols-1 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <article class="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <p class="text-xs text-slate-400">Archivos seleccionados</p>
          <p class="text-lg font-semibold tabular-nums text-slate-100">{{ selectedFiles.length }}</p>
        </article>
        <article class="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <p class="text-xs text-slate-400">Fotografías · Videos</p>
          <p class="text-lg font-semibold tabular-nums text-slate-100">{{ imageCount }} · {{ videoCount }}</p>
        </article>
        <article class="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <p class="text-xs text-slate-400">Tamaño original total</p>
          <p class="text-lg font-semibold tabular-nums text-slate-100">{{ formatBytes(totalSize) }}</p>
        </article>
      </section>

      <section class="flex items-start gap-3 rounded-2xl border border-emerald-400/10 bg-emerald-400/[0.035] px-4 py-3">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="mt-0.5 size-4 shrink-0 text-emerald-300/70"><path d="M10 2.5l6 2.3v4.1c0 3.6-2.5 6.3-6 8.1-3.5-1.8-6-4.5-6-8.1V4.8l6-2.3z" stroke="currentColor" stroke-width="1.3"/><path d="m7.5 9.8 1.7 1.7 3.4-3.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <div><h2 class="text-sm font-semibold text-emerald-100">Carga segura</h2>
        <p class="mt-0.5 text-xs leading-relaxed text-emerald-200/70">
          Cada archivo se registra antes de subirlo, se valida por su contenido real y se guarda en Cloudinary con respaldo verificado en R2.
        </p>
        </div>
      </section>

      <section class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold">Vista previa</h2>
            <p class="mt-1 text-xs text-slate-500">El contenido se verifica antes de guardarse y respaldarse.</p>
          </div>
          <button v-if="selectedFiles.length" type="button" :disabled="uploading" class="text-sm font-medium text-slate-400 transition hover:text-white disabled:opacity-50" @click="clearSelection">
            Quitar todos
          </button>
        </div>

        <div v-if="!selectedFiles.length" class="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-5 text-center text-sm text-slate-500">
          Aún no has seleccionado archivos.
        </div>
        <ul v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="item in selectedFiles" :key="item.id" class="min-w-0 rounded-xl border border-slate-800 bg-[#11161d] p-3">
            <div class="flex min-w-0 items-start gap-3">
              <div class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-900 text-xs font-semibold uppercase text-slate-400">
                <img v-if="item.kind === 'image' && item.previewUrl" :src="item.previewUrl" alt="" class="size-full object-cover">
                <video v-else-if="item.kind === 'video' && item.previewUrl" :src="item.previewUrl" muted playsinline preload="metadata" class="size-full object-cover" />
                <span v-else>{{ item.kind === 'image' ? 'Foto' : 'Video' }}</span>
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-slate-200" :title="item.originalFile.name">{{ item.originalFile.name }}</p>
                <p class="mt-1 text-xs text-slate-500">{{ item.originalFile.type || item.originalFile.name.split('.').pop()?.toUpperCase() }} · {{ item.kind === 'image' ? 'Imagen' : 'Video' }}</p>
                <dl class="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] leading-4">
                  <dt class="text-slate-500">Original</dt><dd class="text-right text-slate-300">{{ formatBytes(item.originalFile.size) }}</dd>
                  <dt class="text-slate-500">Optimizado</dt><dd class="text-right text-slate-300">{{ item.preparedSize ? formatBytes(item.preparedSize) : 'Analizando…' }}</dd>
                  <dt class="text-slate-500">Resolución</dt><dd class="text-right text-slate-300">{{ item.originalWidth && item.originalHeight ? `${item.originalWidth} × ${item.originalHeight}` : '—' }}</dd>
                  <dt class="text-slate-500">Ahorro</dt><dd class="text-right text-emerald-300">{{ item.savedBytes ? `${formatBytes(item.savedBytes)} (${item.reductionPercent} %)` : '—' }}</dd>
                </dl>
              </div>
              <button type="button" :aria-label="`Quitar ${item.originalFile.name}`" :disabled="uploading" class="rounded-lg p-2 text-slate-500 transition hover:bg-slate-800 hover:text-white disabled:opacity-50" @click="removeFile(item.id)">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
              </button>
            </div>
            <div class="mt-3 border-t border-white/[0.06] pt-2.5">
              <p v-if="item.status === 'analyzing'" class="text-xs text-slate-300">Analizando archivo…</p>
              <p v-else-if="item.status === 'extracting'" class="text-xs text-slate-300">Extrayendo metadatos originales…</p>
              <p v-else-if="item.status === 'compressing'" class="text-xs text-violet-300">Comprimiendo en el dispositivo · {{ item.progress }}%</p>
              <p v-else-if="item.status === 'verifying'" class="text-xs text-violet-300">Verificando tamaño, resolución e integridad…</p>
              <p v-else-if="item.status === 'ready'" class="text-xs text-emerald-300">{{ item.route === 'direct' ? 'Lista para carga directa a Cloudinary' : 'Lista para guardar' }}</p>
              <p v-else-if="item.status === 'over-limit'" class="text-xs text-amber-300">{{ item.message || 'Supera el límite de carga de Vercel.' }}</p>
              <p v-else-if="item.status === 'error'" class="text-xs text-rose-300">Error de procesamiento. {{ item.message }}</p>
              <p v-else-if="item.status === 'uploading'" class="text-xs text-violet-300">{{ item.message || `Subiendo… ${item.progress}%` }}</p>
              <p v-else-if="item.status === 'completed'" class="text-xs text-emerald-300">Publicación completada · respaldo R2 verificado</p>
              <p v-else-if="item.status === 'duplicate'" class="text-xs text-amber-300">{{ item.message }}</p>
              <p v-else-if="item.status === 'failed'" class="text-xs text-rose-300">{{ item.message }}</p>
              <div v-if="item.status === 'compressing' || item.status === 'uploading'" class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div class="h-full rounded-full bg-violet-400 transition-[width] duration-200" :class="item.progress ? '' : 'w-1/3 animate-pulse'" :style="item.progress ? { width: `${item.progress}%` } : undefined" />
              </div>
              <div v-else-if="['analyzing', 'extracting', 'verifying'].includes(item.status)" class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div class="h-full w-1/3 animate-pulse rounded-full bg-violet-400" />
              </div>
              <button v-if="(item.status === 'over-limit' || item.status === 'error') && item.originalFile.size <= MAX_DIRECT_BYTES" type="button" class="mt-2 text-xs font-semibold text-violet-300 hover:text-violet-200" :disabled="uploading" @click="useDirectUpload(item)">
                Usar carga directa del original
              </button>
              <button v-if="item.status === 'failed'" type="button" class="mt-2 text-xs font-semibold text-violet-300 hover:text-violet-200" :disabled="uploading || processingFiles" @click="startUpload(item)">
                Reintentar publicación
              </button>
              <button v-if="item.status === 'duplicate'" type="button" class="mt-2 text-xs font-semibold text-violet-300 hover:text-violet-200 disabled:opacity-50" :disabled="uploading" @click="saveDuplicate(item)">
                Guardar de todos modos
              </button>
            </div>
          </li>
        </ul>
      </section>

      <footer class="sticky bottom-0 z-10 flex justify-end border-t border-white/10 bg-[#0b0d12]/90 py-3 backdrop-blur-xl">
        <button
          type="button"
          :disabled="!readyToSave || processingFiles || uploading || albumLoading || Boolean(albumId && !albumName)"
          class="rounded-xl px-5 py-3 text-sm font-semibold text-white transition"
          :class="!readyToSave || processingFiles || uploading || albumLoading || Boolean(albumId && !albumName) ? 'cursor-not-allowed bg-slate-700 text-slate-400' : 'bg-violet-600 hover:bg-violet-500'"
          @click="saveSelectedFiles"
        >
          {{ uploading ? 'Guardando…' : processingFiles ? `Procesando archivos… (${processingCount})` : 'Guardar' }}
        </button>
      </footer>
    </div>
  </main>
</template>
