<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
type Settings = { warningPercent: number, alertPercent: number, criticalPercent: number, refreshMinutes: number, alertsEnabled: boolean }
type StorageData = {
  services: Record<string, any>
  settings: Settings | null
  checkedAt: string
  errors: string[]
}

const authenticated = useState<boolean>('admin-authenticated', () => true)
const loading = ref(false)
const data = ref<StorageData | null>(null)
const saveMessage = ref('')
const currentUsername = ref('')
const currentPassword = ref('')
const newUsername = ref('')
const newPassword = ref('')
const showCurrentPassword = ref(false)
const showNewPassword = ref(false)
const accountMessage = ref('')
const accountError = ref('')
const accountSaving = ref(false)
const activeTab = ref<'Resumen' | 'Respaldos y comparación' | 'Configuración'>('Resumen')
const tabs = ['Resumen', 'Respaldos y comparación', 'Configuración'] as const
const settings = reactive<Settings>({ warningPercent: 70, alertPercent: 85, criticalPercent: 95, refreshMinutes: 30, alertsEnabled: true })
let timer: ReturnType<typeof setInterval> | undefined

async function checkSession() {
  const result = await $fetch<{ configured: boolean, authenticated: boolean }>('/api/admin/session')
  authenticated.value = result.authenticated
  if (authenticated.value) await Promise.all([refresh(), loadProfile()])
  else await navigateTo('/login')
}
async function logout() {
  await $fetch('/api/admin/logout', { method: 'POST' })
  authenticated.value = false
  data.value = null
  await navigateTo('/login')
}
async function refresh() {
  loading.value = true
  try {
    data.value = await $fetch<StorageData>('/api/admin/storage')
    if (data.value.settings) Object.assign(settings, data.value.settings)
  } catch {
    data.value = { services: {}, settings: null, checkedAt: new Date().toISOString(), errors: ['No fue posible actualizar las métricas.'] }
  } finally {
    loading.value = false
  }
}
async function saveSettings() {
  saveMessage.value = ''
  try {
    const updated = await $fetch<Settings>('/api/admin/settings', { method: 'PUT', body: settings })
    Object.assign(settings, updated)
    if (timer) clearInterval(timer)
    timer = setInterval(() => { if (authenticated.value) refresh() }, settings.refreshMinutes * 60_000)
    saveMessage.value = 'Preferencias guardadas.'
  } catch {
    saveMessage.value = 'No se guardó. Verifica que los porcentajes sean crecientes y la frecuencia válida.'
  }
}
async function loadProfile() {
  try {
    const profile = await $fetch<{ username: string }>('/api/admin/profile')
    currentUsername.value = profile.username
  } catch {
    accountError.value = 'No se pudo cargar la cuenta de administración.'
  }
}
function getApiErrorMessage(cause: unknown) {
  if (typeof cause !== 'object' || cause === null || !('data' in cause)) {
    return 'No se pudieron actualizar las credenciales.'
  }
  const responseData = cause.data
  if (typeof responseData !== 'object' || responseData === null
    || !('statusMessage' in responseData) || typeof responseData.statusMessage !== 'string') {
    return 'No se pudieron actualizar las credenciales.'
  }
  return responseData.statusMessage
}
async function saveAccount() {
  accountMessage.value = ''
  accountError.value = ''
  const body: { currentPassword: string, username?: string, newPassword?: string } = {
    currentPassword: currentPassword.value
  }
  if (newUsername.value.trim()) body.username = newUsername.value.trim()
  if (newPassword.value) body.newPassword = newPassword.value

  accountSaving.value = true
  try {
    const profile = await $fetch<{ username: string }>('/api/admin/profile', { method: 'PUT', body })
    currentUsername.value = profile.username
    currentPassword.value = ''
    newUsername.value = ''
    newPassword.value = ''
    accountMessage.value = 'Credenciales actualizadas.'
  } catch (cause: unknown) {
    accountError.value = getApiErrorMessage(cause)
  } finally {
    accountSaving.value = false
  }
}
const cloudinary = computed(() => data.value?.services?.cloudinary)
const r2 = computed(() => data.value?.services?.r2)
const bytes = (value: number | null | undefined) => value == null ? 'No disponible' : `${(value / 1_073_741_824).toFixed(2)} GB`
const percent = (used: number | null, limit: number | null) => used == null || limit == null || limit <= 0 ? null : Math.min(100, used / limit * 100)
const dateText = computed(() => data.value?.checkedAt ? new Date(data.value.checkedAt).toLocaleString('es-ES') : 'Sin sincronizar')
const alertLevel = (p: number | null) => !settings.alertsEnabled || p == null ? null : p >= settings.criticalPercent ? 'Crítico' : p >= settings.alertPercent ? 'Alerta' : p >= settings.warningPercent ? 'Advertencia' : null
onMounted(async () => {
  await checkSession()
  timer = setInterval(() => { if (authenticated.value) refresh() }, Math.max(5, settings.refreshMinutes) * 60_000)
})
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
</script>

<template>
  <main class="min-h-[calc(100vh-65px)] bg-[#0b0f14] text-slate-100">
    <div class="mx-auto max-w-6xl space-y-7 px-5 py-8 sm:px-8">
      <header class="flex flex-wrap items-center justify-between gap-5">
        <div>
          <p class="text-xs font-bold tracking-[0.24em] text-slate-400">KEEPIT</p>
          <h1 class="mt-2 text-3xl font-semibold tracking-tight text-white">Administración</h1>
          <p class="mt-2 text-xs tabular-nums text-slate-500">Última consulta: {{ dateText }} · Caché del servidor: 60 segundos.</p>
        </div>
        <div v-if="authenticated" class="flex gap-2">
          <button class="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50" :disabled="loading" @click="refresh">{{ loading ? 'Actualizando…' : 'Actualizar ahora' }}</button>
          <button class="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-800" @click="logout">Salir</button>
        </div>
      </header>

      <nav class="flex w-full gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-[#10151c] p-1 sm:w-fit" aria-label="Secciones de administración">
        <button v-for="tab in tabs" :key="tab" class="whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-medium transition" :class="activeTab === tab ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'" @click="activeTab = tab">{{ tab }}</button>
      </nav>

      <template v-if="activeTab === 'Resumen'">
        <section class="grid gap-4 lg:grid-cols-2">
          <article v-for="item in [{name:'Cloudinary',service:cloudinary,limit:cloudinary?.storageLimitBytes},{name:'Cloudflare R2',service:r2,limit:null}]" :key="item.name" class="rounded-2xl border border-slate-800 bg-[#11161d] p-5 sm:p-6">
            <div class="flex items-start justify-between gap-4">
              <div><h2 class="text-base font-semibold text-white">{{ item.name }}</h2><p class="mt-1 text-xs text-slate-500">Almacenamiento</p></div>
              <span class="rounded-full border px-2.5 py-1 text-[11px] font-medium" :class="item.service?.status === 'connected' ? 'border-emerald-900 bg-emerald-950/60 text-emerald-300' : 'border-slate-700 bg-slate-900 text-slate-400'">{{ item.service?.status ?? 'Sin datos' }}</span>
            </div>
            <div class="mt-5 flex items-end justify-between gap-4">
              <p class="text-3xl font-semibold tracking-tight tabular-nums text-white">{{ bytes(item.service?.storageBytes) }}</p>
              <span v-if="alertLevel(percent(item.service?.storageBytes, item.limit))" class="rounded-full bg-amber-950/70 px-2.5 py-1 text-xs font-medium text-amber-300">{{ alertLevel(percent(item.service?.storageBytes, item.limit)) }}</span>
            </div>
            <div class="mt-4 h-1 overflow-hidden rounded-full bg-slate-800"><div class="h-full rounded-full bg-sky-500/80 transition-all" :style="{ width: `${percent(item.service?.storageBytes, item.limit) ?? 0}%` }" /></div>
            <dl class="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-slate-800 pt-4 text-sm">
              <div><dt class="text-xs text-slate-500">Límite reportado</dt><dd class="mt-1 font-medium tabular-nums text-slate-200">{{ item.name === 'Cloudinary' ? bytes(item.limit) : 'No disponible' }}</dd></div>
              <div><dt class="text-xs text-slate-500">Objetos/recursos</dt><dd class="mt-1 font-medium tabular-nums text-slate-200">{{ item.service?.objectCount ?? item.service?.resourceCount ?? 'No disponible' }}</dd></div>
              <div><dt class="text-xs text-slate-500">Bucket/plan</dt><dd class="mt-1 truncate font-medium text-slate-200">{{ item.service?.bucket ?? item.service?.plan ?? 'No disponible' }}</dd></div>
              <div v-if="item.name === 'Cloudinary'"><dt class="text-xs text-slate-500">Imágenes/videos</dt><dd class="mt-1 font-medium text-slate-200">No disponible en Usage API</dd></div>
              <div v-if="item.name === 'Cloudinary'"><dt class="text-xs text-slate-500">Ancho de banda</dt><dd class="mt-1 font-medium tabular-nums text-slate-200">{{ bytes(item.service?.bandwidthBytes) }}</dd></div>
              <div v-if="item.name === 'Cloudinary'"><dt class="text-xs text-slate-500">Transformaciones</dt><dd class="mt-1 font-medium tabular-nums text-slate-200">{{ item.service?.transformations ?? 'No disponible' }}</dd></div>
            </dl>
            <p v-if="item.name === 'Cloudflare R2'" class="mt-4 border-t border-slate-800 pt-3 text-xs leading-relaxed text-slate-500">La API S3 no expone cuota gratuita ni operaciones de cuenta.</p>
          </article>
        </section>
        <section v-if="data?.errors?.length" class="rounded-xl border border-rose-900/70 bg-rose-950/30 p-4 text-sm text-rose-200"><h2 class="font-medium">Problemas de sincronización</h2><p v-for="error in data.errors" :key="error" class="mt-1 text-rose-300/80">{{ error }}</p></section>
      </template>

      <template v-else-if="activeTab === 'Respaldos y comparación'">
        <section class="rounded-2xl border border-slate-800 bg-[#11161d] p-5 sm:p-6">
          <h2 class="text-lg font-semibold text-white">Comparación y respaldos</h2>
          <p class="mt-4 text-sm text-slate-300">Consumo Cloudinary: <strong class="tabular-nums text-white">{{ bytes(cloudinary?.storageBytes) }}</strong> · R2: <strong class="tabular-nums text-white">{{ bytes(r2?.storageBytes) }}</strong></p>
          <p class="mt-1 text-xs text-slate-500">No se suman como datos únicos porque pueden ser copias del mismo archivo.</p>
          <div class="mt-5 rounded-xl border border-amber-900/60 bg-amber-950/25 p-4">
            <p class="text-sm leading-relaxed text-amber-200">El proyecto aún no tiene catálogo de archivos ni estados de respaldo en MongoDB; por eso no se pueden verificar copias, detectar pendientes o mostrar archivos de mayor tamaño.</p>
          </div>
          <p class="mt-4 text-xs leading-relaxed text-slate-500">Métricas R2 de operaciones, cuota gratuita y facturación requieren Cloudflare Analytics/API Token; las credenciales S3 configuradas solo permiten enumerar objetos.</p>
        </section>
        <div class="grid gap-3 sm:grid-cols-2">
          <section class="rounded-xl border border-slate-800 bg-[#11161d] p-4"><h3 class="text-sm font-medium text-slate-200">Gestión de almacenamiento</h3><p class="mt-2 text-xs leading-relaxed text-slate-500">Eliminación, papelera, descarga y gestión por álbum están deshabilitadas hasta contar con catálogo y estado de respaldo verificable.</p></section>
          <section class="rounded-xl border border-slate-800 bg-[#11161d] p-4"><h3 class="text-sm font-medium text-slate-200">Costos estimados</h3><p class="mt-2 text-xs leading-relaxed text-slate-500">No hay tarifas configuradas ni factura de proveedor conectada. No se muestra una estimación para evitar inventar precios.</p></section>
        </div>
      </template>

      <template v-else>
        <section class="rounded-2xl border border-slate-800 bg-[#11161d] p-5 sm:p-6">
          <div class="border-b border-slate-800 pb-4"><h2 class="text-lg font-semibold text-white">Configuración de almacenamiento</h2><p class="mt-1 text-sm text-slate-500">Define los umbrales y la frecuencia de consulta.</p></div>
          <form class="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" @submit.prevent="saveSettings">
            <label v-for="field in [{key:'warningPercent',label:'Advertencia (%)'},{key:'alertPercent',label:'Alerta (%)'},{key:'criticalPercent',label:'Crítico (%)'},{key:'refreshMinutes',label:'Frecuencia (min)'}]" :key="field.key" class="text-xs font-medium text-slate-400">{{ field.label }}<input v-model.number="(settings as any)[field.key]" type="number" min="1" max="1440" class="mt-2 w-full rounded-lg border border-slate-700 bg-[#0c1117] px-3 py-2.5 text-sm tabular-nums text-white outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"></label>
            <label class="flex items-center gap-2 text-sm text-slate-300 sm:col-span-2"><input v-model="settings.alertsEnabled" type="checkbox" class="size-4 accent-sky-500"> Activar alertas</label>
            <div class="flex items-center gap-3 sm:col-span-2"><button class="rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500">Guardar configuración</button><span class="text-xs text-slate-400">{{ saveMessage }}</span></div>
          </form>
        </section>
        <section class="rounded-2xl border border-slate-800 bg-[#11161d] p-5 sm:p-6">
          <div class="border-b border-slate-800 pb-4">
            <h2 class="text-lg font-semibold text-white">Cuenta de administrador</h2>
            <p class="mt-1 text-sm text-slate-500">Usuario actual: {{ currentUsername }}. Confirma tu contraseña actual para guardar cambios.</p>
          </div>
          <form class="mt-5 grid gap-4 sm:grid-cols-2" @submit.prevent="saveAccount">
            <label class="text-xs font-medium text-slate-400">Nuevo usuario (opcional)
              <input v-model="newUsername" type="text" autocomplete="username" minlength="3" maxlength="32" placeholder="Dejar vacío para conservarlo" class="mt-2 w-full rounded-lg border border-slate-700 bg-[#0c1117] px-3 py-2.5 text-sm text-white outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15">
            </label>
            <div>
              <label for="admin-current-password" class="text-xs font-medium text-slate-400">Contraseña actual</label>
              <div class="relative mt-2">
                <input id="admin-current-password" v-model="currentPassword" :type="showCurrentPassword ? 'text' : 'password'" autocomplete="current-password" required class="w-full rounded-lg border border-slate-700 bg-[#0c1117] px-3 py-2.5 pr-11 text-sm text-white outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15">
                <button type="button" :aria-label="showCurrentPassword ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'" :aria-pressed="showCurrentPassword" class="absolute inset-y-0 right-2 z-10 flex cursor-pointer items-center px-1 text-slate-400 transition hover:text-white" @click.prevent.stop="showCurrentPassword = !showCurrentPassword">
                  <svg v-if="!showCurrentPassword" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <svg v-else aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c6 0 9.5 7 9.5 7a13.4 13.4 0 0 1-3.2 4.1M6.6 6.6C4.1 8.3 2.5 10.7 2.5 12c0 0 3.5 7 9.5 7 1.2 0 2.4-.3 3.4-.8" />
                  </svg>
                </button>
              </div>
            </div>
            <div class="sm:col-span-2">
              <label for="admin-new-password" class="text-xs font-medium text-slate-400">Nueva contraseña (opcional, mínimo 12 caracteres)</label>
              <div class="relative mt-2">
                <input id="admin-new-password" v-model="newPassword" :type="showNewPassword ? 'text' : 'password'" autocomplete="new-password" minlength="12" maxlength="256" placeholder="Dejar vacío para conservarla" class="w-full rounded-lg border border-slate-700 bg-[#0c1117] px-3 py-2.5 pr-11 text-sm text-white outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15">
                <button type="button" :aria-label="showNewPassword ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'" :aria-pressed="showNewPassword" class="absolute inset-y-0 right-2 z-10 flex cursor-pointer items-center px-1 text-slate-400 transition hover:text-white" @click.prevent.stop="showNewPassword = !showNewPassword">
                  <svg v-if="!showNewPassword" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <svg v-else aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c6 0 9.5 7 9.5 7a13.4 13.4 0 0 1-3.2 4.1M6.6 6.6C4.1 8.3 2.5 10.7 2.5 12c0 0 3.5 7 9.5 7 1.2 0 2.4-.3 3.4-.8" />
                  </svg>
                </button>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button :disabled="accountSaving" class="rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:cursor-wait disabled:opacity-50">
                {{ accountSaving ? 'Guardando…' : 'Actualizar credenciales' }}
              </button>
              <span v-if="accountMessage" class="text-xs text-emerald-400">{{ accountMessage }}</span>
              <span v-if="accountError" class="text-xs text-rose-400">{{ accountError }}</span>
            </div>
          </form>
        </section>
      </template>
    </div>
  </main>
</template>
