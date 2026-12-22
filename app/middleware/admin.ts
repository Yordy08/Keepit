export default defineNuxtRouteMiddleware(async () => {
  try {
    const session = await $fetch<{ configured: boolean, authenticated: boolean }>('/api/admin/session')
    if (!session.authenticated) return navigateTo('/login')
  } catch {
    return navigateTo('/login')
  }
})
