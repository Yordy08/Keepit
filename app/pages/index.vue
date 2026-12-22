<script setup lang="ts">
type GalleryItem = {
  id: string
  name: string
  type: 'image' | 'video'
  format: string
  size: number
  url: string
  uploadedAt: string
  capturedAt?: string
  groupDate?: string | null
  deletedAt?: string
  albumId?: string | null
}
type View = 'Fotos' | 'Videos' | 'Álbumes' | 'Papelera'
type Group<T> = { key: string, label: string, items: T[] }
type AlbumChoice = { id: string, name: string, count: number }

const gallery = ref<GalleryItem[]>([])
const trashItems = ref<GalleryItem[]>([])
const albums = ref<AlbumChoice[]>([])
const loading = ref(true)
const error = ref('')
const authenticated = ref(false)
const view = ref<View>('Fotos')
const selectedYear = ref<number | null>(null)
const selectedMonth = ref<number | null>(null)
const selectedUndated = ref(false)
const dayFilter = ref<'Todo' | 'Fotos' | 'Videos'>('Todo')
const selected = ref<GalleryItem | null>(null)
const selectedIds = ref<string[]>([])
const viewerMenuOpen = ref(false)
const deleting = ref(false)
let longPressTimer: ReturnType<typeof setTimeout> | undefined
let longPressedId = ''
let viewerTouchStartX: number | null = null
const galleryCrumbs = useState<string[]>('gallery-breadcrumbs', () => [])
const monthFormatter = new Intl.DateTimeFormat('es', { month: 'long' })

const filteredGallery = computed(() => (view.value === 'Papelera' ? trashItems.value : gallery.value).filter(item =>
  view.value === 'Fotos' ? item.type === 'image' : view.value === 'Videos' ? item.type === 'video' : true
))

function captureDate(item: GalleryItem) {
  if (item.groupDate) {
    const date = new Date(`${item.groupDate}T12:00:00`)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (!item.capturedAt) return null
  const date = new Date(item.capturedAt)
  return Number.isNaN(date.getTime()) ? null : date
}

function dateForInput(item?: GalleryItem) {
  if (item?.groupDate) return item.groupDate
  const date = item?.capturedAt ? new Date(item.capturedAt) : new Date()
  if (Number.isNaN(date.getTime())) return new Date().toLocaleDateString('en-CA')
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const undatedItems = computed(() => filteredGallery.value.filter(item => !captureDate(item)))

const years = computed<Group<GalleryItem>[]>(() => {
  const groups = new Map<string, GalleryItem[]>()
  for (const item of filteredGallery.value) {
    const date = captureDate(item)
    if (!date) continue
    const key = String(date.getFullYear())
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const result = [...groups.entries()].map(([key, items]) => ({ key, label: key, items }))
  if (undatedItems.value.length) {
    result.push({ key: 'undated', label: '', items: undatedItems.value })
  }
  return result.sort((a, b) => a.key === 'undated' ? 1 : b.key === 'undated' ? -1 : Number(b.key) - Number(a.key))
})

const months = computed<Group<GalleryItem>[]>(() => {
  if (selectedYear.value === null) return []
  const groups = new Map<string, GalleryItem[]>()
  for (const item of filteredGallery.value) {
    const date = captureDate(item)
    if (!date) continue
    if (date.getFullYear() !== selectedYear.value) continue
    const key = String(date.getMonth())
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.entries()].map(([key, items]) => ({
    key,
    label: monthFormatter.format(new Date(selectedYear.value!, Number(key), 1)),
    items
  })).sort((a, b) => Number(b.key) - Number(a.key))
})

const monthItems = computed(() => filteredGallery.value.filter(item => {
  if (selectedYear.value === null || selectedMonth.value === null) return false
  const date = captureDate(item)
  if (!date) return false
  return date.getFullYear() === selectedYear.value && date.getMonth() === selectedMonth.value
}))

const days = computed<Group<GalleryItem>[]>(() => {
  const groups = new Map<string, GalleryItem[]>()
  for (const item of monthItems.value) {
    const date = captureDate(item)
    if (!date) continue
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.entries()].map(([key, items]) => {
    const date = captureDate(items[0])!
    return { key, label: new Intl.DateTimeFormat('es', { day: '2-digit', month: 'long', year: 'numeric' }).format(date), items }
  }).sort((a, b) => b.key.localeCompare(a.key))
})

const displayedDays = computed(() => (selectedUndated.value
  ? [{ key: 'undated', label: '', items: undatedItems.value }]
  : days.value).map(group => ({
  ...group,
  items: dayFilter.value === 'Fotos' ? group.items.filter(item => item.type === 'image')
    : dayFilter.value === 'Videos' ? group.items.filter(item => item.type === 'video') : group.items
})).filter(group => group.items.length))
const viewerItems = computed(() => displayedDays.value.flatMap(day => day.items))
const visibleMedia = computed(() => displayedDays.value.flatMap(day => day.items))
const someVisibleSelected = computed(() => visibleMedia.value.some(item => selectedIds.value.includes(item.id)))
const allVisibleSelected = computed(() => visibleMedia.value.length > 0
  && visibleMedia.value.every(item => selectedIds.value.includes(item.id)))

function toggleSelectAllVisible() {
  const visibleIds = new Set(visibleMedia.value.map(item => item.id))
  if (allVisibleSelected.value) {
    selectedIds.value = selectedIds.value.filter(id => !visibleIds.has(id))
  } else {
    selectedIds.value = [...new Set([...selectedIds.value, ...visibleIds])]
  }
}

const monthName = computed(() => selectedMonth.value === null ? '' : monthFormatter.format(new Date(selectedYear.value!, selectedMonth.value, 1)))
const currentCount = computed(() => selectedUndated.value ? undatedItems.value.length
  : selectedMonth.value !== null ? monthItems.value.length
    : selectedYear.value !== null ? months.value.reduce((sum, month) => sum + month.items.length, 0)
      : years.value.reduce((sum, year) => sum + year.items.length, 0))

function setYear(year: number) {
  clearMultiSelection()
  selectedUndated.value = false
  selectedYear.value = year
  selectedMonth.value = null
  syncCrumbs()
}
function setMonth(month: number) {
  clearMultiSelection()
  selectedMonth.value = month
  syncCrumbs()
}
function goYears() {
  clearMultiSelection()
  selectedUndated.value = false
  selectedYear.value = null
  selectedMonth.value = null
  syncCrumbs()
}
function goMonths() {
  clearMultiSelection()
  selectedMonth.value = null
  syncCrumbs()
}
function syncCrumbs() {
  galleryCrumbs.value = selectedUndated.value ? [] : selectedYear.value === null ? [] : selectedMonth.value === null
    ? [String(selectedYear.value)]
    : [String(selectedYear.value), monthName.value]
}
function setUndated() {
  clearMultiSelection()
  selectedUndated.value = true
  selectedYear.value = null
  selectedMonth.value = null
  syncCrumbs()
}
function updateView(next: View) {
  clearMultiSelection()
  view.value = next
  if (next === 'Papelera') void loadTrash()
  goYears()
}
async function loadTrash() {
  try {
    trashItems.value = await $fetch<GalleryItem[]>('/api/media/trash')
  } catch {
    error.value = 'No se pudo cargar la papelera.'
  }
}
function cover(items: GalleryItem[]) {
  return items[0]?.url
}
function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    selected.value = null
    viewerMenuOpen.value = false
    clearMultiSelection()
  } else if (selected.value && event.key === 'ArrowRight') {
    moveViewer(1)
  } else if (selected.value && event.key === 'ArrowLeft') {
    moveViewer(-1)
  }
}

function moveViewer(direction: -1 | 1) {
  if (!selected.value || viewerItems.value.length < 2) return
  const currentIndex = viewerItems.value.findIndex(item => item.id === selected.value?.id)
  if (currentIndex < 0) return
  const nextIndex = (currentIndex + direction + viewerItems.value.length) % viewerItems.value.length
  selected.value = viewerItems.value[nextIndex]
}

function startViewerSwipe(event: TouchEvent) {
  viewerTouchStartX = event.changedTouches[0]?.clientX ?? null
}

function finishViewerSwipe(event: TouchEvent) {
  const startX = viewerTouchStartX
  viewerTouchStartX = null
  const endX = event.changedTouches[0]?.clientX
  if (startX === null || endX === undefined) return
  const distance = endX - startX
  if (Math.abs(distance) < 50) return
  moveViewer(distance < 0 ? 1 : -1)
}

function downloadSelected() {
  if (!selected.value) return
  const link = document.createElement('a')
  link.href = `/api/media/${encodeURIComponent(selected.value.id)}/download`
  link.download = selected.value.name
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  viewerMenuOpen.value = false
}

async function moveSelectedToTrash() {
  if (!selected.value || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const item = selected.value
  const confirmation = await Swal.fire({
    title: '¿Mover a la papelera?',
    text: `${item.name} se moverá a la papelera de Keepit. Podrás restaurarlo mientras permanezca allí.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Mover a papelera',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  try {
    const result = await $fetch<{ deletedAt: string }>(`/api/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
    gallery.value = gallery.value.filter(media => media.id !== item.id)
    trashItems.value.unshift({ ...item, deletedAt: result.deletedAt })
    selected.value = null
    viewerMenuOpen.value = false
    await Swal.fire({
      toast: true,
      position: 'top-end',
      timer: 2800,
      showConfirmButton: false,
      icon: 'success',
      title: 'Recuerdo movido a la papelera',
      background: '#151922',
      color: '#e2e8f0'
    })
  } catch (error: unknown) {
    await Swal.fire({
      title: 'No se pudo mover',
      text: error instanceof Error ? error.message : 'Ocurrió un error al mover el recuerdo a la papelera.',
      icon: 'error',
      confirmButtonText: 'Entendido',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed'
    })
  } finally {
    deleting.value = false
  }
}

async function restoreSelected() {
  if (!selected.value || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const item = selected.value
  const confirmation = await Swal.fire({
    title: '¿Restaurar recuerdo?',
    text: `${item.name} volverá a tu galería.`,
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Restaurar',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  try {
    await $fetch(`/api/media/${encodeURIComponent(item.id)}/restore`, { method: 'POST' })
    trashItems.value = trashItems.value.filter(media => media.id !== item.id)
    gallery.value.unshift(item)
    selected.value = null
    viewerMenuOpen.value = false
    await Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: 'Recuerdo restaurado', background: '#151922', color: '#e2e8f0' })
  } catch (error: unknown) {
    await Swal.fire({ title: 'No se pudo restaurar', text: error instanceof Error ? error.message : 'Ocurrió un error al restaurar el recuerdo.', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  } finally {
    deleting.value = false
  }
}

async function permanentlyDeleteSelected() {
  if (!selected.value || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const item = selected.value
  const confirmation = await Swal.fire({
    title: 'Eliminar definitivamente',
    text: `Se borrará ${item.name} de Cloudinary, Cloudflare R2 y MongoDB. Esta acción no se puede deshacer.`,
    input: 'text',
    inputLabel: 'Escribe ELIMINAR para confirmar',
    inputPlaceholder: 'ELIMINAR',
    showCancelButton: true,
    confirmButtonText: 'Eliminar definitivamente',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#334155',
    inputValidator: value => value?.trim().toLocaleUpperCase() === 'ELIMINAR'
      ? undefined
      : 'Escribe ELIMINAR para confirmar.'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  try {
    await $fetch(`/api/media/${encodeURIComponent(item.id)}/permanent`, { method: 'DELETE' })
    trashItems.value = trashItems.value.filter(media => media.id !== item.id)
    selected.value = null
    viewerMenuOpen.value = false
    await Swal.fire({
      toast: true,
      position: 'top-end',
      timer: 2600,
      showConfirmButton: false,
      icon: 'success',
      title: 'Recuerdo eliminado definitivamente',
      background: '#151922',
      color: '#e2e8f0'
    })
  } catch (error: unknown) {
    await Swal.fire({
      title: 'No se pudo eliminar por completo',
      text: error instanceof Error ? error.message : 'Comprueba las conexiones con Cloudinary y R2 e inténtalo de nuevo.',
      icon: 'error',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed'
    })
  } finally {
    deleting.value = false
  }
}

async function createAlbumPrompt(Swal: typeof import('sweetalert2').default) {
  const result = await Swal.fire({
    title: 'Crear álbum',
    input: 'text',
    inputLabel: 'Nombre del álbum',
    inputPlaceholder: 'Ej. Viajes',
    inputAttributes: { maxlength: '80', autocapitalize: 'words' },
    showCancelButton: true,
    confirmButtonText: 'Crear',
    cancelButtonText: 'Cancelar',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155',
    inputValidator: value => !value?.trim() ? 'Escribe un nombre para el álbum.' : undefined
  })
  if (!result.isConfirmed || typeof result.value !== 'string') return null
  try {
    const album = await $fetch<AlbumChoice>('/api/albums', { method: 'POST', body: { name: result.value } })
    albums.value.push(album)
    return album
  } catch (error: unknown) {
    await Swal.fire({
      title: 'No se pudo crear el álbum',
      text: error instanceof Error ? error.message : 'Ocurrió un error.',
      icon: 'error',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed'
    })
    return null
  }
}

async function chooseAlbumForMove(Swal: typeof import('sweetalert2').default) {
  try {
    albums.value = await $fetch<AlbumChoice[]>('/api/albums')
  } catch {
    await Swal.fire({ title: 'No se pudieron cargar los álbumes', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
    return null
  }

  if (!albums.value.length) {
    const result = await Swal.fire({
      title: 'Aún no tienes álbumes',
      text: 'Crea un álbum para organizar estos recuerdos.',
      icon: 'info',
      showCancelButton: true,
      confirmButtonText: 'Crear álbum',
      cancelButtonText: 'Cancelar',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed',
      cancelButtonColor: '#334155'
    })
    return result.isConfirmed ? createAlbumPrompt(Swal) : null
  }

  const result = await Swal.fire({
    title: 'Mover a un álbum',
    input: 'select',
    inputOptions: Object.fromEntries(albums.value.map(album => [album.id, `${album.name} (${album.count})`])),
    inputPlaceholder: 'Selecciona un álbum',
    showCancelButton: true,
    showDenyButton: true,
    confirmButtonText: 'Mover',
    denyButtonText: 'Crear álbum',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    denyButtonColor: '#334155',
    cancelButtonColor: '#334155',
    inputValidator: value => !value ? 'Selecciona un álbum.' : undefined
  })
  if (result.isConfirmed && typeof result.value === 'string') {
    return albums.value.find(album => album.id === result.value) ?? null
  }
  return result.isDenied ? createAlbumPrompt(Swal) : null
}

async function moveSelectedToAlbum() {
  if (!selected.value || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const chosenAlbum = await chooseAlbumForMove(Swal)
  if (!chosenAlbum || !selected.value) return
  if (selected.value.albumId === chosenAlbum.id) {
    viewerMenuOpen.value = false
    await Swal.fire({ toast: true, position: 'top-end', timer: 1800, showConfirmButton: false, icon: 'info', title: 'Ya está en ese álbum', background: '#151922', color: '#e2e8f0' })
    return
  }

  deleting.value = true
  try {
    await $fetch(`/api/media/${encodeURIComponent(selected.value.id)}/album`, {
      method: 'PUT',
      body: { albumId: chosenAlbum.id }
    })
    const previousAlbum = albums.value.find(album => album.id === selected.value?.albumId)
    if (previousAlbum) previousAlbum.count = Math.max(0, previousAlbum.count - 1)
    selected.value.albumId = chosenAlbum.id
    chosenAlbum.count++
    selected.value = null
    viewerMenuOpen.value = false
    await Swal.fire({
      toast: true,
      position: 'top-end',
      timer: 2400,
      showConfirmButton: false,
      icon: 'success',
      title: `Movido a ${chosenAlbum.name}`,
      background: '#151922',
      color: '#e2e8f0'
    })
  } catch (error: unknown) {
    await Swal.fire({
      title: 'No se pudo mover el recuerdo',
      text: error instanceof Error ? error.message : 'Ocurrió un error.',
      icon: 'error',
      background: '#151922',
      color: '#e2e8f0',
      confirmButtonColor: '#7c3aed'
    })
  } finally {
    deleting.value = false
  }
}

async function moveSelectedToGroup() {
  if (!selected.value || deleting.value) return
  const item = selected.value
  const { default: Swal } = await import('sweetalert2')
  const result = await Swal.fire({
    title: 'Mover a grupo',
    text: 'Elige la fecha que se usará para agrupar este recuerdo por año, mes y día. La fecha original se conserva.',
    input: 'date',
    inputValue: dateForInput(item),
    showCancelButton: true,
    confirmButtonText: 'Guardar grupo',
    cancelButtonText: 'Cancelar',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155',
    inputValidator: value => !value ? 'Selecciona una fecha.' : undefined
  })
  if (!result.isConfirmed || typeof result.value !== 'string') return

  deleting.value = true
  try {
    await $fetch(`/api/media/${encodeURIComponent(item.id)}/group`, {
      method: 'PUT',
      body: { date: result.value }
    })
    item.groupDate = result.value
    const galleryItem = gallery.value.find(media => media.id === item.id)
    if (galleryItem) galleryItem.groupDate = result.value
    selected.value = null
    viewerMenuOpen.value = false
    await Swal.fire({ toast: true, position: 'top-end', timer: 2400, showConfirmButton: false, icon: 'success', title: `Asignado al grupo ${result.value.slice(0, 4)}`, background: '#151922', color: '#e2e8f0' })
  } catch {
    await Swal.fire({ title: 'No se pudo mover al grupo', text: 'Inténtalo de nuevo.', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  } finally {
    deleting.value = false
  }
}

function cancelLongPress() {
  if (longPressTimer) clearTimeout(longPressTimer)
  longPressTimer = undefined
}

function startLongPress(event: PointerEvent, item: GalleryItem) {
  cancelLongPress()
  longPressedId = ''
  if (event.pointerType !== 'touch') return
  longPressTimer = setTimeout(() => {
    longPressedId = item.id
    if (!selectedIds.value.includes(item.id)) selectedIds.value = [...selectedIds.value, item.id]
  }, 480)
}

function toggleSelected(item: GalleryItem) {
  selectedIds.value = selectedIds.value.includes(item.id)
    ? selectedIds.value.filter(id => id !== item.id)
    : [...selectedIds.value, item.id]
}

function openOrSelect(item: GalleryItem) {
  if (longPressedId === item.id) {
    longPressedId = ''
    return
  }
  if (selectedIds.value.length) {
    toggleSelected(item)
    return
  }
  selected.value = item
  viewerMenuOpen.value = false
}

function clearMultiSelection() {
  selectedIds.value = []
  longPressedId = ''
  cancelLongPress()
}

const selectedMedia = computed(() => (view.value === 'Papelera' ? trashItems.value : gallery.value)
  .filter(item => selectedIds.value.includes(item.id)))

async function moveManyToAlbum() {
  if (!selectedMedia.value.length || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const chosenAlbum = await chooseAlbumForMove(Swal)
  if (!chosenAlbum) return

  deleting.value = true
  const movedIds: string[] = []
  try {
    for (const item of selectedMedia.value) {
      if (item.albumId === chosenAlbum.id) {
        movedIds.push(item.id)
        continue
      }
      await $fetch(`/api/media/${encodeURIComponent(item.id)}/album`, {
        method: 'PUT',
        body: { albumId: chosenAlbum.id }
      })
      const previousAlbum = albums.value.find(album => album.id === item.albumId)
      if (previousAlbum) previousAlbum.count = Math.max(0, previousAlbum.count - 1)
      item.albumId = chosenAlbum.id
      chosenAlbum.count++
      movedIds.push(item.id)
    }
    clearMultiSelection()
    await Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: `${movedIds.length} recuerdos movidos a ${chosenAlbum.name}`, background: '#151922', color: '#e2e8f0' })
  } catch (error: unknown) {
    selectedIds.value = selectedIds.value.filter(id => !movedIds.includes(id))
    await Swal.fire({ title: 'Movimiento incompleto', text: error instanceof Error ? error.message : 'Algunos recuerdos no se pudieron mover.', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  } finally {
    deleting.value = false
  }
}

async function moveManyToGroup() {
  if (!selectedMedia.value.length || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const result = await Swal.fire({
    title: 'Mover recuerdos a grupo',
    text: 'La fecha elegida se usará para agrupar los recuerdos seleccionados por año, mes y día. Sus fechas originales se conservarán.',
    input: 'date',
    inputValue: dateForInput(selectedMedia.value[0]),
    showCancelButton: true,
    confirmButtonText: 'Guardar grupo',
    cancelButtonText: 'Cancelar',
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155',
    inputValidator: value => !value ? 'Selecciona una fecha.' : undefined
  })
  if (!result.isConfirmed || typeof result.value !== 'string') return

  deleting.value = true
  const items = [...selectedMedia.value]
  let moved = 0
  try {
    for (const item of items) {
      await $fetch(`/api/media/${encodeURIComponent(item.id)}/group`, {
        method: 'PUT',
        body: { date: result.value }
      })
      item.groupDate = result.value
      moved++
    }
    clearMultiSelection()
    await Swal.fire({ toast: true, position: 'top-end', timer: 2400, showConfirmButton: false, icon: 'success', title: `${moved} recuerdos asignados al grupo ${result.value.slice(0, 4)}`, background: '#151922', color: '#e2e8f0' })
  } catch {
    selectedIds.value = selectedIds.value.filter(id => !items.slice(0, moved).some(item => item.id === id))
    await Swal.fire({ title: 'Movimiento incompleto', text: 'Algunos recuerdos no se pudieron mover al grupo.', icon: 'error', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
  } finally {
    deleting.value = false
  }
}

async function moveManyToTrash() {
  if (!selectedMedia.value.length || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const items = [...selectedMedia.value]
  const confirmation = await Swal.fire({
    title: `¿Mover ${items.length} recuerdos a la papelera?`,
    text: 'Podrás restaurarlos desde la papelera.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Mover a papelera',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  const failedIds: string[] = []
  try {
    for (const item of items) {
      try {
        const result = await $fetch<{ deletedAt: string }>(`/api/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        gallery.value = gallery.value.filter(media => media.id !== item.id)
        trashItems.value.unshift({ ...item, deletedAt: result.deletedAt })
      } catch {
        failedIds.push(item.id)
      }
    }
    selectedIds.value = failedIds
    if (failedIds.length) {
      await Swal.fire({ title: 'Algunos recuerdos no se movieron', text: `${items.length - failedIds.length} de ${items.length} se movieron a la papelera.`, icon: 'warning', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
    } else {
      await Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: `${items.length} recuerdos movidos a la papelera`, background: '#151922', color: '#e2e8f0' })
    }
  } finally {
    deleting.value = false
  }
}

async function restoreManyFromTrash() {
  if (!selectedMedia.value.length || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const items = [...selectedMedia.value]
  const confirmation = await Swal.fire({
    title: `¿Restaurar ${items.length} recuerdos?`,
    text: 'Volverán a aparecer en tu galería.',
    icon: 'question',
    showCancelButton: true,
    confirmButtonText: 'Restaurar',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#7c3aed',
    cancelButtonColor: '#334155'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  const failedIds: string[] = []
  try {
    for (const item of items) {
      try {
        await $fetch(`/api/media/${encodeURIComponent(item.id)}/restore`, { method: 'POST' })
        trashItems.value = trashItems.value.filter(media => media.id !== item.id)
        const { deletedAt: _deletedAt, ...restored } = item
        gallery.value.unshift(restored)
      } catch {
        failedIds.push(item.id)
      }
    }
    selectedIds.value = failedIds
    if (failedIds.length) {
      await Swal.fire({ title: 'Restauración incompleta', text: `${items.length - failedIds.length} de ${items.length} recuerdos se restauraron.`, icon: 'warning', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
    } else {
      await Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: `${items.length} recuerdos restaurados`, background: '#151922', color: '#e2e8f0' })
    }
  } finally {
    deleting.value = false
  }
}

async function permanentlyDeleteMany() {
  if (!selectedMedia.value.length || deleting.value) return
  const { default: Swal } = await import('sweetalert2')
  const items = [...selectedMedia.value]
  const confirmation = await Swal.fire({
    title: `Eliminar ${items.length} recuerdos definitivamente`,
    text: 'Se borrarán de Cloudinary, Cloudflare R2 y MongoDB. Esta acción no se puede deshacer.',
    input: 'text',
    inputLabel: 'Escribe ELIMINAR para confirmar',
    inputPlaceholder: 'ELIMINAR',
    showCancelButton: true,
    confirmButtonText: 'Eliminar definitivamente',
    cancelButtonText: 'Cancelar',
    reverseButtons: true,
    background: '#151922',
    color: '#e2e8f0',
    confirmButtonColor: '#dc2626',
    cancelButtonColor: '#334155',
    inputValidator: value => value?.trim().toLocaleUpperCase() === 'ELIMINAR' ? undefined : 'Escribe ELIMINAR para confirmar.'
  })
  if (!confirmation.isConfirmed) return

  deleting.value = true
  const failedIds: string[] = []
  try {
    for (const item of items) {
      try {
        await $fetch(`/api/media/${encodeURIComponent(item.id)}/permanent`, { method: 'DELETE' })
        trashItems.value = trashItems.value.filter(media => media.id !== item.id)
      } catch {
        failedIds.push(item.id)
      }
    }
    selectedIds.value = failedIds
    if (failedIds.length) {
      await Swal.fire({ title: 'Eliminación incompleta', text: `${items.length - failedIds.length} de ${items.length} recuerdos se eliminaron. Los restantes siguen en la papelera.`, icon: 'warning', background: '#151922', color: '#e2e8f0', confirmButtonColor: '#7c3aed' })
    } else {
      await Swal.fire({ toast: true, position: 'top-end', timer: 2600, showConfirmButton: false, icon: 'success', title: `${items.length} recuerdos eliminados definitivamente`, background: '#151922', color: '#e2e8f0' })
    }
  } finally {
    deleting.value = false
  }
}

onMounted(async () => {
  window.addEventListener('keydown', handleKeydown)
  try {
    const session = await $fetch<{ authenticated: boolean }>('/api/admin/session')
    authenticated.value = session.authenticated
    if (session.authenticated) gallery.value = await $fetch<GalleryItem[]>('/api/media')
  } catch {
    error.value = 'No se pudieron cargar los recuerdos.'
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => {
  cancelLongPress()
  window.removeEventListener('keydown', handleKeydown)
  galleryCrumbs.value = []
})
</script>

<template>
  <main class="min-h-[calc(100svh-65px)] bg-[#0b0d12] text-white">
    <div class="mx-auto max-w-7xl px-4 py-5 sm:px-7 sm:py-7">
      <nav aria-label="Vistas de la galería" class="mb-7 flex gap-1 border-b border-white/[0.07]">
        <button v-for="tab in (['Fotos', 'Videos', 'Álbumes', 'Papelera'] as View[])" :key="tab" type="button" class="relative px-4 py-3 text-sm font-medium transition" :class="view === tab ? 'text-violet-200' : 'text-slate-500 hover:text-slate-200'" @click="tab === 'Álbumes' ? navigateTo('/albums') : updateView(tab)">
          {{ tab }}
          <span v-if="view === tab" class="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-violet-400" />
        </button>
      </nav>

      <p v-if="loading" class="rounded-2xl border border-white/[0.07] px-5 py-12 text-center text-sm text-slate-500">Cargando recuerdos…</p>
      <p v-else-if="error" role="alert" class="rounded-2xl border border-rose-400/15 bg-rose-400/[0.04] px-5 py-6 text-sm text-rose-200">{{ error }}</p>
      <section v-else-if="!authenticated" class="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center">
        <p class="text-sm text-slate-400">Inicia sesión para ver tu galería privada.</p>
        <NuxtLink to="/login" class="mt-2 inline-block text-sm font-semibold text-violet-300 hover:text-violet-200">Iniciar sesión</NuxtLink>
      </section>
      <template v-else>
        <div v-if="selectedMonth !== null && selectedYear !== null" class="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <button type="button" class="text-sm font-medium text-slate-400 transition hover:text-white" @click="goMonths">← Volver a {{ selectedMonth === null ? 'años' : 'meses' }}</button>
            <span class="text-slate-700">·</span>
            <h1 class="text-xl font-semibold">{{ monthName }} {{ selectedYear }}</h1>
          </div>
          <div class="flex rounded-lg border border-white/[0.08] bg-white/[0.025] p-1">
            <button v-for="filter in (['Todo', 'Fotos', 'Videos'] as const)" :key="filter" type="button" class="rounded-md px-3 py-1.5 text-xs transition" :class="dayFilter === filter ? 'bg-violet-400/10 text-violet-200' : 'text-slate-500 hover:text-white'" @click="dayFilter = filter">{{ filter }}</button>
          </div>
        </div>
        <div v-else-if="selectedUndated" class="mb-5 flex items-center gap-3">
          <button type="button" class="text-sm font-medium text-slate-400 transition hover:text-white" @click="goYears">← Volver a años</button>
        </div>

        <template v-if="selectedYear === null && !selectedUndated">
          <header class="mb-5">
            <h1 class="text-xl font-semibold tracking-tight sm:text-2xl">{{ view === 'Papelera' ? 'Papelera' : view === 'Álbumes' ? 'Álbumes por año' : 'Años' }}</h1>
            <p class="mt-1 text-sm text-slate-500">{{ currentCount }} {{ currentCount === 1 ? 'recuerdo' : 'recuerdos' }}</p>
          </header>
            <p v-if="!years.length" class="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center text-sm text-slate-500">{{ view === 'Papelera' ? 'La papelera está vacía.' : `Todavía no hay recuerdos ${view === 'Videos' ? 'de video' : view === 'Fotos' ? 'fotográficos' : ''}.` }}</p>
          <div v-else class="grid max-w-5xl grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            <button v-for="year in years" :key="year.key" type="button" class="group relative w-full max-w-[260px] text-left" @click="year.key === 'undated' ? setUndated() : setYear(Number(year.key))">
              <div class="relative aspect-square">
                <div class="absolute inset-x-2 top-1.5 h-[calc(100%-0.25rem)] rotate-3 rounded-2xl border border-white/[0.07] bg-[#171a23] transition duration-300 group-hover:rotate-2 group-hover:-translate-y-1" />
                <div class="absolute inset-x-1 top-0.5 h-[calc(100%-0.25rem)] -rotate-2 rounded-2xl border border-white/[0.08] bg-[#141720] transition duration-300 group-hover:-rotate-3 group-hover:-translate-y-1" />
                <div class="absolute inset-0 overflow-hidden rounded-2xl border border-white/10 bg-[#11141b] shadow-lg transition duration-300 group-hover:-translate-y-1 group-hover:rotate-[-1deg] group-hover:border-violet-300/25">
                  <img v-if="cover(year.items)" :src="cover(year.items)" :alt="year.label ? `Recuerdos de ${year.label}` : 'Recuerdos'" loading="lazy" class="size-full object-cover object-top">
                </div>
              </div>
              <div class="px-1 pt-2.5">
                <p v-if="year.label" class="font-semibold text-slate-100">{{ year.label }}</p>
                <p class="mt-0.5 text-xs tabular-nums text-slate-500">{{ year.items.length }} {{ year.items.length === 1 ? 'elemento' : 'elementos' }}<span v-if="year.key !== 'undated'"> · {{ new Set(year.items.map(item => captureDate(item)!.getMonth())).size }} meses</span></p>
              </div>
            </button>
          </div>
        </template>

        <template v-else-if="selectedYear !== null && selectedMonth === null">
          <div class="mb-5 flex items-center gap-3">
            <button type="button" class="text-sm font-medium text-slate-400 transition hover:text-white" @click="goYears">← Volver a años</button>
            <span class="text-slate-700">·</span>
            <div><h1 class="text-xl font-semibold">{{ selectedYear }}</h1><p class="text-xs text-slate-500">{{ currentCount }} recuerdos</p></div>
          </div>
          <p v-if="!months.length" class="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center text-sm text-slate-500">Este año todavía no tiene recuerdos.</p>
          <div v-else class="grid max-w-5xl grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            <button v-for="month in months" :key="month.key" type="button" class="group relative w-full max-w-[260px] text-left" @click="setMonth(Number(month.key))">
              <div class="relative aspect-square">
                <div class="absolute inset-x-2 top-1.5 h-[calc(100%-0.25rem)] rotate-3 rounded-2xl border border-white/[0.07] bg-[#171a23] transition duration-300 group-hover:rotate-2 group-hover:-translate-y-1" />
                <div class="absolute inset-x-1 top-0.5 h-[calc(100%-0.25rem)] -rotate-2 rounded-2xl border border-white/[0.08] bg-[#141720] transition duration-300 group-hover:-rotate-3 group-hover:-translate-y-1" />
                <div class="absolute inset-0 overflow-hidden rounded-2xl border border-white/10 bg-[#11141b] shadow-lg transition duration-300 group-hover:-translate-y-1 group-hover:rotate-[-1deg] group-hover:border-violet-300/25">
                  <img v-if="cover(month.items)" :src="cover(month.items)" :alt="`Recuerdos de ${month.label}`" loading="lazy" class="size-full object-cover object-top">
                </div>
              </div>
              <div class="px-1 pt-2.5">
                <p class="font-semibold capitalize text-slate-100">{{ month.label }}</p>
                <p class="mt-0.5 text-xs tabular-nums text-slate-500">{{ month.items.length }} {{ month.items.length === 1 ? 'elemento' : 'elementos' }}</p>
              </div>
            </button>
          </div>
        </template>

        <template v-else>
          <label v-if="selectedIds.length && visibleMedia.length" class="mb-4 inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-sm text-slate-200">
            <input
              type="checkbox"
              class="size-4 accent-violet-500"
              :checked="allVisibleSelected"
              :indeterminate="someVisibleSelected && !allVisibleSelected"
              @change="toggleSelectAllVisible"
            >
            Seleccionar todo lo visible ({{ visibleMedia.length }})
          </label>
          <p v-if="!displayedDays.length" class="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center text-sm text-slate-500">No hay recuerdos para mostrar en este mes.</p>
          <section v-for="day in displayedDays" :key="day.key" class="mb-8">
            <h2 v-if="day.label" class="mb-3 text-sm font-medium capitalize text-slate-300">{{ day.label }}</h2>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              <button
                v-for="item in day.items"
                :key="item.id"
                type="button"
                class="group relative overflow-hidden rounded-2xl border bg-[#11141b] text-left transition hover:border-violet-300/20"
                :class="selectedIds.includes(item.id) ? 'border-violet-400 ring-2 ring-violet-400/60' : 'border-white/[0.08]'"
                :aria-pressed="selectedIds.includes(item.id)"
                @pointerdown="startLongPress($event, item)"
                @pointerup="cancelLongPress"
                @pointercancel="cancelLongPress"
                @pointerleave="cancelLongPress"
                @contextmenu.prevent
                @click="openOrSelect(item)"
              >
                <div class="relative aspect-[4/3] overflow-hidden bg-slate-900">
                  <img v-if="item.type === 'image'" :src="item.url" :alt="item.name" loading="lazy" class="size-full object-contain transition duration-300 group-hover:scale-[1.02]">
                  <video v-else :src="item.url" muted playsinline preload="metadata" class="size-full object-contain" />
                  <span v-if="item.type === 'video'" class="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-1 text-[10px] font-semibold uppercase text-white">{{ item.format }}</span>
                  <span v-if="selectedIds.includes(item.id)" class="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border border-white/30 bg-violet-500 text-white shadow-lg">
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" class="size-4"><path d="m3.5 8 3 3 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </span>
                </div>
              </button>
            </div>
          </section>
        </template>
      </template>
    </div>

    <div v-if="selectedIds.length" class="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#11141b]/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-12px_35px_rgba(0,0,0,0.35)] backdrop-blur-xl">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 sm:px-3">
        <div class="flex items-center gap-3">
          <span class="flex size-8 items-center justify-center rounded-full bg-violet-400/10 text-xs font-semibold tabular-nums text-violet-200">{{ selectedIds.length }}</span>
          <span class="text-sm font-medium text-slate-200">{{ selectedIds.length === 1 ? 'recuerdo seleccionado' : 'recuerdos seleccionados' }}</span>
          <button type="button" class="text-xs text-slate-500 transition hover:text-white" @click="clearMultiSelection">Cancelar</button>
        </div>
        <div v-if="view !== 'Papelera'" class="flex items-center gap-2">
          <button type="button" :disabled="deleting" class="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-50" @click="moveManyToAlbum">
            Mover a álbum
          </button>
          <button type="button" :disabled="deleting" class="rounded-lg border border-violet-400/20 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-400/10 disabled:opacity-50" @click="moveManyToGroup">
            Mover a grupo
          </button>
          <button type="button" :disabled="deleting" class="rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50" @click="moveManyToTrash">
            {{ deleting ? 'Procesando…' : 'Eliminar' }}
          </button>
        </div>
        <div v-else class="flex items-center gap-2">
          <button type="button" :disabled="deleting" class="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-50" @click="restoreManyFromTrash">
            {{ deleting ? 'Procesando…' : 'Restaurar' }}
          </button>
          <button type="button" :disabled="deleting" class="rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50" @click="permanentlyDeleteMany">
            Eliminar definitivamente
          </button>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="selected" class="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" :aria-label="selected.name" @click.self="selected = null" @touchstart.passive="startViewerSwipe" @touchend.passive="finishViewerSwipe">
        <div class="absolute right-4 top-4 flex items-center gap-2">
          <div class="relative">
            <button type="button" aria-label="Más opciones" :aria-expanded="viewerMenuOpen" class="rounded-full border border-white/15 bg-white/[0.06] p-2.5 text-white transition hover:bg-white/10" @click="viewerMenuOpen = !viewerMenuOpen">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" class="size-5"><circle cx="4" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/></svg>
            </button>
            <div v-if="viewerMenuOpen" class="absolute right-0 top-12 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#171a22] p-1.5 shadow-2xl">
              <button type="button" class="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-200 transition hover:bg-white/[0.06]" @click="downloadSelected">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M10 2.8v9m0 0 3.2-3.2M10 11.8 6.8 8.6M3.5 13v2.2A1.3 1.3 0 004.8 16.5h10.4a1.3 1.3 0 001.3-1.3V13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
                Descargar original
              </button>
              <button v-if="view !== 'Papelera'" type="button" :disabled="deleting" class="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-50" @click="moveSelectedToAlbum">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M2.5 5.5A1.5 1.5 0 014 4h4l1.5 1.5H16A1.5 1.5 0 0117.5 7v7A1.5 1.5 0 0116 15.5H4A1.5 1.5 0 012.5 14V5.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 8v5m-2.5-2.5h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                Mover a álbum
              </button>
              <button v-if="view !== 'Papelera'" type="button" :disabled="deleting" class="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-violet-200 transition hover:bg-violet-400/10 disabled:opacity-50" @click="moveSelectedToGroup">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M3 4.5h14M5 2.5v4m10-4v4M4 8h12v8.5H4V8z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 11h2m2 0h2m-6 3h2m2 0h2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                Mover a grupo
              </button>
              <button type="button" :disabled="deleting" class="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition disabled:opacity-50" :class="view === 'Papelera' ? 'text-violet-300 hover:bg-violet-400/10' : 'text-rose-300 hover:bg-rose-400/10'" @click="view === 'Papelera' ? restoreSelected() : moveSelectedToTrash()">
                <svg v-if="view !== 'Papelera'" aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m3.5 0-.7 10.2H5.2L4.5 5.5m3.2 3v4.2m4.6-4.2v4.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <svg v-else aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M3 10a7 7 0 0112-4.9L17 7M17 3v4h-4M17 10a7 7 0 01-12 4.9L3 13m0 4v-4h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                {{ deleting ? 'Procesando…' : view === 'Papelera' ? 'Restaurar recuerdo' : 'Mover a papelera' }}
              </button>
              <button v-if="view === 'Papelera'" type="button" :disabled="deleting" class="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-rose-300 transition hover:bg-rose-400/10 disabled:opacity-50" @click="permanentlyDeleteSelected">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-4"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m3.5 0-.7 10.2H5.2L4.5 5.5m3.2 3v4.2m4.6-4.2v4.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                Eliminar definitivamente
              </button>
            </div>
          </div>
          <button type="button" aria-label="Cerrar visor" class="rounded-full border border-white/15 bg-white/[0.06] p-2.5 text-white hover:bg-white/10" @click="selected = null; viewerMenuOpen = false">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </div>
        <img v-if="selected.type === 'image'" :src="selected.url" :alt="selected.name" class="max-h-[88vh] max-w-full object-contain">
        <video v-else :src="selected.url" controls autoplay playsinline class="max-h-[88vh] max-w-full" />
        <button v-if="viewerItems.length > 1" type="button" aria-label="Recuerdo anterior" class="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-3 text-white transition hover:bg-black/75" @click="moveViewer(-1)">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m12.5 4.5-5 5.5 5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button v-if="viewerItems.length > 1" type="button" aria-label="Siguiente recuerdo" class="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-3 text-white transition hover:bg-black/75" @click="moveViewer(1)">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" class="size-5"><path d="m7.5 4.5 5 5.5-5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    </Teleport>
  </main>
</template>
