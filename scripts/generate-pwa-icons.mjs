import sharp from 'sharp'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../public/keepit-icon.svg', import.meta.url))
const icons = [
  [192, '../public/pwa-192.png'],
  [512, '../public/pwa-512.png'],
  [512, '../public/pwa-512-maskable.png'],
  [180, '../public/apple-touch-icon.png']
]

await Promise.all(icons.map(([size, path]) => sharp(source)
  .resize(size, size)
  .png()
  .toFile(fileURLToPath(new URL(path, import.meta.url)))))
