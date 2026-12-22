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

onMounted(loadAlbum)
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
      <div v-if="selected" class="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" @click.self="selected = null">
        <button type="button" aria-label="Cerrar visor" class="absolute right-4 top-4 rounded-full border border-white/15 bg-white/[0.06] p-2.5 text-white hover:bg-white/10" @click="selected = null">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
        <img v-if="selected.type === 'image'" :src="selected.url" alt="" class="max-h-[88vh] max-w-full object-contain">
        <video v-else :src="selected.url" controls autoplay playsinline class="max-h-[88vh] max-w-full" />
      </div>
    </Teleport>
  </main>
</template>
