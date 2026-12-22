<script setup lang="ts">
definePageMeta({ middleware: 'admin' })

type MediaKind = 'image' | 'video'
type SelectedFile = {
  id: string
  file: File
  kind: MediaKind
  previewUrl: string | null
  idempotencyKey: string
  jobId?: string
  status: 'queued' | 'uploading' | 'completed' | 'duplicate' | 'failed'
  progress: number
  message?: string
  duplicateCount?: number
}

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

const imageCount = computed(() => selectedFiles.value.filter(item => item.kind === 'image').length)
const videoCount = computed(() => selectedFiles.value.filter(item => item.kind === 'video').length)
const totalSize = computed(() => selectedFiles.value.reduce((total, item) => total + item.file.size, 0))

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
    additions.push({
      id: crypto.randomUUID(),
      file,
      kind,
      previewUrl: canPreview ? URL.createObjectURL(file) : null,
      idempotencyKey: crypto.randomUUID(),
      status: 'queued',
      progress: 0
    })
  }

  selectedFiles.value.push(...additions)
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

async function startUpload(item: SelectedFile) {
  item.status = 'uploading'
  item.progress = 0
  item.message = undefined
  try {
    if (!item.jobId) {
      const job = await $fetch<{ jobId: string, status: string }>('/api/upload/jobs', {
        method: 'POST',
        body: {
          idempotencyKey: item.idempotencyKey,
          name: item.file.name,
          size: item.file.size,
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
    const result = await uploadFile(item)
    if (result.status === 'duplicate') {
      item.status = 'duplicate'
      item.duplicateCount = result.duplicates?.length ?? 0
      item.message = 'Ya existe un archivo con el mismo contenido.'
      return
    }
    item.status = 'completed'
    item.progress = 100
  } catch (error: unknown) {
    item.status = 'failed'
    item.message = error instanceof Error ? error.message : 'La subida no pudo completarse.'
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
    item.status = 'queued'
    await startUpload(item)
  } catch (error: unknown) {
    item.message = error instanceof Error ? error.message : 'No se pudo autorizar el duplicado.'
  } finally {
    uploading.value = false
  }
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
          <li v-for="item in selectedFiles" :key="item.id" class="flex min-w-0 items-center gap-3 rounded-xl border border-slate-800 bg-[#11161d] p-3">
            <div class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-900 text-xs font-semibold uppercase text-slate-400">
              <img v-if="item.kind === 'image' && item.previewUrl" :src="item.previewUrl" alt="" class="size-full object-cover">
              <video v-else-if="item.kind === 'video' && item.previewUrl" :src="item.previewUrl" muted playsinline preload="metadata" class="size-full object-cover" />
              <span v-else>{{ item.kind === 'image' ? 'Foto' : 'Video' }}</span>
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-slate-200" :title="item.file.name">{{ item.file.name }}</p>
              <p class="mt-1 text-xs text-slate-500">{{ item.kind === 'image' ? 'Fotografía' : 'Video' }} · {{ formatBytes(item.file.size) }}</p>
              <p v-if="item.status === 'uploading'" class="mt-1 text-xs text-violet-300">Subiendo · {{ item.progress }}%</p>
              <p v-else-if="item.status === 'completed'" class="mt-1 text-xs text-emerald-300">Guardado y respaldo verificado</p>
              <p v-else-if="item.status === 'duplicate'" class="mt-1 text-xs text-amber-300">{{ item.message }}</p>
              <p v-else-if="item.status === 'failed'" class="mt-1 text-xs text-red-300">{{ item.message }}</p>
              <p v-else class="mt-1 text-xs text-slate-600">Pendiente de subida</p>
              <button v-if="item.status === 'duplicate'" type="button" class="mt-2 text-xs font-semibold text-violet-300 hover:text-violet-200 disabled:opacity-50" :disabled="uploading" @click="saveDuplicate(item)">
                Guardar de todos modos
              </button>
            </div>
            <button type="button" :aria-label="`Quitar ${item.file.name}`" :disabled="uploading" class="rounded-lg p-2 text-slate-500 transition hover:bg-slate-800 hover:text-white disabled:opacity-50" @click="removeFile(item.id)">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
            </button>
          </li>
        </ul>
      </section>

      <footer class="sticky bottom-0 z-10 flex justify-end border-t border-white/10 bg-[#0b0d12]/90 py-3 backdrop-blur-xl">
        <button
          type="button"
          :disabled="!selectedFiles.length || uploading || albumLoading || Boolean(albumId && !albumName) || selectedFiles.every(item => item.status === 'completed' || item.status === 'duplicate')"
          class="rounded-xl px-5 py-3 text-sm font-semibold text-white transition"
          :class="!selectedFiles.length || uploading || selectedFiles.every(item => item.status === 'completed' || item.status === 'duplicate') ? 'cursor-not-allowed bg-slate-700 text-slate-400' : 'bg-violet-600 hover:bg-violet-500'"
          @click="saveSelectedFiles"
        >
          {{ uploading ? 'Subiendo…' : 'Guardar recuerdos' }}
        </button>
      </footer>
    </div>
  </main>
</template>
