import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { compressImageToWebpDataUrl } from '@/lib/imageWebp'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  CustomizationGroup,
  ItemBadge,
  MenuCategoryId,
  MenuItem,
  MenuItemUpsertPayload,
  TenantConfig,
} from '@/types/domain'

interface MenuManagerPanelProps {
  tenant: TenantConfig
  items: MenuItem[]
  onRefresh?: () => void
}

type CategoryFilter = 'all' | MenuCategoryId
type PhotoMode = 'url' | 'upload'

interface EditableOption {
  id: string
  label: string
  priceDelta: string
}

interface EditableGroup {
  id: string
  label: string
  required: boolean
  options: EditableOption[]
}

const ALL_BADGES: ItemBadge[] = ['Recomendado', 'Sin TACC', 'Veggie']

const CATEGORY_SHORT_LABELS: Record<MenuCategoryId, string> = {
  cafeteria: 'Cafetería',
  jugos: 'Jugos',
  dulce: 'Dulce',
  salado: 'Salado',
}

const CATEGORY_ORDER: MenuCategoryId[] = ['cafeteria', 'jugos', 'dulce', 'salado']

const DIALOG_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

function slugifyId(input: string, fallback: string): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return normalized || fallback
}

function makeTempId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`
}

function estimateDataUrlKb(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) return null
  const b64 = dataUrl.slice(commaIdx + 1)
  if (!b64) return null
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  const bytes = Math.max(0, Math.floor((b64.length * 3) / 4) - padding)
  return formatKb(bytes)
}

function toEditableGroups(groups?: CustomizationGroup[]): EditableGroup[] {
  if (!groups || groups.length === 0) return []
  return groups.map((g) => ({
    id: g.id,
    label: g.label,
    required: Boolean(g.required),
    options: g.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      priceDelta: String(opt.priceDelta ?? 0),
    })),
  }))
}

function sanitizeGroups(groups: EditableGroup[]): CustomizationGroup[] {
  const usedGroupIds = new Set<string>()
  const result: CustomizationGroup[] = []

  groups.forEach((group, gIdx) => {
    const cleanLabel = group.label.trim()
    if (!cleanLabel) return

    const usedOptionIds = new Set<string>()
    const options = group.options
      .map((opt, oIdx) => {
        const optLabel = opt.label.trim()
        if (!optLabel) return null
        const parsedDelta = Number(opt.priceDelta)
        const priceDelta = Number.isFinite(parsedDelta) ? Math.max(0, Math.round(parsedDelta)) : 0
        const baseOptId = opt.id.startsWith('tmp-opt-')
          ? slugifyId(optLabel, `opcion-${oIdx + 1}`)
          : opt.id
        let uniqueOptId = baseOptId
        let suffix = 2
        while (usedOptionIds.has(uniqueOptId)) {
          uniqueOptId = `${baseOptId}-${suffix++}`
        }
        usedOptionIds.add(uniqueOptId)
        return {
          id: uniqueOptId,
          label: optLabel,
          priceDelta,
        }
      })
      .filter((o): o is NonNullable<typeof o> => o !== null)

    if (options.length === 0) return

    const baseGroupId = group.id.startsWith('tmp-grp-')
      ? slugifyId(cleanLabel, `grupo-${gIdx + 1}`)
      : group.id
    let uniqueGroupId = baseGroupId
    let suffix = 2
    while (usedGroupIds.has(uniqueGroupId)) {
      uniqueGroupId = `${baseGroupId}-${suffix++}`
    }
    usedGroupIds.add(uniqueGroupId)

    result.push({
      id: uniqueGroupId,
      label: cleanLabel,
      required: group.required,
      options,
    })
  })

  return result
}

function buildItemTags(
  name: string,
  category: MenuCategoryId,
  badges: ItemBadge[],
  existingTags?: string[]
): string[] {
  if (existingTags && existingTags.length > 0) {
    return existingTags
  }
  const tokens = [
    ...name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3),
    category,
    ...badges.map((b) =>
      b
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
    ),
  ]
  return Array.from(new Set(tokens)).slice(0, 10)
}

export function MenuManagerPanel({ tenant, items, onRefresh }: MenuManagerPanelProps) {
  const prefersReducedMotion = useReducedMotion()
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all')

  // Estado optimista de stock y acciones por producto
  const [optimisticStock, setOptimisticStock] = useState<Record<string, boolean>>({})
  const [busyStockId, setBusyStockId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({})
  const [feedback, setFeedback] = useState<{
    id: number
    ok: boolean
    text: string
  } | null>(null)

  // Modal Crear / Editar Producto
  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null)
  const [name, setName] = useState('')
  const [category, setCategory] = useState<MenuCategoryId>('cafeteria')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [prepMinutes, setPrepMinutes] = useState('5')
  const [badges, setBadges] = useState<ItemBadge[]>([])
  const [inStock, setInStock] = useState(true)
  const [photoMode, setPhotoMode] = useState<PhotoMode>('url')
  const [image, setImage] = useState('')
  const [compressedMeta, setCompressedMeta] = useState<{
    bytes: number
    width: number
    height: number
  } | null>(null)
  const [compressing, setCompressing] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [groups, setGroups] = useState<EditableGroup[]>([])
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const feedbackTimerRef = useRef<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  // Limpiar overrides optimistas cuando el estado sincronizado ya coincide
  useEffect(() => {
    setOptimisticStock((prev) => {
      const entries = Object.entries(prev)
      if (entries.length === 0) return prev
      const next: Record<string, boolean> = {}
      let changed = false
      for (const [id, desired] of entries) {
        const synced = items.find((i) => i.id === id)
        if (!synced || (synced.inStock ?? true) === desired) {
          changed = true
        } else {
          next[id] = desired
        }
      }
      return changed ? next : prev
    })
  }, [items])

  useEffect(() => {
    if (!modalOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        setModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [modalOpen, saving])

  const showFeedback = (ok: boolean, text: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
    }
    setFeedback({ id: Date.now(), ok, text })
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null)
      feedbackTimerRef.current = null
    }, 3400)
  }

  const categoryLabels = useMemo(() => {
    const map: Record<MenuCategoryId, string> = { ...CATEGORY_SHORT_LABELS }
    for (const cat of tenant.categories) {
      map[cat.id] = cat.label
    }
    return map
  }, [tenant.categories])

  const resolvedItems = useMemo(() => {
    return [...items]
      .map((item) => ({
        ...item,
        effectiveInStock:
          item.id in optimisticStock ? optimisticStock[item.id] : item.inStock !== false,
      }))
      .sort((a, b) => {
        const sortDiff = (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999)
        if (sortDiff !== 0) return sortDiff
        return a.name.localeCompare(b.name, 'es')
      })
  }, [items, optimisticStock])

  const summary = useMemo(() => {
    const total = resolvedItems.length
    const available = resolvedItems.filter((i) => i.effectiveInStock).length
    const outOfStock = total - available
    const byCategory: Record<MenuCategoryId, number> = {
      cafeteria: 0,
      jugos: 0,
      dulce: 0,
      salado: 0,
    }
    for (const item of resolvedItems) {
      if (item.category in byCategory) {
        byCategory[item.category] += 1
      }
    }
    return { total, available, outOfStock, byCategory }
  }, [resolvedItems])

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return resolvedItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false
      }
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.badges.some((b) => b.toLowerCase().includes(q))
      )
    })
  }, [resolvedItems, categoryFilter, searchQuery])

  const openCreateModal = () => {
    setEditingItem(null)
    setName('')
    setCategory(categoryFilter === 'all' ? 'cafeteria' : categoryFilter)
    setDescription('')
    setPrice('')
    setPrepMinutes('5')
    setBadges([])
    setInStock(true)
    setPhotoMode('url')
    setImage('')
    setCompressedMeta(null)
    setUploadError(null)
    setGroups([])
    setModalError(null)
    setModalOpen(true)
  }

  const openEditModal = (item: MenuItem) => {
    setEditingItem(item)
    setName(item.name)
    setCategory(item.category)
    setDescription(item.description)
    setPrice(String(item.price))
    setPrepMinutes(String(item.prepMinutes || 5))
    setBadges([...(item.badges ?? [])])
    setInStock(item.inStock !== false)
    const isDataImage = item.image.startsWith('data:image/')
    setPhotoMode(isDataImage ? 'upload' : 'url')
    setImage(item.image)
    setCompressedMeta(null)
    setUploadError(null)
    setGroups(toEditableGroups(item.customizationGroups))
    setModalError(null)
    setModalOpen(true)
  }

  const handleToggleStock = async (item: MenuItem, currentInStock: boolean) => {
    if (busyStockId === item.id) return
    const nextStock = !currentInStock
    setBusyStockId(item.id)
    setOptimisticStock((prev) => ({ ...prev, [item.id]: nextStock }))

    try {
      const res = await realtimeStore.toggleMenuItemStock(tenant.id, item.id, nextStock)
      if (!res.ok) {
        setOptimisticStock((prev) => {
          const copy = { ...prev }
          delete copy[item.id]
          return copy
        })
        showFeedback(false, res.error || `No se pudo actualizar el stock de ${item.name}.`)
        return
      }
      showFeedback(
        true,
        nextStock
          ? `${item.name} volvió a estar disponible en la carta.`
          : `${item.name} marcado sin stock por hoy.`
      )
      onRefresh?.()
    } catch {
      setOptimisticStock((prev) => {
        const copy = { ...prev }
        delete copy[item.id]
        return copy
      })
      showFeedback(false, 'Sin conexión al actualizar stock. Intentá de nuevo.')
    } finally {
      setBusyStockId(null)
    }
  }

  const handleDeleteItem = async (item: MenuItem) => {
    if (deletingId === item.id) return
    setDeletingId(item.id)
    try {
      const res = await realtimeStore.deleteMenuItem(tenant.id, item.id)
      if (!res.ok) {
        showFeedback(false, res.error || `No se pudo eliminar ${item.name}.`)
        return
      }
      setConfirmDeleteId(null)
      showFeedback(true, `${item.name} eliminado de la carta.`)
      onRefresh?.()
    } catch {
      showFeedback(false, 'Sin conexión al eliminar el producto.')
    } finally {
      setDeletingId(null)
    }
  }

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setUploadError(null)
    setCompressing(true)
    try {
      const compressed = await compressImageToWebpDataUrl(file, {
        maxWidth: 800,
        maxHeight: 600,
        maxBytes: 90 * 1024,
      })
      setImage(compressed.dataUrl)
      setCompressedMeta({
        bytes: compressed.bytes,
        width: compressed.width,
        height: compressed.height,
      })
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'No pudimos optimizar la imagen. Probá con otro archivo JPG, PNG o WebP.'
      )
    } finally {
      setCompressing(false)
    }
  }

  const toggleBadge = (badge: ItemBadge) => {
    setBadges((prev) =>
      prev.includes(badge) ? prev.filter((b) => b !== badge) : [...prev, badge]
    )
  }

  const addCustomizationGroup = () => {
    setGroups((prev) => [
      ...prev,
      {
        id: makeTempId('tmp-grp'),
        label: '',
        required: true,
        options: [
          {
            id: makeTempId('tmp-opt'),
            label: '',
            priceDelta: '0',
          },
        ],
      },
    ])
  }

  const updateGroup = (groupId: string, patch: Partial<Omit<EditableGroup, 'id' | 'options'>>) => {
    setGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g))
    )
  }

  const removeGroup = (groupId: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== groupId))
  }

  const addOptionToGroup = (groupId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [
                ...g.options,
                {
                  id: makeTempId('tmp-opt'),
                  label: '',
                  priceDelta: '0',
                },
              ],
            }
          : g
      )
    )
  }

  const updateOptionInGroup = (
    groupId: string,
    optionId: string,
    patch: Partial<Omit<EditableOption, 'id'>>
  ) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: g.options.map((opt) =>
                opt.id === optionId ? { ...opt, ...patch } : opt
              ),
            }
          : g
      )
    )
  }

  const removeOptionFromGroup = (groupId: string, optionId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, options: g.options.filter((opt) => opt.id !== optionId) }
          : g
      )
    )
  }

  const handleSaveItem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || compressing) return
    setModalError(null)

    const cleanName = name.trim()
    if (cleanName.length < 2) {
      setModalError('Ingresá el nombre del producto (mínimo 2 caracteres).')
      return
    }

    const numericPrice = Number(price)
    if (price.trim() === '' || !Number.isFinite(numericPrice) || numericPrice < 0) {
      setModalError('Ingresá un precio válido en ARS (0 o mayor).')
      return
    }

    const parsedPrep = Number(prepMinutes)
    const cleanPrepMinutes =
      Number.isFinite(parsedPrep) && parsedPrep >= 1 ? Math.round(parsedPrep) : 5

    const cleanImage = image.trim()
    if (
      cleanImage &&
      !cleanImage.startsWith('/') &&
      !cleanImage.startsWith('https://') &&
      !cleanImage.startsWith('http://') &&
      !cleanImage.startsWith('data:image/webp;base64,')
    ) {
      setModalError(
        'La imagen debe ser una URL (https:// o /images/...) o una foto optimizada en WebP.'
      )
      return
    }

    const sanitizedGroups = sanitizeGroups(groups)

    const payload: MenuItemUpsertPayload = {
      name: cleanName,
      category,
      description: description.trim(),
      price: Math.round(numericPrice),
      image: cleanImage,
      inStock,
      sortOrder: editingItem?.sortOrder,
      customizationGroups: sanitizedGroups,
      badges,
      tags: buildItemTags(cleanName, category, badges, editingItem?.tags),
      prepMinutes: cleanPrepMinutes,
      popularScore: editingItem?.popularScore ?? 78,
    }

    setSaving(true)
    try {
      const res = editingItem
        ? await realtimeStore.updateMenuItem(tenant.id, editingItem.id, payload)
        : await realtimeStore.createMenuItem(tenant.id, payload)

      if (!res.ok) {
        setModalError(res.error || 'No se pudo guardar el producto. Verificá los datos.')
        return
      }

      setModalOpen(false)
      showFeedback(
        true,
        editingItem
          ? `${cleanName} actualizado en la carta.`
          : `${cleanName} agregado a la carta digital.`
      )
      onRefresh?.()
    } catch {
      setModalError('Sin conexión con el servidor al guardar el producto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="menu-manager-panel">
      {/* Cabecera de Carta & Stock */}
      <div className="rounded-2xl border border-border bg-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-editorial text-2xl font-semibold text-foreground">
              Carta & Stock
            </h2>
            <Badge variant="outline" className="tabular-nums">
              {summary.total} {summary.total === 1 ? 'producto' : 'productos'}
            </Badge>
            <Badge variant="free" className="tabular-nums">
              {summary.available} disponibles
            </Badge>
            {summary.outOfStock > 0 && (
              <Badge variant="bill" className="tabular-nums">
                {summary.outOfStock} sin stock
              </Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            Editá precios, descripciones, fotos y opciones en tiempo real. Al pausar un producto,
            se bloquea al instante en las mesas QR.
          </p>
        </div>

        <Button
          type="button"
          size="lg"
          data-testid="menu-add-button"
          onClick={openCreateModal}
          className="w-full sm:w-auto shrink-0"
        >
          <Plus className="size-4" />
          Nuevo producto
        </Button>
      </div>

      {/* Feedback de operaciones */}
      <AnimatePresence mode="wait" initial={false}>
        {feedback && (
          <motion.div
            key={feedback.id}
            role={feedback.ok ? 'status' : 'alert'}
            aria-live="polite"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.14 } }}
            className={cn(
              'rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2.5 shadow-2xs',
              feedback.ok
                ? 'border-status-free/40 bg-free-soft text-status-free'
                : 'border-status-bill/40 bg-bill-soft text-status-bill'
            )}
          >
            {feedback.ok ? (
              <CheckCircle2 className="size-4 shrink-0" />
            ) : (
              <AlertCircle className="size-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Buscador y filtros por categoría */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative w-full md:max-w-sm">
          <Search
            className="size-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="menu-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar café, pastelería, ingredientes…"
            className="flex h-11 w-full rounded-xl border border-border bg-card pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-subtle flex items-center justify-center cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar carta por categoría"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={cn(
              'inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors cursor-pointer select-none',
              categoryFilter === 'all'
                ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                : 'border-border bg-card text-foreground hover:bg-subtle'
            )}
          >
            Todos
            <span className="opacity-80 tabular-nums">({summary.total})</span>
          </button>

          {CATEGORY_ORDER.map((catId) => {
            const active = categoryFilter === catId
            return (
              <button
                key={catId}
                type="button"
                onClick={() => setCategoryFilter(catId)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors cursor-pointer select-none',
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                    : 'border-border bg-card text-foreground hover:bg-subtle'
                )}
              >
                {CATEGORY_SHORT_LABELS[catId]}
                <span className="opacity-80 tabular-nums">({summary.byCategory[catId]})</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Grilla de productos */}
      {filteredItems.length === 0 ? (
        <Card className="p-10 text-center space-y-2.5">
          <UtensilsCrossed className="size-8 mx-auto text-muted-foreground/55" />
          <p className="text-sm font-semibold text-foreground">
            {items.length === 0
              ? 'Todavía no hay productos cargados en esta carta'
              : 'No encontramos productos con ese filtro'}
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {items.length === 0
              ? 'Agregá tu primer café, jugo o pieza de pastelería para empezar a recibir pedidos en las mesas.'
              : 'Probá borrando la búsqueda o cambiando de categoría.'}
          </p>
          {items.length > 0 && (searchQuery || categoryFilter !== 'all') && (
            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('')
                  setCategoryFilter('all')
                }}
              >
                Ver toda la carta
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredItems.map((item) => {
            const isInStock = item.effectiveInStock
            const isToggling = busyStockId === item.id
            const isConfirmingDelete = confirmDeleteId === item.id
            const isDeleting = deletingId === item.id
            const hasValidImage = Boolean(item.image?.trim()) && !brokenImages[item.id]
            const customCount = item.customizationGroups?.length ?? 0

            return (
              <Card
                key={item.id}
                data-testid={`menu-item-card-${item.id}`}
                className={cn(
                  'p-4 flex flex-col justify-between gap-3.5 transition-colors',
                  !isInStock && 'bg-subtle/45 border-border/80'
                )}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {/* Miniatura */}
                  <div
                    className={cn(
                      'size-20 sm:size-22 rounded-xl border border-border bg-subtle overflow-hidden shrink-0 flex items-center justify-center relative',
                      !isInStock && 'grayscale opacity-65'
                    )}
                  >
                    {hasValidImage ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        loading="lazy"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="size-full object-cover"
                      />
                    ) : (
                      <UtensilsCrossed className="size-6 text-muted-foreground/55" />
                    )}
                  </div>

                  {/* Información del producto */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3
                        className={cn(
                          'font-editorial text-base sm:text-lg font-semibold leading-snug',
                          isInStock ? 'text-foreground' : 'text-muted-foreground line-through'
                        )}
                      >
                        {item.name}
                      </h3>
                      <span className="text-sm sm:text-base font-bold tabular-nums text-primary shrink-0">
                        {formatARS(item.price)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="text-[11px]">
                        {categoryLabels[item.category] ?? CATEGORY_SHORT_LABELS[item.category]}
                      </Badge>
                      {!isInStock && (
                        <Badge variant="bill" className="text-[11px]">
                          Sin stock por hoy
                        </Badge>
                      )}
                      {item.badges.map((badge) => (
                        <Badge key={badge} variant="outline" className="text-[11px]">
                          {badge}
                        </Badge>
                      ))}
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        <Clock className="size-3" />
                        {item.prepMinutes} min
                      </span>
                      {customCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <SlidersHorizontal className="size-3" />
                          {customCount} {customCount === 1 ? 'opción' : 'opciones'}
                        </span>
                      )}
                    </div>

                    {item.description && (
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Barra de acciones: Toggle stock 1-toque + Editar + Eliminar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/75">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isInStock}
                    data-testid={`menu-stock-toggle-${item.id}`}
                    disabled={isToggling || isDeleting}
                    onClick={() => void handleToggleStock(item, isInStock)}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                      isInStock
                        ? 'border-status-free/35 bg-free-soft text-status-free hover:border-status-free/60'
                        : 'border-status-bill/35 bg-bill-soft text-status-bill hover:border-status-bill/60'
                    )}
                  >
                    <span
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
                        isInStock ? 'bg-status-free' : 'bg-status-bill/65'
                      )}
                      aria-hidden="true"
                    >
                      <span
                        className={cn(
                          'inline-block size-3.5 rounded-full bg-white shadow-xs transition-transform',
                          isInStock ? 'translate-x-4.5' : 'translate-x-1'
                        )}
                      />
                    </span>
                    {isToggling ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : null}
                    <span>{isInStock ? 'Disponible' : 'Sin stock'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`menu-edit-${item.id}`}
                      disabled={isDeleting}
                      onClick={() => openEditModal(item)}
                      className="min-h-11"
                    >
                      <Pencil className="size-3.5" />
                      Editar
                    </Button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          data-testid={`menu-confirm-delete-${item.id}`}
                          disabled={isDeleting}
                          onClick={() => void handleDeleteItem(item)}
                          className="min-h-11"
                        >
                          {isDeleting ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            'Confirmar'
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-11"
                        >
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-testid={`menu-delete-${item.id}`}
                        disabled={isDeleting}
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Eliminar ${item.name}`}
                        className="min-h-11 text-muted-foreground hover:text-status-bill"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Modal Crear / Editar Producto */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            key="menu-item-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-md p-3 sm:p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-item-modal-title"
            data-testid="menu-item-modal"
            onClick={() => {
              if (!saving) setModalOpen(false)
            }}
          >
            <motion.div
              key="menu-item-modal-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{
                opacity: 0,
                scale: 0.96,
                y: 8,
                transition: { duration: 0.14, ease: 'easeIn' },
              }}
              transition={DIALOG_SPRING}
              className="w-full max-w-2xl max-h-[92dvh] rounded-2xl border border-border bg-card shadow-xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Encabezado modal */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
                <div className="min-w-0">
                  <h2
                    id="menu-item-modal-title"
                    className="font-editorial text-xl sm:text-2xl font-semibold text-foreground truncate"
                  >
                    {editingItem ? `Editar · ${editingItem.name}` : 'Nuevo producto en la carta'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Los cambios se sincronizan al instante con las mesas de {tenant.name}.
                  </p>
                </div>
                <motion.button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  aria-label="Cerrar editor de producto"
                  whileTap={{ scale: 0.94 }}
                  transition={TAP_SPRING}
                  className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  <X className="size-4" />
                </motion.button>
              </div>

              {/* Cuerpo scrollable */}
              <form
                id="menu-item-form"
                onSubmit={(e) => void handleSaveItem(e)}
                className="overflow-y-auto px-5 py-5 space-y-5 flex-1"
                noValidate
              >
                {/* Nombre + Categoría */}
                <div className="grid sm:grid-cols-[1.4fr_1fr] gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="menu-field-name"
                      className="text-xs font-semibold text-foreground"
                    >
                      Nombre del producto *
                    </label>
                    <Input
                      id="menu-field-name"
                      data-testid="menu-input-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej: Flat White, Budín de Limón…"
                      maxLength={80}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="menu-field-category"
                      className="text-xs font-semibold text-foreground"
                    >
                      Categoría *
                    </label>
                    <select
                      id="menu-field-category"
                      data-testid="menu-input-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as MenuCategoryId)}
                      className="flex h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {CATEGORY_ORDER.map((catId) => (
                        <option key={catId} value={catId}>
                          {categoryLabels[catId] ?? CATEGORY_SHORT_LABELS[catId]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Precio + Tiempo prep + Stock */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="menu-field-price"
                      className="text-xs font-semibold text-foreground"
                    >
                      Precio (ARS) *
                    </label>
                    <Input
                      id="menu-field-price"
                      data-testid="menu-input-price"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="Ej: 4800"
                      className="tabular-nums font-semibold"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="menu-field-prep"
                      className="text-xs font-semibold text-foreground"
                    >
                      Preparación (min)
                    </label>
                    <Input
                      id="menu-field-prep"
                      data-testid="menu-input-prep-minutes"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={120}
                      step={1}
                      value={prepMinutes}
                      onChange={(e) => setPrepMinutes(e.target.value)}
                      placeholder="5"
                      className="tabular-nums"
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-1 space-y-1.5">
                    <span className="text-xs font-semibold text-foreground block">
                      Estado en carta
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={inStock}
                      onClick={() => setInStock((prev) => !prev)}
                      className={cn(
                        'flex h-11 w-full items-center justify-between rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer',
                        inStock
                          ? 'border-status-free/40 bg-free-soft text-status-free'
                          : 'border-status-bill/40 bg-bill-soft text-status-bill'
                      )}
                    >
                      <span>{inStock ? 'Disponible' : 'Sin stock'}</span>
                      <span
                        className={cn(
                          'inline-flex h-5 w-9 items-center rounded-full transition-colors',
                          inStock ? 'bg-status-free' : 'bg-status-bill/65'
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block size-3.5 rounded-full bg-white shadow-xs transition-transform',
                            inStock ? 'translate-x-4.5' : 'translate-x-1'
                          )}
                        />
                      </span>
                    </button>
                  </div>
                </div>

                {/* Descripción */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="menu-field-description"
                    className="text-xs font-semibold text-foreground"
                  >
                    Descripción
                  </label>
                  <textarea
                    id="menu-field-description"
                    data-testid="menu-input-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ingredientes, tamaño, notas de sabor…"
                    maxLength={320}
                    className="flex w-full rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                  />
                </div>

                {/* Etiquetas / Badges */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-foreground block">
                    Etiquetas destacadas
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {ALL_BADGES.map((badge) => {
                      const active = badges.includes(badge)
                      return (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => toggleBadge(badge)}
                          className={cn(
                            'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-foreground hover:bg-subtle'
                          )}
                        >
                          {badge}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Foto del producto: URL o Subida WebP < 90 KB */}
                <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <ImageIcon className="size-4 text-primary" />
                      Foto del producto
                    </span>
                    <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setPhotoMode('url')}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer',
                          photoMode === 'url'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <Link2 className="size-3.5" />
                        URL de imagen
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoMode('upload')}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer',
                          photoMode === 'upload'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <Upload className="size-3.5" />
                        Subir foto
                      </button>
                    </div>
                  </div>

                  {photoMode === 'url' ? (
                    <div className="space-y-1.5">
                      <Input
                        data-testid="menu-input-image-url"
                        type="text"
                        value={image.startsWith('data:image/') ? '' : image}
                        onChange={(e) => {
                          setImage(e.target.value)
                          setCompressedMeta(null)
                          setUploadError(null)
                        }}
                        placeholder="https://... o /images/bohemia/flat-white.webp"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Opcional. Podés pegar una URL directa o cambiar a &ldquo;Subir foto&rdquo;
                        para comprimirla automáticamente a WebP (&lt; 90 KB).
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        data-testid="menu-input-image-file"
                        onChange={(e) => void handleFileSelected(e)}
                        className="sr-only"
                      />
                      <button
                        type="button"
                        disabled={compressing}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full rounded-xl border border-dashed border-primary/45 bg-card hover:bg-primary-soft/35 px-4 py-4 text-center transition-colors cursor-pointer flex flex-col items-center gap-1.5 disabled:opacity-60"
                      >
                        {compressing ? (
                          <>
                            <Loader2 className="size-5 animate-spin text-primary" />
                            <span className="text-xs font-semibold text-foreground">
                              Optimizando imagen a WebP…
                            </span>
                          </>
                        ) : (
                          <>
                            <Upload className="size-5 text-primary" />
                            <span className="text-xs font-semibold text-foreground">
                              Elegir foto desde el celular o la compu
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              Compresión automática WebP (máx. 800×600 · menos de 90 KB)
                            </span>
                          </>
                        )}
                      </button>

                      {uploadError && (
                        <p role="alert" className="text-xs font-medium text-status-bill">
                          {uploadError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Vista previa de imagen */}
                  {image.trim() && (
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5">
                      <img
                        src={image}
                        alt="Vista previa del producto"
                        className="size-16 rounded-lg object-cover border border-border bg-subtle shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-semibold text-foreground truncate">
                          {image.startsWith('data:image/webp')
                            ? 'Foto WebP lista para guardar'
                            : 'Vista previa desde URL'}
                        </p>
                        {compressedMeta ? (
                          <p className="text-[11px] font-medium text-status-free tabular-nums">
                            Peso final: {formatKb(compressedMeta.bytes)} · {compressedMeta.width}×
                            {compressedMeta.height} px
                          </p>
                        ) : image.startsWith('data:image/') ? (
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            Peso estimado: {estimateDataUrlKb(image) ?? 'WebP'}
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground truncate">{image}</p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setImage('')
                          setCompressedMeta(null)
                          setUploadError(null)
                        }}
                        className="shrink-0 text-xs text-muted-foreground hover:text-status-bill"
                      >
                        Quitar
                      </Button>
                    </div>
                  )}
                </div>

                {/* Grupos de personalización (CustomizationGroups) */}
                <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <SlidersHorizontal className="size-4 text-secondary" />
                        Opciones de personalización ({groups.length})
                      </span>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Ej: Tipo de leche, Tipo de pan o Variedad de torta con recargo opcional en
                        ARS.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="menu-add-group-btn"
                      onClick={addCustomizationGroup}
                    >
                      <Plus className="size-3.5" />
                      Agregar grupo
                    </Button>
                  </div>

                  {groups.length > 0 && (
                    <div className="space-y-3">
                      {groups.map((group, groupIdx) => (
                        <div
                          key={group.id}
                          className="rounded-xl border border-border bg-card p-3.5 space-y-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={group.label}
                              onChange={(e) =>
                                updateGroup(group.id, { label: e.target.value })
                              }
                              placeholder={`Nombre del grupo ${groupIdx + 1} (ej: Tipo de leche)`}
                              className="flex-1 min-w-[180px] h-10 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground cursor-pointer select-none px-1">
                              <input
                                type="checkbox"
                                checked={group.required}
                                onChange={(e) =>
                                  updateGroup(group.id, { required: e.target.checked })
                                }
                                className="size-4 accent-primary rounded"
                              />
                              Obligatorio
                            </label>
                            <button
                              type="button"
                              onClick={() => removeGroup(group.id)}
                              aria-label="Eliminar grupo de personalización"
                              className="size-9 rounded-lg text-muted-foreground hover:text-status-bill hover:bg-bill-soft/60 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>

                          <div className="space-y-2 pl-2 border-l-2 border-border">
                            {group.options.map((option, optIdx) => (
                              <div
                                key={option.id}
                                className="flex flex-wrap sm:flex-nowrap items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={option.label}
                                  onChange={(e) =>
                                    updateOptionInGroup(group.id, option.id, {
                                      label: e.target.value,
                                    })
                                  }
                                  placeholder={`Opción ${optIdx + 1} (ej: Leche de almendras)`}
                                  className="flex-1 min-w-[150px] h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                />
                                <div className="relative w-28 shrink-0">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-muted-foreground">
                                    +$
                                  </span>
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    step={50}
                                    value={option.priceDelta}
                                    onChange={(e) =>
                                      updateOptionInGroup(group.id, option.id, {
                                        priceDelta: e.target.value,
                                      })
                                    }
                                    aria-label="Recargo en ARS"
                                    className="w-full h-9 rounded-lg border border-border bg-background pl-7 pr-2 text-xs font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeOptionFromGroup(group.id, option.id)}
                                  aria-label="Quitar opción"
                                  className="size-9 shrink-0 rounded-lg text-muted-foreground hover:text-status-bill hover:bg-subtle flex items-center justify-center cursor-pointer"
                                >
                                  <X className="size-3.5" />
                                </button>
                              </div>
                            ))}

                            <button
                              type="button"
                              onClick={() => addOptionToGroup(group.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline py-1 cursor-pointer"
                            >
                              <Plus className="size-3.5" />
                              Agregar opción
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {modalError && (
                  <div
                    role="alert"
                    data-testid="menu-modal-error"
                    className="rounded-xl border border-status-bill/40 bg-bill-soft px-3.5 py-2.5 text-xs font-medium text-status-bill flex items-start gap-2"
                  >
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <span>{modalError}</span>
                  </div>
                )}
              </form>

              {/* Pie fijo del modal */}
              <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-card shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  form="menu-item-form"
                  data-testid="menu-save-button"
                  disabled={saving || compressing}
                >
                  {saving ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Guardando…
                    </>
                  ) : editingItem ? (
                    'Guardar cambios'
                  ) : (
                    'Agregar a la carta'
                  )}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
