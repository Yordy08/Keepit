<script setup lang="ts">
definePageMeta({ middleware: 'admin' })

type Album = { id: string, name: string, count: number }
const albums = ref<Album[]>([])
const loading = ref(true)
const error = ref('')

async function loadAlbums() {
  try {
    albums.value = await $fetch<Album[]>('/api/albums')
    error.value = ''
  } catch {
    error.value = 'No se pudieron cargar los álbumes.'
  } finally {
    loading.value = false
  }
}

async function editAlbum(album?: Album) {
  const { default: Swal } = await import('sweetalert2')
  const result = await Swal.fire({
    title: album ? 'Editar álbum' : 'Crear álbum',
    input: 'text',
    inputLabel: 'Nombre del álbum',
    inputValue: album?.name ?? '',
    inputPlaceholder: 'Ej. Viajes',
    inputAttributes: { maxlength: '80', autocapitalize: 'words' },
    showCancelButton: true,
    confirmButtonText: album ? 'Guardar cambios' : 'Crear álbum',
    cancelButtonText: 'Cancelar',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155',
    inputValidator: value => !value?.trim() ? 'Escribe un nombre para el álbum.' : undefined
  })
  if (!result.isConfirmed || typeof result.value !== 'string') return

  try {
    if (album) {
      const updated = await $fetch<Album>(`/api/albums/${encodeURIComponent(album.id)}`, {
        method: 'PUT',
        body: { name: result.value }
      })
      album.name = updated.name
    } else {
      const created = await $fetch<Album>('/api/albums', {
        method: 'POST',
        body: { name: result.value }
      })
      albums.value.push(created)
    }
    await Swal.fire({ toast: true, position: 'top-end', timer: 2200, showConfirmButton: false, icon: 'success', title: album ? 'Álbum actualizado' : 'Álbum creado', background: '#151922', color: '#e2e8f0' })
  } catch (cause: unknown) {
    const data = typeof cause === 'object' && cause !== null && 'data' in cause ? cause.data : null
    const message = typeof data === 'object' && data !== null && 'statusMessage' in data && typeof data.statusMessage === 'string'
      ? data.statusMessage
      : 'No se pudo guardar el álbum.'
    await Swal.fire({ title: 'No se pudo guardar', text: message, icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  }
}

onMounted(loadAlbums)
</script>

<template>
  <main class="min-h-[calc(100svh-65px)] bg-[#0b0d12] text-white">
    <div class="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
      <header class="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <NuxtLink to="/" class="text-sm text-slate-500 transition hover:text-white">← Volver a Keepit</NuxtLink>
          <h1 class="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">Álbumes</h1>
          <p class="mt-1 text-sm text-slate-500">Organiza tus recuerdos en colecciones privadas.</p>
        </div>
        <button type="button" class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500" @click="editAlbum()">
          + Crear álbum
        </button>
      </header>

      <p v-if="loading" class="py-10 text-center text-sm text-slate-500">Cargando álbumes…</p>
      <p v-else-if="error" role="alert" class="rounded-2xl border border-rose-400/15 bg-rose-400/[0.04] p-4 text-sm text-rose-200">{{ error }}</p>
      <div v-else-if="!albums.length" class="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center">
        <p class="text-sm text-slate-400">Todavía no tienes álbumes.</p>
        <button type="button" class="mt-3 text-sm font-semibold text-violet-300 hover:text-violet-200" @click="editAlbum()">Crear tu primer álbum</button>
      </div>
      <div v-else class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <article v-for="album in albums" :key="album.id" class="group relative">
          <NuxtLink :to="`/albums/${album.id}`" class="block">
            <div class="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-violet-400/[0.12] via-[#151922] to-[#10131a] transition group-hover:border-violet-300/25">
              <svg aria-hidden="true" viewBox="0 0 40 40" fill="none" class="size-10 text-violet-200/60"><path d="M5 11a3 3 0 013-3h9l4 4h11a3 3 0 013 3v16a3 3 0 01-3 3H8a3 3 0 01-3-3V11z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M20 18v10m-5-5h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            </div>
            <p class="mt-2 truncate pr-8 text-sm font-semibold text-slate-100">{{ album.name }}</p>
            <p class="mt-0.5 text-xs tabular-nums text-slate-500">{{ album.count }} {{ album.count === 1 ? 'recuerdo' : 'recuerdos' }}</p>
          </NuxtLink>
          <button type="button" :aria-label="`Editar ${album.name}`" class="absolute right-0 top-[calc(100%-2.5rem)] rounded-lg p-2 text-slate-500 transition hover:bg-white/[0.06] hover:text-white" @click="editAlbum(album)">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="m12.5 4.2 3.3 3.3M4 16l3.4-.7L16.1 6.6a1.8 1.8 0 00-2.6-2.6L4.7 12.8 4 16z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </article>
      </div>
    </div>
  </main>
</template>
