<script setup lang="ts">
const route = useRoute()
const authenticated = useState<boolean>('admin-authenticated', () => false)
const sessionChecked = useState<boolean>('admin-session-checked', () => false)
const galleryCrumbs = useState<string[]>('gallery-breadcrumbs', () => [])
onMounted(async () => {
  try {
    const session = await $fetch<{ authenticated: boolean }>('/api/admin/session')
    authenticated.value = session.authenticated
  } catch {
    authenticated.value = false
  } finally {
    sessionChecked.value = true
  }
})
watch(() => route.fullPath, async () => {
  if (sessionChecked.value) return
  try {
    const session = await $fetch<{ authenticated: boolean }>('/api/admin/session')
    authenticated.value = session.authenticated
  } catch {
    authenticated.value = false
  } finally {
    sessionChecked.value = true
  }
})
</script>

<template>
  <div>
    <header class="border-b border-white/[0.07] bg-[#0b0d12]/90 text-white backdrop-blur-xl">
      <nav class="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <div class="flex min-w-0 items-center gap-3">
        <NuxtLink to="/" class="inline-flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-slate-100 transition hover:text-white">
          <span class="flex size-7 items-center justify-center rounded-lg border border-violet-400/20 bg-violet-400/[0.08] text-violet-300" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none" class="size-4"><path d="M4 2.5v11M4 8l7-5.5M4 8l7 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </span>
          Keepit
        </NuxtLink>
        <div v-if="route.path === '/'" class="hidden items-center gap-2 truncate text-xs text-slate-500 sm:flex">
          <span class="text-slate-700">/</span>
          <button type="button" class="hover:text-slate-200" @click="galleryCrumbs = []">Años</button>
          <template v-for="(crumb, index) in galleryCrumbs" :key="`${crumb}-${index}`">
            <span class="text-slate-700">/</span>
            <button type="button" class="truncate hover:text-slate-200" @click="galleryCrumbs = galleryCrumbs.slice(0, index + 1)">{{ crumb }}</button>
          </template>
        </div>
        </div>
        <div v-if="route.path === '/'" class="flex items-center gap-2">
          <NuxtLink to="/upload" class="rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-violet-500">
            Subir recuerdos
          </NuxtLink>
          <NuxtLink to="/upload" class="hidden rounded-lg border border-white/10 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-violet-400/30 hover:bg-white/[0.04] hover:text-white sm:block">
            Crear álbum
          </NuxtLink>
          <NuxtLink to="/admin" aria-label="Administración" title="Administración" class="flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:border-violet-400/30 hover:bg-white/[0.04] hover:text-white">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M8.2 2.7a1.9 1.9 0 013.6 0l.3.8a1.9 1.9 0 002.3 1.1l.8-.2a1.9 1.9 0 012.5 2.5l-.2.8a1.9 1.9 0 001.1 2.3l.8.3a1.9 1.9 0 010 3.6l-.8.3a1.9 1.9 0 00-1.1 2.3l.2.8a1.9 1.9 0 01-2.5 2.5l-.8-.2a1.9 1.9 0 00-2.3 1.1l-.3.8a1.9 1.9 0 01-3.6 0l-.3-.8a1.9 1.9 0 00-2.3-1.1l-.8.2a1.9 1.9 0 01-2.5-2.5l.2-.8a1.9 1.9 0 00-1.1-2.3l-.8-.3a1.9 1.9 0 010-3.6l.8-.3a1.9 1.9 0 001.1-2.3l-.2-.8a1.9 1.9 0 012.5-2.5l.8.2A1.9 1.9 0 007.9 3.5l.3-.8z" stroke="currentColor" stroke-width="1.1"/><circle cx="10" cy="11.5" r="2.7" stroke="currentColor" stroke-width="1.1"/></svg>
          </NuxtLink>
        </div>
        <div v-else-if="authenticated" class="flex items-center gap-2">
          <NuxtLink v-if="route.path !== '/upload'" to="/upload" class="rounded-lg border border-white/[0.07] px-3 py-2 text-sm font-medium text-slate-400 transition hover:bg-white/[0.04] hover:text-slate-100">
            Subir recuerdos
          </NuxtLink>
          <NuxtLink v-if="route.path !== '/admin'" to="/admin" class="inline-flex items-center gap-2 rounded-lg border border-white/[0.07] px-3 py-2 text-sm font-medium text-slate-400 transition hover:border-white/10 hover:bg-white/[0.04] hover:text-slate-100">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M8.2 2.7a1.9 1.9 0 013.6 0l.3.8a1.9 1.9 0 002.3 1.1l.8-.2a1.9 1.9 0 012.5 2.5l-.2.8a1.9 1.9 0 001.1 2.3l.8.3a1.9 1.9 0 010 3.6l-.8.3a1.9 1.9 0 00-1.1 2.3l.2.8a1.9 1.9 0 01-2.5 2.5l-.8-.2a1.9 1.9 0 00-2.3 1.1l-.3.8a1.9 1.9 0 01-3.6 0l-.3-.8a1.9 1.9 0 00-2.3-1.1l-.8.2a1.9 1.9 0 01-2.5-2.5l.2-.8a1.9 1.9 0 00-1.1-2.3l-.8-.3a1.9 1.9 0 010-3.6l.8-.3a1.9 1.9 0 001.1-2.3l-.2-.8a1.9 1.9 0 012.5-2.5l.8.2A1.9 1.9 0 007.9 3.5l.3-.8z" stroke="currentColor" stroke-width="1.1"/><circle cx="10" cy="11.5" r="2.7" stroke="currentColor" stroke-width="1.1"/></svg>
            Administración
          </NuxtLink>
        </div>
        <NuxtLink v-else-if="route.path !== '/login'" to="/login" class="rounded-lg border border-white/[0.07] px-3 py-2 text-sm font-medium text-slate-400 transition hover:bg-white/[0.04] hover:text-slate-100">
          Iniciar sesión
        </NuxtLink>
      </nav>
    </header>
    <NuxtPage />
  </div>
</template>
