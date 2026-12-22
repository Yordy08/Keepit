import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@vite-pwa/nuxt'],
  pwa: {
    registerType: 'autoUpdate',
    includeAssets: ['favicon.ico', 'keepit-icon.svg', 'apple-touch-icon.png'],
    manifest: {
      id: '/',
      name: 'Keepit · Galería privada',
      short_name: 'Keepit',
      description: 'Tu espacio privado para conservar fotos y videos.',
      lang: 'es',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0b0d12',
      theme_color: '#0b0d12',
      icons: [
        { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    },
    client: {
      installPrompt: true
    },
    generateSW: {
      cleanupOutdatedCaches: true,
      navigateFallbackDenylist: [/^\/api\//]
    },
    devOptions: {
      enabled: false
    }
  },
  nitro: {
    externals: {
      inline: ['file-type', 'strtok3', '@tokenizer/token', '@tokenizer/inflate']
    }
  },
  css: ['~/assets/css/main.css', 'sweetalert2/dist/sweetalert2.min.css'],
  vite: {
    plugins: [tailwindcss()]
  },
  runtimeConfig: {
    mongodbUri: '',
    sessionPassword: '',
    adminPassword: '',
    cloudinaryCloudName: '',
    cloudinaryApiKey: '',
    cloudinaryApiSecret: '',
    r2AccountId: '',
    r2AccessKeyId: '',
    r2SecretAccessKey: '',
    r2Bucket: '',
    r2Endpoint: '',
    uploadTempDir: '.data/uploads',
    uploadMaxFileBytes: 4_000_000,
    uploadDirectMaxFileBytes: 100_000_000,
    ffprobePath: '',
    geocodingProvider: '',
    geocodingApiKey: '',
    public: {
      appName: 'Keepit'
    }
  }
})
