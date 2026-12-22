<script setup lang="ts">
definePageMeta({ middleware: 'admin' })

type AlbumItem = {
  id: string
  name: string
  type: 'image' | 'video'
  format: string
  size: number
  url: string
  uploadedAt: string
  capturedAt?: string
}
type AlbumDetail = { album: { id: string, name: string }, items: AlbumItem[] }

const route = useRoute()
const data = ref<AlbumDetail | null>(null)
const loading = ref(true)
const error = ref('')
const selected = ref<AlbumItem | null>(null)
let viewerTouchStartX: number | null = null

function moveViewer(direction: -1 | 1) {
  if (!selected.value || !data.value || data.value.items.length < 2) return
  const currentIndex = data.value.items.findIndex(item => item.id === selected.value?.id)
  if (currentIndex < 0) return
  const nextIndex = (currentIndex + direction + data.value.items.length) % data.value.items.length
  selected.value = data.value.items[nextIndex]
}

function handleViewerKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') selected.value = null
  else if (selected.value && event.key === 'ArrowRight') moveViewer(1)
  else if (selected.value && event.key === 'ArrowLeft') moveViewer(-1)
}

function startViewerSwipe(event: TouchEvent) {
  viewerTouchStartX = event.changedTouches[0]?.clientX ?? null
}

function finishViewerSwipe(event: TouchEvent) {
  const startX = viewerTouchStartX
  viewerTouchStartX = null
  const endX = event.changedTouches[0]?.clientX
  if (startX === null || endX === undefined) return
  const distance = endX - startX
  if (Math.abs(distance) < 50) return
  moveViewer(distance < 0 ? 1 : -1)
}
const dragging = ref(false)
const uploading = ref(false)
const uploadProgress = ref(0)
const uploadMessage = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

async function loadAlbum() {
  try {
    data.value = await $fetch<AlbumDetail>(`/api/albums/${encodeURIComponent(String(route.params.id))}`)
  } catch {
    error.value = 'No se pudo abrir el álbum.'
  } finally {
    loading.value = false
  }
}

async function editAlbumName() {
  if (!data.value) return
  const { default: Swal } = await import('sweetalert2')
  const result = await Swal.fire({
    title: 'Editar álbum',
    input: 'text',
    inputLabel: 'Nombre del álbum',
    inputValue: data.value.album.name,
    inputAttributes: { maxlength: '80', autocapitalize: 'words' },
    showCancelButton: true,
    confirmButtonText: 'Guardar cambios',
    cancelButtonText: 'Cancelar',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155',
    inputValidator: value => !value?.trim() ? 'Escribe un nombre para el álbum.' : undefined
  })
  if (!result.isConfirmed || typeof result.value !== 'string') return
  try {
    const updated = await $fetch<{ id: string, name: string }>(`/api/albums/${encodeURIComponent(data.value.album.id)}`, {
      method: 'PUT',
      body: { name: result.value }
    })
    data.value.album.name = updated.name
    await Swal.fire({ toast: true, position: 'top-end', timer: 2200, showConfirmButton: false, icon: 'success', title: 'Álbum actualizado', background: '#151922', color: '#e2e8f0' })
  } catch {
    await Swal.fire({ title: 'No se pudo actualizar el álbum', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  }
}

function uploadFile(file: File, jobId: string) {
  return new Promise<{ status: string }>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', `/api/upload/jobs/${encodeURIComponent(jobId)}`)
    request.withCredentials = true
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) uploadProgress.value = Math.round(event.loaded / event.total * 100)
    }
    request.onload = () => {
      let response: { status?: string, statusMessage?: string }
      try {
        response = JSON.parse(request.responseText)
      } catch {
        reject(new Error(request.status === 413
          ? 'Vercel rechazó el archivo porque supera el límite de carga de esta función.'
          : 'El servidor devolvió una respuesta no válida.'))
        return
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(response.statusMessage || 'No se pudo subir el archivo.'))
        return
      }
      resolve({ status: response.status ?? 'completed' })
    }
    request.onerror = () => reject(new Error('No se pudo conectar con el servidor.'))
    request.send(file)
  })
}

async function addFiles(files: FileList | File[]) {
  if (!data.value || uploading.value) return
  const supported = Array.from(files).filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'))
  if (!supported.length) {
    uploadMessage.value = 'Arrastra archivos de imagen o video compatibles.'
    return
  }

  uploading.value = true
  uploadMessage.value = ''
  let completed = 0
  try {
    for (const file of supported) {
      uploadProgress.value = 0
      try {
        const job = await $fetch<{ jobId: string, status: string }>('/api/upload/jobs', {
          method: 'POST',
          body: {
            idempotencyKey: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            albumId: data.value.album.id
          }
        })

        if (job.status === 'completed') {
          completed++
          continue
        }
        if (job.status === 'duplicate') {
          const { default: Swal } = await import('sweetalert2')
          const confirmation = await Swal.fire({
            title: 'Este recuerdo ya existe',
            text: `¿Quieres guardar otra copia de “${file.name}” en este álbum?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Guardar copia',
            cancelButtonText: 'Omitir',
            background: '#151922',
            color: '#e2e8f0',
            confirmButtonColor: '#7c3aed',
            cancelButtonColor: '#334155'
          })
          if (!confirmation.isConfirmed) continue
          await $fetch(`/api/upload/jobs/${encodeURIComponent(job.jobId)}/allow-duplicates`, { method: 'POST' })
        }

        const result = await uploadFile(file, job.jobId)
        if (result.status === 'duplicate') continue
        completed++
      } catch (cause: unknown) {
        uploadMessage.value = cause instanceof Error ? cause.message : `No se pudo subir ${file.name}.`
        break
      }
    }
    if (completed) await loadAlbum()
    if (completed && !uploadMessage.value) uploadMessage.value = `${completed} archivo(s) agregado(s) al álbum.`
  } finally {
    uploading.value = false
    uploadProgress.value = 0
    if (fileInput.value) fileInput.value.value = ''
  }
}

function handleDrop(event: DragEvent) {
  dragging.value = false
  void addFiles(event.dataTransfer?.files ?? [])
}

onMounted(() => {
  window.addEventListener('keydown', handleViewerKeydown)
  void loadAlbum()
})
onBeforeUnmount(() => window.removeEventListener('keydown', handleViewerKeydown))
</script>

<template>
  <main class="min-h-[calc(100svh-65px)] bg-[#0b0d12] text-white">
    <div class="mx-auto max-w-7xl px-4 py-6 sm:px-7 sm:py-9">
      <NuxtLink to="/albums" class="text-sm font-medium text-slate-500 transition hover:text-white">← Volver a álbumes</NuxtLink>
      <p v-if="loading" class="py-12 text-center text-sm text-slate-500">Cargando álbum…</p>
      <p v-else-if="error" role="alert" class="mt-5 rounded-2xl border border-rose-400/15 bg-rose-400/[0.04] p-4 text-sm text-rose-200">{{ error }}</p>
      <template v-else-if="data">
        <header class="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div class="flex items-center gap-2">
              <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{{ data.album.name }}</h1>
              <button type="button" :aria-label="`Editar ${data.album.name}`" class="rounded-lg p-2 text-slate-500 transition hover:bg-white/[0.06] hover:text-white" @click="editAlbumName">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="m12.5 4.2 3.3 3.3M4 16l3.4-.7L16.1 6.6a1.8 1.8 0 00-2.6-2.6L4.7 12.8 4 16z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
            <p class="mt-1 text-sm text-slate-500">{{ data.items.length }} {{ data.items.length === 1 ? 'recuerdo' : 'recuerdos' }}</p>
          </div>
          <NuxtLink :to="{ path: '/upload', query: { albumId: data.album.id } }" class="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M10 13V3m0 0L6.5 6.5M10 3l3.5 3.5M4 12.5v3A1.5 1.5 0 005.5 17h9a1.5 1.5 0 001.5-1.5v-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Subir a este álbum
          </NuxtLink>
        </header>
        <section
          class="mt-6 rounded-2xl border border-dashed px-5 py-6 text-center transition"
          :class="dragging ? 'border-violet-400 bg-violet-400/[0.08]' : 'border-white/15 bg-white/[0.02] hover:border-violet-400/40'"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="handleDrop"
        >
          <input ref="fileInput" type="file" accept="image/*,video/*" multiple class="hidden" @change="addFiles(($event.target as HTMLInputElement).files ?? [])">
          <p class="text-sm font-medium text-slate-200">Arrastra fotos o videos aquí</p>
          <p class="mt-1 text-xs text-slate-500">o selecciónalos desde tu dispositivo para agregarlos a este álbum</p>
          <button type="button" :disabled="uploading" class="mt-3 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-50" @click="fileInput?.click()">
            {{ uploading ? `Subiendo… ${uploadProgress}%` : 'Seleccionar archivos' }}
          </button>
          <p v-if="uploadMessage" role="status" class="mt-2 text-xs text-slate-400">{{ uploadMessage }}</p>
        </section>
        <p v-if="!data.items.length" class="mt-7 rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center text-sm text-slate-500">
          Este álbum está vacío. Usa “Subir a este álbum” para agregar fotos o videos.
        </p>
        <div v-else class="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          <button v-for="item in data.items" :key="item.id" type="button" class="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141b] transition hover:border-violet-300/20" @click="selected = item">
            <img v-if="item.type === 'image'" :src="item.url" alt="" loading="lazy" class="size-full object-contain">
            <video v-else :src="item.url" muted playsinline preload="metadata" class="size-full object-contain" />
            <span v-if="item.type === 'video'" class="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] font-semibold uppercase text-white">{{ item.format }}</span>
          </button>
        </div>
      </template>
    </div>
    <Teleport to="body">
      <div v-if="selected" class="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" @click.self="selected = null" @touchstart.passive="startViewerSwipe" @touchend.passive="finishViewerSwipe">
        <button type="button" aria-label="Cerrar visor" class="absolute right-4 top-4 rounded-full border border-white/15 bg-white/[0.06] p-2.5 text-white hover:bg-white/10" @click="selected = null">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
        <img v-if="selected.type === 'image'" :src="selected.url" alt="" class="max-h-[88vh] max-w-full object-contain">
        <video v-else :src="selected.url" controls autoplay playsinline class="max-h-[88vh] max-w-full" />
        <button v-if="(data?.items.length ?? 0) > 1" type="button" aria-label="Recuerdo anterior" class="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-3 text-white transition hover:bg-black/75" @click="moveViewer(-1)">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m12.5 4.5-5 5.5 5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button v-if="(data?.items.length ?? 0) > 1" type="button" aria-label="Siguiente recuerdo" class="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-3 text-white transition hover:bg-black/75" @click="moveViewer(1)">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m7.5 4.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    </Teleport>
  </main>
</template>
