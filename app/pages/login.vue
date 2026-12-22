<script setup lang="ts">
definePageMeta({ layout: false })

const username = ref('')
const password = ref('')
const showPassword = ref(false)
const configured = ref(true)
const error = ref('')
const authenticated = useState<boolean>('admin-authenticated', () => false)

onMounted(async () => {
  const session = await $fetch<{ configured: boolean, authenticated: boolean }>('/api/admin/session')
  configured.value = session.configured
  if (session.authenticated) {
    authenticated.value = true
    await navigateTo('/admin')
  }
})

async function submit() {
  error.value = ''
  try {
    await $fetch('/api/admin/login', { method: 'POST', body: { username: username.value, password: password.value } })
    authenticated.value = true
    await navigateTo('/admin')
  } catch (cause: any) {
    error.value = cause?.data?.statusMessage ?? 'No se pudo completar el acceso.'
  }
}
</script>

<template>
  <main class="mx-auto flex min-h-[80vh] max-w-md items-center px-5 py-10">
    <section class="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <p class="text-sm font-semibold uppercase tracking-widest text-violet-600">Keepit</p>
      <h1 class="mt-2 text-2xl font-bold">Iniciar sesión</h1>
      <div v-if="!configured" class="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        Configura <code>NUXT_SESSION_PASSWORD</code> (mínimo 32 caracteres) en el entorno del servidor para habilitar el acceso.
      </div>
      <form v-else class="mt-5 space-y-4" @submit.prevent="submit">
        <label class="block text-sm font-medium">Usuario
          <input v-model="username" type="text" autocomplete="username" minlength="3" maxlength="32" required class="mt-1 w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700">
        </label>
        <div>
          <label for="login-password" class="block text-sm font-medium">Contraseña</label>
          <div class="relative mt-1">
            <input id="login-password" v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" required class="w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2 pr-11 dark:border-slate-700">
            <button type="button" :aria-label="showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'" :aria-pressed="showPassword" class="absolute inset-y-0 right-2 z-10 flex cursor-pointer items-center px-1 text-slate-500 transition hover:text-violet-600 dark:text-slate-400" @click.prevent.stop="showPassword = !showPassword">
              <svg v-if="!showPassword" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <svg v-else aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c6 0 9.5 7 9.5 7a13.4 13.4 0 0 1-3.2 4.1M6.6 6.6C4.1 8.3 2.5 10.7 2.5 12c0 0 3.5 7 9.5 7 1.2 0 2.4-.3 3.4-.8" />
              </svg>
            </button>
          </div>
        </div>
        <p v-if="error" class="text-sm text-rose-600">{{ error }}</p>
        <button class="w-full rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white">Entrar</button>
      </form>
    </section>
  </main>
</template>
