<script setup lang="ts">
const route = useRoute()
const authenticated = useState<boolean>('admin-authenticated', () => false)
const sessionChecked = useState<boolean>('admin-session-checked', () => false)
const galleryCrumbs = useState<string[]>('gallery-breadcrumbs', () => [])
const pwa = useNuxtApp().$pwa
const iosDevice = ref(false)
const installed = ref(false)

useHead({
  htmlAttrs: { lang: 'es' },
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
    { name: 'theme-color', content: '#0b0d12' },
    { name: 'mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-title', content: 'Keepit' },
    { name: 'apple-mobile-web-app-status-bar-style', content: 'black' }
  ]
})

const showInstallButton = computed(() =>
  !installed.value && (iosDevice.value || Boolean(pwa?.showInstallPrompt.value))
)

async function installKeepit() {
  if (iosDevice.value) {
    const { default: Swal } = await import('sweetalert2')
    await Swal.fire({
      title: 'Instalar Keepit',
      text: 'En Safari, toca Compartir y luego “Añadir a pantalla de inicio”.',
      icon: 'info',
      confirmButtonText: 'Entendido',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed'
    })
    return
  }
  if (pwa?.showInstallPrompt.value) {
    await pwa.install()
    return
  }
  const { default: Swal } = await import('sweetalert2')
  await Swal.fire({
    title: 'Instalar Keepit',
    text: 'Abre el menú del navegador y elige “Instalar aplicación” o “Añadir a pantalla de inicio”.',
    icon: 'info',
    confirmButtonText: 'Entendido',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed'
  })
}

onMounted(async () => {
  const ua = navigator.userAgent
  iosDevice.value = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  installed.value = window.matchMedia('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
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
    <NuxtPwaAssets />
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
          <button v-if="showInstallButton" type="button" aria-label="Instalar Keepit" title="Instalar Keepit" class="flex size-9 items-center justify-center rounded-lg border border-violet-400/20 text-violet-200 transition hover:bg-violet-400/10 sm:w-auto sm:gap-2 sm:px-3" @click="installKeepit">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M10 2.8v9m0 0 3.2-3.2M10 11.8 6.8 8.6M3.5 13v2.2A1.3 1.3 0 004.8 16.5h10.4a1.3 1.3 0 001.3-1.3V13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span class="hidden text-xs font-medium sm:inline">Instalar</span>
          </button>
          <NuxtLink to="/upload" class="rounded-lg bg-violet-600 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 sm:px-3.5 sm:text-sm">
            <span class="sm:hidden">Subir</span><span class="hidden sm:inline">Subir recuerdos</span>
          </NuxtLink>
          <NuxtLink to="/albums" aria-label="Crear álbum" title="Crear álbum" class="flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 transition hover:border-violet-400/30 hover:bg-white/[0.04] hover:text-white sm:h-auto sm:w-auto sm:gap-2 sm:px-3 sm:py-2 sm:text-sm sm:font-medium">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M2.5 5.5A1.5 1.5 0 014 4h4l1.5 1.5H16A1.5 1.5 0 0117.5 7v7A1.5 1.5 0 0116 15.5H4A1.5 1.5 0 012.5 14V5.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 8v5m-2.5-2.5h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            <span class="hidden sm:inline">Crear álbum</span>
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
