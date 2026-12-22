import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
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
    uploadMaxFileBytes: 0,
    ffprobePath: '',
    geocodingProvider: '',
    geocodingApiKey: '',
    public: {
      appName: 'Keepit'
    }
  }
})
