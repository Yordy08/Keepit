# Keepit

Galería privada PWA para conservar, organizar y respaldar fotografías y videos.

## Fases implementadas

### Fase 1 — Base del proyecto

El proyecto base incluye Nuxt 4, Vue 3, TypeScript, Tailwind CSS, Nitro y una conexión reutilizable a MongoDB mediante Mongoose.

### Fase 2 — Conexiones de servicios

El servidor incluye comprobaciones reales de conexión para MongoDB, Cloudinary y Cloudflare R2 en `GET /api/health`. El estado nunca incluye credenciales ni detalles de error que puedan contener información sensible. R2 usa el endpoint estándar de la cuenta si `NUXT_R2_ENDPOINT` se deja vacío.

### Panel de administración

`/admin` ofrece un resumen de Cloudinary y un inventario del bucket R2, preferencias de alertas y una sección para cambiar el usuario o la contraseña de administración. `/login` permite iniciar sesión. Los cambios de credenciales requieren la contraseña actual; las contraseñas nuevas deben tener al menos 12 caracteres. La sesión es una cookie HTTP-only, SameSite Strict y de 12 horas. Las métricas privadas solo se consultan en el backend y se cachean durante 60 segundos.

La Usage API de Cloudinary informa el uso y límites disponibles para la cuenta, pero no necesariamente desglose por tipo de recurso. Las credenciales S3 de R2 permiten enumerar objetos/tamaños; no entregan cuota gratuita, factura ni operaciones de cuenta. Para estas últimas se requiere habilitar Cloudflare Analytics/API Token y configurar sus permisos. El proyecto todavía no tiene catálogo MongoDB de archivos/álbumes/respaldos, por lo que no se habilitan acciones de borrado, restauración, deduplicación ni verificación de copias. No se deben considerar los objetos de R2 un respaldo de Cloudinary hasta poder verificar su correspondencia.

## Requisitos

- Node.js 20 o superior
- npm
- MongoDB local o MongoDB Atlas

## Configuración

1. Configura las variables `NUXT_MONGODB_URI`, `NUXT_CLOUDINARY_*` y `NUXT_R2_*` en tu `.env` local para conectar cada servicio.
2. La carpeta temporal privada predeterminada es `.data/uploads`; en Vercel se usa `/tmp/keepit-uploads`. `NUXT_UPLOAD_MAX_FILE_BYTES` limita la ruta que pasa por Vercel (4.000.000 bytes por defecto) y `NUXT_UPLOAD_DIRECT_MAX_FILE_BYTES` limita la ruta firmada directa a Cloudinary (100.000.000 bytes por defecto). La carga directa sigue necesitando que Keepit autentique el trabajo y cree/verifique el respaldo en R2. Para extraer metadatos de video, instala FFmpeg y configura `NUXT_FFPROBE_PATH` si `ffprobe` no está disponible en el `PATH`.

En la pantalla de carga las imágenes se analizan y, si exceden 4 MB, se optimizan localmente con un Web Worker antes de cualquier envío. Se conserva la resolución y el formato cuando el navegador puede decodificar el original; si el resultado no alcanza el objetivo, la interfaz ofrece la ruta firmada directa a Cloudinary. Los videos no se comprimen. La calidad final depende de los codecs y formatos compatibles con el navegador; HEIC/TIFF y algunas imágenes con transparencia pueden requerir carga directa sin optimización.
3. Instala las dependencias:

   ```powershell
   npm install
   ```

4. Inicia el entorno de desarrollo:

   ```powershell
   npm run dev
   ```

La aplicación estará disponible en `http://localhost:3000`.

## Instalar como aplicación móvil

En producción, sirve Keepit por HTTPS (Vercel lo hace automáticamente). En Android, abre el sitio con Chrome o un navegador compatible y pulsa **Instalar**; si no aparece el aviso, usa el menú del navegador y selecciona **Instalar aplicación**. En iPhone/iPad, abre Keepit en Safari, pulsa **Compartir** y luego **Añadir a pantalla de inicio**.

El service worker actualiza la app y mantiene en caché los recursos de interfaz. La galería, la sesión y las operaciones con archivos necesitan conexión; no se almacenan en caché para proteger la privacidad. Para regenerar iconos: `npm run pwa:icons`.

## Comprobaciones

- `npm run dev`
- `npm run build`
- `npm run postinstall`

## API

- `GET /api/health`: verifica MongoDB, Cloudinary y R2 y devuelve `503` si alguna integración no está configurada o no responde.
- `POST /api/upload/jobs`: crea o recupera un trabajo idempotente autenticado antes de recibir un archivo.
- `PUT /api/upload/jobs/:id`: recibe el archivo en streaming, valida su firma, procesa metadatos, sube a Cloudinary y verifica el SHA-256 del respaldo en R2.
- `POST /api/upload/jobs/:id/allow-duplicates`: autoriza explícitamente guardar un archivo cuyo contenido ya existe.
- `GET /api/media` y `DELETE /api/media/:id`: lista recuerdos activos y los mueve a la papelera recuperable de Cloudinary, R2 y MongoDB.
- `GET /api/media/trash` y `POST /api/media/:id/restore`: consulta y restaura elementos de la papelera.
- `DELETE /api/media/:id/permanent`: elimina definitivamente un elemento de la papelera de Cloudinary, R2 y MongoDB.
- `GET/POST /api/albums` y `PUT /api/albums/:id`: lista, crea y renombra álbumes. `GET /api/albums/:id` devuelve el contenido del álbum; las cargas pueden asociarse con `albumId`.
- Los recuerdos asociados a un álbum aparecen tanto dentro de ese álbum como en su agrupación cronológica general.

La integración de geocodificación se habilitará después de elegir el proveedor y sus límites de uso.

El archivo `.env` local está excluido de Git y no debe compartirse.
