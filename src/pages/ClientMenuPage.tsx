import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import confetti from 'canvas-confetti'
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useAnimate,
  useReducedMotion,
} from 'motion/react'
import {
  ArrowUpRight,
  Ban,
  BellRing,
  CheckCircle2,
  Gift,
  Heart,
  Loader2,
  MapPin,
  MapPinOff,
  PawPrint,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { TenantLogo } from '@/components/TenantLogo'
import { BillDrawer } from '@/components/client/BillDrawer'
import { CartDrawer } from '@/components/client/CartDrawer'
import { ClubBohemiaModal } from '@/components/client/ClubBohemiaModal'
import { MenuWelcomeSplash } from '@/components/client/MenuWelcomeSplash'
import { ProductModal } from '@/components/client/ProductModal'
import { VirtualWaiterModal } from '@/components/client/VirtualWaiterModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTenantRealtime } from '@/hooks/useTenantRealtime'
import { requestCurrentPosition } from '@/lib/geolocation'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  CartItem,
  ClubMember,
  ClubSession,
  GeoCoords,
  MenuCategoryId,
  MenuItem,
  PaymentMethod,
} from '@/types/domain'

const WAITER_COOLDOWN_SECONDS = 30
const CATEGORY_PILL_SPRING = { type: 'spring' as const, stiffness: 460, damping: 34 }
const TACTILE_SPRING = { type: 'spring' as const, stiffness: 520, damping: 32, mass: 0.65 }
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1]
const BOHEMIA_CONFETTI_COLORS = ['#1C4A3B', '#C8922A', '#9A7B5C', '#FAF7F2']

function launchOrderPointsConfetti() {
  if (typeof window === 'undefined') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  try {
    void confetti({
      particleCount: 36,
      spread: 58,
      startVelocity: 26,
      gravity: 0.95,
      scalar: 0.84,
      ticks: 150,
      origin: { x: 0.5, y: 0.72 },
      colors: BOHEMIA_CONFETTI_COLORS,
      disableForReducedMotion: true,
      zIndex: 70,
    })
  } catch {
    // Ignorar en entornos sin canvas 2D disponible
  }
}

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  )
}

export function ClientMenuPage() {
  const { tenantId } = useParams()
  const [searchParams] = useSearchParams()
  const [pollIntervalMs, setPollIntervalMs] = useState(20000)
  const { tenant, state } = useTenantRealtime(tenantId, {
    pollIntervalMs,
  })
  const prefersReducedMotion = useReducedMotion()

  const liveTableCount = state.settings?.tableCount ?? tenant.tableCount
  const liveLoyaltyConfig = state.settings?.loyaltyConfig ?? tenant.loyaltyConfig

  const rawMesa = searchParams.get('mesa') ?? searchParams.get('table')
  const parsedMesa =
    rawMesa !== null && rawMesa.trim() !== '' ? Number(rawMesa) : Number.NaN
  const hasExplicitTable =
    Number.isInteger(parsedMesa) && parsedMesa >= 1 && parsedMesa <= liveTableCount
  const tableNumber = hasExplicitTable ? parsedMesa : Math.min(4, liveTableCount)
  const splashTableNumber = hasExplicitTable ? parsedMesa : null

  const [activeCategory, setActiveCategory] = useState<'all' | MenuCategoryId>('all')
  const [onlySinTacc, setOnlySinTacc] = useState(false)

  const [cart, setCart] = useState<CartItem[]>([])
  const [selectedProduct, setSelectedProduct] = useState<MenuItem | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [billOpen, setBillOpen] = useState(false)
  const [waiterAiOpen, setWaiterAiOpen] = useState(false)
  const [clubOpen, setClubOpen] = useState(false)

  const [waiterCooldown, setWaiterCooldown] = useState(0)
  const [callingWaiter, setCallingWaiter] = useState(false)
  const [requestingBill, setRequestingBill] = useState(false)
  const [billError, setBillError] = useState<string | null>(null)
  const [billIsGeofenceError, setBillIsGeofenceError] = useState(false)
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false)
  const [cartError, setCartError] = useState<string | null>(null)
  const [cartGeofenceError, setCartGeofenceError] = useState<string | null>(null)
  const [waiterGeofenceError, setWaiterGeofenceError] = useState<string | null>(null)
  const [geofenceLoadingTarget, setGeofenceLoadingTarget] = useState<
    'order' | 'waiter' | 'bill' | null
  >(null)
  const [outOfStockItemIds, setOutOfStockItemIds] = useState<string[]>([])
  const [toast, setToast] = useState<string | null>(null)

  const [cartBarScope, animateCartBar] = useAnimate()
  const isSubmittingOrderRef = useRef(false)
  const orderIdempotencyKeyRef = useRef<string | null>(null)
  const clubSessionVersionRef = useRef(0)

  const [clubSession, setClubSession] = useState<ClubSession | null>(() =>
    realtimeStore.getStoredClubSession(tenant.id)
  )

  const currentMember = clubSession?.member ?? null

  useEffect(() => {
    let cancelled = false
    const version = ++clubSessionVersionRef.current
    setClubSession(realtimeStore.getStoredClubSession(tenant.id))

    void realtimeStore.restoreClubSession(tenant.id).then((restored) => {
      if (!cancelled && clubSessionVersionRef.current === version) {
        setClubSession(restored)
      }
    })

    return () => {
      cancelled = true
    }
  }, [tenant.id])

  useEffect(() => {
    if (!clubOpen || !realtimeStore.getStoredClubSession(tenant.id)) return
    let cancelled = false
    const version = clubSessionVersionRef.current
    void realtimeStore.restoreClubSession(tenant.id).then((restored) => {
      if (!cancelled && clubSessionVersionRef.current === version) {
        setClubSession(restored)
      }
    })
    return () => {
      cancelled = true
    }
  }, [clubOpen, tenant.id])

  useEffect(() => {
    document.title = `${tenant.name} · Mesa ${tableNumber}`
  }, [tenant.name, tableNumber])

  useEffect(() => {
    if (waiterCooldown <= 0) return
    const timer = window.setInterval(() => {
      setWaiterCooldown((sec) => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [waiterCooldown])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const tableState = state.tables[tableNumber]
  const prevTableStatusRef = useRef(tableState?.status)

  useEffect(() => {
    if (
      prevTableStatusRef.current === 'calling_waiter' &&
      tableState?.status &&
      tableState.status !== 'calling_waiter'
    ) {
      setWaiterCooldown(0)
      setToast('¡Listo! El mozo ya atendió tu llamado')
    }
    prevTableStatusRef.current = tableState?.status
  }, [tableState?.status])

  const requireGeofence = Boolean(state.settings?.requireGeofence)
  const geofenceRadiusMeters = state.settings?.location?.radiusMeters ?? 150

  useEffect(() => {
    if (!requireGeofence) {
      setWaiterGeofenceError(null)
      setCartGeofenceError(null)
      setBillIsGeofenceError(false)
    }
  }, [requireGeofence])

  const liveMenu = useMemo<MenuItem[]>(
    () => (state.menu && state.menu.length > 0 ? state.menu : tenant.menu),
    [state.menu, tenant.menu]
  )

  const effectiveTenant = useMemo(
    () => ({
      ...tenant,
      tableCount: liveTableCount,
      menu: liveMenu,
      loyaltyConfig: liveLoyaltyConfig,
    }),
    [tenant, liveTableCount, liveMenu, liveLoyaltyConfig]
  )

  const waiterAiTenant = useMemo(
    () => ({
      ...effectiveTenant,
      menu: liveMenu.filter((item) => item.inStock !== false),
    }),
    [effectiveTenant, liveMenu]
  )

  const activeSelectedProduct = useMemo(() => {
    if (!selectedProduct) return null
    return liveMenu.find((item) => item.id === selectedProduct.id) ?? selectedProduct
  }, [selectedProduct, liveMenu])

  const tableOrders = useMemo(
    () => state.orders.filter((o) => o.tableNumber === tableNumber && !o.isClosed),
    [state.orders, tableNumber]
  )

  const activeBillOrders = useMemo(() => {
    const activeIds = tableState?.activeOrderIds ?? []
    if (activeIds.length === 0) return []
    const idSet = new Set(activeIds)
    return tableOrders.filter((ord) => idSet.has(ord.id))
  }, [tableOrders, tableState?.activeOrderIds])

  // Polling adaptativo: 8s si la mesa tiene pedidos/alertas activos; 20s navegando la carta
  const hasActiveTableActivity =
    tableOrders.some((o) => o.status !== 'delivered') ||
    tableState?.status === 'calling_waiter' ||
    tableState?.status === 'requesting_bill' ||
    waiterCooldown > 0

  useEffect(() => {
    setPollIntervalMs(hasActiveTableActivity ? 8000 : 20000)
  }, [hasActiveTableActivity])

  const filteredMenu = useMemo(() => {
    return effectiveTenant.menu.filter((item) => {
      const catOk = activeCategory === 'all' || item.category === activeCategory
      const taccOk = !onlySinTacc || (item.badges ?? []).includes('Sin TACC')
      return catOk && taccOk
    })
  }, [effectiveTenant.menu, activeCategory, onlySinTacc])

  const groupedSections = useMemo(() => {
    let runningIndex = 0
    return tenant.categories
      .map((cat) => {
        const items = filteredMenu.filter((item) => item.category === cat.id)
        const startIndex = runningIndex
        runningIndex += items.length
        return {
          ...cat,
          items,
          startIndex,
        }
      })
      .filter((sec) => sec.items.length > 0)
  }, [tenant.categories, filteredMenu])

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0)
  const cartTotal = cart.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)
  const prevCartCountRef = useRef(cartCount)

  useEffect(() => {
    if (
      !prefersReducedMotion &&
      cartCount > 0 &&
      cartCount !== prevCartCountRef.current &&
      cartBarScope.current
    ) {
      void animateCartBar(
        cartBarScope.current,
        { scale: [1, 1.035, 0.992, 1] },
        { duration: 0.34, ease: EASE_OUT_EXPO }
      )
    }
    prevCartCountRef.current = cartCount
  }, [cartCount, animateCartBar, cartBarScope, prefersReducedMotion])

  const formatOutOfGeofenceMessage = (res: {
    error?: string
    distanceMeters?: number
    radiusMeters?: number
  }): string => {
    if (res.error && res.error.trim().length > 0) return res.error
    const radius = res.radiusMeters ?? geofenceRadiusMeters
    if (typeof res.distanceMeters === 'number' && Number.isFinite(res.distanceMeters)) {
      return `Estás fuera del radio del local (${Math.round(res.distanceMeters)} m · máximo ${radius} m). Solo podés enviar pedidos o llamar al mozo estando en ${tenant.name}.`
    }
    return `Necesitás estar dentro del radio de ${radius} m de ${tenant.name} para continuar.`
  }

  const resolveTableGeo = async (
    target: 'order' | 'waiter' | 'bill'
  ): Promise<{ ok: true; geo?: GeoCoords } | { ok: false; message: string }> => {
    if (!requireGeofence) {
      return { ok: true, geo: undefined }
    }
    setGeofenceLoadingTarget(target)
    try {
      const geoResult = await requestCurrentPosition(8000)
      if (!geoResult.ok) {
        return { ok: false, message: geoResult.message }
      }
      return { ok: true, geo: geoResult.coords }
    } finally {
      setGeofenceLoadingTarget((current) => (current === target ? null : current))
    }
  }

  const handleAddToCart = (incoming: CartItem) => {
    orderIdempotencyKeyRef.current = null
    setCartError(null)
    setCartGeofenceError(null)
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === incoming.cartKey)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = { ...next[idx], quantity: next[idx].quantity + incoming.quantity }
        return next
      }
      return [...prev, incoming]
    })
    setToast(`Sumamos ${incoming.name} a tu pedido`)
  }

  const handleQuickAdd = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation()
    if (item.inStock === false) return
    if (item.customizationGroups && item.customizationGroups.length > 0) {
      setSelectedProduct(item)
      return
    }
    handleAddToCart({
      cartKey: `${item.id}::base::`,
      menuItemId: item.id,
      name: item.name,
      unitPrice: item.price,
      quantity: 1,
      image: item.image,
      options: [],
      notes: '',
    })
  }

  const handleUpdateQty = (cartKey: string, delta: number) => {
    orderIdempotencyKeyRef.current = null
    setCartError(null)
    setCartGeofenceError(null)
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    )
  }

  const handleRemoveItem = (cartKey: string) => {
    orderIdempotencyKeyRef.current = null
    setCartError(null)
    setCartGeofenceError(null)
    setCart((prev) => {
      const next = prev.filter((item) => item.cartKey !== cartKey)
      const remainingIds = new Set(next.map((item) => item.menuItemId))
      setOutOfStockItemIds((ids) => ids.filter((id) => remainingIds.has(id)))
      return next
    })
  }

  const handleSubmitOrder = async (customerName?: string) => {
    if (cart.length === 0 || isSubmittingOrderRef.current) return

    const liveOutOfStockIds = cart
      .filter((cartItem) => liveMenu.find((m) => m.id === cartItem.menuItemId)?.inStock === false)
      .map((cartItem) => cartItem.menuItemId)

    if (liveOutOfStockIds.length > 0) {
      setOutOfStockItemIds(liveOutOfStockIds)
      setCartError('Uno o más productos de tu carrito se quedaron sin stock por hoy.')
      return
    }

    isSubmittingOrderRef.current = true
    setIsSubmittingOrder(true)
    setCartError(null)
    setCartGeofenceError(null)
    setOutOfStockItemIds([])

    const itemsToSubmit = cart

    try {
      const geoCheck = await resolveTableGeo('order')
      if (!geoCheck.ok) {
        setCartGeofenceError(geoCheck.message)
        return
      }

      if (!orderIdempotencyKeyRef.current) {
        orderIdempotencyKeyRef.current =
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? `ord_${crypto.randomUUID().slice(0, 14)}`
            : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      }
      const idempotencyKey = orderIdempotencyKeyRef.current

      const result = await realtimeStore.submitOrder(
        tenant.id,
        tableNumber,
        itemsToSubmit,
        customerName || currentMember?.name,
        idempotencyKey,
        geoCheck.geo
      )

      if (!result.ok) {
        // Nunca perder el carrito ante error de red, stock o geocerca
        if (result.code === 'OUT_OF_GEOFENCE') {
          setCartGeofenceError(formatOutOfGeofenceMessage(result))
          return
        }
        if (result.code === 'OUT_OF_STOCK') {
          if (result.outOfStockItemIds && result.outOfStockItemIds.length > 0) {
            setOutOfStockItemIds(result.outOfStockItemIds)
          }
          setCartError(
            result.error ||
              'Uno o más productos de tu carrito están sin stock por hoy. Quitalos para continuar.'
          )
          return
        }
        setCartError(
          result.error ||
            'No pudimos confirmar el pedido con la barra. Tu carrito sigue guardado: tocá para reintentar.'
        )
        return
      }

      // Éxito confirmado por el servidor: recién ahí limpiar carrito y cerrar drawer
      orderIdempotencyKeyRef.current = null
      setOutOfStockItemIds([])
      setCartGeofenceError(null)
      setCart([])
      setCartOpen(false)

      if (result.member) {
        clubSessionVersionRef.current += 1
        const freshMember = result.member
        setClubSession((prev) =>
          prev
            ? { ...prev, member: freshMember }
            : realtimeStore.getStoredClubSession(tenant.id)
        )
      }

      if (result.pointsEarned && result.pointsEarned > 0) {
        setToast(
          `Pedido enviado · ¡Sumaste +${result.pointsEarned} pts en ${tenant.club.name}!`
        )
        if (!prefersReducedMotion) {
          launchOrderPointsConfetti()
        }
      } else {
        setToast(`Pedido enviado a barra · Mesa ${tableNumber}`)
      }
    } finally {
      isSubmittingOrderRef.current = false
      setIsSubmittingOrder(false)
    }
  }

  const handleCallWaiter = async () => {
    if (waiterCooldown > 0 || callingWaiter) return
    setCallingWaiter(true)
    setWaiterGeofenceError(null)
    try {
      const geoCheck = await resolveTableGeo('waiter')
      if (!geoCheck.ok) {
        setWaiterGeofenceError(geoCheck.message)
        return
      }

      const res = await realtimeStore.callWaiter(tenant.id, tableNumber, geoCheck.geo)
      if (!res.ok) {
        if (res.code === 'OUT_OF_GEOFENCE') {
          setWaiterGeofenceError(formatOutOfGeofenceMessage(res))
          return
        }
        setToast(res.error || 'Sin señal para avisar al mozo. Intentá nuevamente.')
        return
      }
      setWaiterGeofenceError(null)
      setWaiterCooldown(WAITER_COOLDOWN_SECONDS)
      setToast(`Mozo en camino a la Mesa ${tableNumber}`)
    } finally {
      setCallingWaiter(false)
    }
  }

  const handleRequestBill = async (method: PaymentMethod) => {
    if (requestingBill) return
    setRequestingBill(true)
    setBillError(null)
    setBillIsGeofenceError(false)
    try {
      const geoCheck = await resolveTableGeo('bill')
      if (!geoCheck.ok) {
        setBillIsGeofenceError(true)
        setBillError(geoCheck.message)
        return
      }

      const res = await realtimeStore.requestBill(
        tenant.id,
        tableNumber,
        method,
        geoCheck.geo
      )
      if (!res.ok) {
        if (res.code === 'OUT_OF_GEOFENCE') {
          setBillIsGeofenceError(true)
          setBillError(formatOutOfGeofenceMessage(res))
          return
        }
        setBillIsGeofenceError(false)
        setBillError(
          res.error || 'Sin señal para pedir la cuenta. Intentá de nuevo en unos segundos.'
        )
        return
      }
      setBillError(null)
      setBillIsGeofenceError(false)
      setBillOpen(false)
      setToast(`Cuenta solicitada · Mesa ${tableNumber}`)
    } finally {
      setRequestingBill(false)
    }
  }

  const handleClubAuthenticated = (session: ClubSession) => {
    clubSessionVersionRef.current += 1
    setClubSession(session)
    setToast(`¡Bienvenido a ${tenant.club.name}, ${session.member.name}!`)
  }

  const handleClubMemberUpdated = (updatedMember: ClubMember) => {
    clubSessionVersionRef.current += 1
    setClubSession((prev) =>
      prev
        ? { ...prev, member: updatedMember }
        : realtimeStore.getStoredClubSession(tenant.id)
    )
  }

  const handleClubLogout = () => {
    clubSessionVersionRef.current += 1
    realtimeStore.logoutClubSession(tenant.id)
    setClubSession(null)
    setToast(`Cerraste sesión de ${tenant.club.name}`)
  }

  const handleRewardRedeemed = (rewardTitle: string) => {
    setToast(`¡Canje enviado a barra para la Mesa ${tableNumber}! · ${rewardTitle}`)
  }

  const showWaiterBanner = waiterCooldown > 0 || tableState?.status === 'calling_waiter'
  const showFloatingBar = cartCount > 0 || tableOrders.length > 0
  const filterKey = `${activeCategory}-${onlySinTacc ? 'tacc' : 'all'}`

  return (
    <div className="min-h-dvh bg-background paper-grain text-foreground pb-28">
      <MenuWelcomeSplash
        key={tenant.id}
        tenant={tenant}
        tableNumber={splashTableNumber}
      />

      <div className="mx-auto w-full max-w-[480px] min-h-dvh bg-background sm:border-x sm:border-border/70">
        {/* Header Editorial de Marca */}
        <motion.header
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
          className="px-4 pt-4 pb-3 border-b border-border bg-card/90 backdrop-blur-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                className="shrink-0"
              >
                <TenantLogo tenant={tenant} size="md" />
              </motion.div>
              <div className="min-w-0">
                <h1 className="font-editorial text-xl font-semibold leading-tight tracking-tight text-foreground truncate">
                  {tenant.name}
                </h1>
                <p className="text-xs text-muted-foreground flex items-center gap-1 min-w-0">
                  <MapPin className="size-3 shrink-0 text-secondary" />
                  <span className="truncate">
                    {tenant.address}, {tenant.city.split(',')[0]}
                  </span>
                </p>
              </div>
            </div>

            {/* Indicador fijo de Mesa (definida por el QR escaneado) */}
            <div
              data-testid="table-qr-badge"
              aria-label={`Mesa ${tableNumber} asignada por QR`}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-subtle/75 px-3.5 py-1.5 shadow-[0_1px_0_rgba(0,0,0,0.03)] select-none"
            >
              <span
                className="size-1.5 rounded-full bg-primary/85 shrink-0"
                aria-hidden="true"
              />
              <span className="flex items-baseline gap-1.5 leading-none">
                <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                  Mesa
                </span>
                <span className="font-editorial text-sm font-semibold tabular-nums text-foreground">
                  {tableNumber}
                </span>
              </span>
            </div>
          </div>

          {/* Info real del local + redes */}
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
            {tenant.bakeryPartner && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span className="shrink-0">Pastelería propia</span>
                {tenant.bakeryPartnerUrl ? (
                  <a
                    href={tenant.bakeryPartnerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="bakery-instagram-link"
                    aria-label={`Abrir Instagram de pastelería ${tenant.bakeryPartner}`}
                    className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border/90 bg-subtle/60 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-primary/40 hover:bg-primary-soft hover:text-primary transition-colors"
                  >
                    <InstagramIcon className="size-3 shrink-0 text-primary" />
                    <span>{tenant.bakeryPartner}</span>
                  </a>
                ) : (
                  <strong className="text-foreground font-medium">
                    {tenant.bakeryPartner}
                  </strong>
                )}
              </span>
            )}
            {tenant.petFriendly && (
              <span className="inline-flex items-center gap-1 text-primary font-medium">
                <PawPrint className="size-3.5 shrink-0" />
                Pet friendly
              </span>
            )}
          </div>
        </motion.header>

        {/* Banner breve de mesa activa si ya pidió o llamó */}
        <AnimatePresence initial={false}>
          {showWaiterBanner && (
            <motion.div
              key="waiter-active-banner"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="mx-4 mt-3 overflow-hidden rounded-xl border border-status-waiter/45 bg-waiter-soft px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 text-xs font-semibold text-foreground min-w-0">
                <span className="relative flex size-5 items-center justify-center rounded-full shrink-0">
                  <span aria-hidden="true" className="radar-ring" />
                  <CheckCircle2 className="relative z-10 size-4 text-primary shrink-0" />
                </span>
                <span className="truncate">Mozo en camino a la Mesa {tableNumber}</span>
              </div>
              {waiterCooldown > 0 && (
                <span className="text-xs font-bold tabular-nums text-muted-foreground shrink-0">
                  {waiterCooldown}s
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Aviso de geolocalización cuando falla Llamar al mozo */}
        <AnimatePresence initial={false}>
          {waiterGeofenceError && !cartOpen && !billOpen && (
            <motion.div
              key="waiter-geofence-banner"
              data-testid="geofence-alert-banner"
              role="alert"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="mx-4 mt-3 rounded-xl border border-destructive/35 bg-bill-soft px-3.5 py-3 space-y-2 text-xs text-destructive"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <MapPinOff className="size-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-destructive">
                      Validación GPS en mesa
                    </p>
                    <p className="font-medium leading-relaxed text-destructive/95">
                      {waiterGeofenceError}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWaiterGeofenceError(null)}
                  aria-label="Cerrar aviso de ubicación"
                  className="size-8 -mr-1.5 -mt-1.5 shrink-0 rounded-full flex items-center justify-center text-destructive/75 hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  disabled={callingWaiter}
                  onClick={() => void handleCallWaiter()}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-destructive/35 bg-card px-3 py-1 text-[11px] font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="size-3" />
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => setWaiterGeofenceError(null)}
                  className="inline-flex min-h-8 items-center rounded-full px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Acciones Rápidas de Salón + Club + Mozo IA */}
        <section className="px-4 pt-3.5 pb-2 space-y-2.5" aria-label="Acciones de salón">
          <div className="grid grid-cols-2 gap-2.5">
            <motion.button
              type="button"
              onClick={() => void handleCallWaiter()}
              disabled={waiterCooldown > 0 || callingWaiter}
              whileTap={waiterCooldown > 0 || callingWaiter ? undefined : { scale: 0.96 }}
              transition={TACTILE_SPRING}
              className={cn(
                'relative overflow-hidden flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:cursor-default',
                waiterCooldown > 0
                  ? 'border-status-waiter/55 bg-waiter-soft text-foreground'
                  : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-subtle/60'
              )}
            >
              <span className="relative flex size-6 items-center justify-center rounded-full shrink-0">
                {waiterCooldown > 0 && (
                  <>
                    <span aria-hidden="true" className="radar-ring" />
                    <span aria-hidden="true" className="radar-ring radar-ring-delayed" />
                  </>
                )}
                {geofenceLoadingTarget === 'waiter' || callingWaiter ? (
                  <Loader2 className="relative z-10 size-4 animate-spin text-primary shrink-0" />
                ) : (
                  <motion.span
                    animate={
                      waiterCooldown > 0
                        ? { rotate: [0, -14, 14, -8, 8, 0] }
                        : { rotate: 0 }
                    }
                    transition={
                      waiterCooldown > 0
                        ? { duration: 0.65, repeat: Infinity, repeatDelay: 1.5 }
                        : { duration: 0.15 }
                    }
                    className="relative z-10 inline-flex items-center justify-center"
                  >
                    <BellRing
                      className={cn(
                        'size-4 shrink-0',
                        waiterCooldown > 0 ? 'text-primary' : 'text-secondary'
                      )}
                    />
                  </motion.span>
                )}
              </span>
              <span className="relative z-10 truncate">
                {geofenceLoadingTarget === 'waiter'
                  ? 'Verificando GPS…'
                  : waiterCooldown > 0
                    ? `Mozo en camino (${waiterCooldown}s)`
                    : 'Llamar al mozo'}
              </span>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => {
                setBillError(null)
                setBillIsGeofenceError(false)
                setBillOpen(true)
              }}
              whileTap={{ scale: 0.96 }}
              transition={TACTILE_SPRING}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-3 text-xs sm:text-sm font-semibold text-foreground hover:border-primary/40 hover:bg-subtle/60 transition-colors cursor-pointer"
            >
              <Receipt className="size-4 shrink-0 text-primary" />
              <span className="truncate">
                {tableState?.status === 'requesting_bill'
                  ? 'Cuenta pedida'
                  : tableState?.currentTotal
                    ? `Cuenta · ${formatARS(tableState.currentTotal)}`
                    : 'Pedir la cuenta'}
              </span>
            </motion.button>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
            <motion.button
              type="button"
              onClick={() => setWaiterAiOpen(true)}
              whileTap={{ scale: 0.97 }}
              transition={TACTILE_SPRING}
              className="min-w-0 flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft px-3.5 py-2.5 text-left transition-colors hover:bg-primary/15 cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="size-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-xs">
                  <Sparkles className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground leading-tight truncate">
                    ¿Qué me recomendás?
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    Mozo Virtual IA sobre nuestra carta
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-primary shrink-0">
                Abrir
              </span>
            </motion.button>

            <motion.button
              type="button"
              data-testid="open-club-btn"
              onClick={() => setClubOpen(true)}
              whileTap={{ scale: 0.96 }}
              transition={TACTILE_SPRING}
              className="shrink-0 flex flex-col items-center justify-center rounded-xl border border-accent/60 bg-accent-soft px-3 py-2 text-center hover:opacity-92 transition-opacity cursor-pointer"
            >
              <Gift className="size-4 text-foreground mb-0.5" />
              <span className="text-[11px] font-bold leading-tight text-foreground whitespace-nowrap">
                {currentMember ? `${currentMember.points} pts` : 'Club'}
              </span>
            </motion.button>
          </div>
        </section>

        {/* Barra Sticky de Categorías y filtro Sin TACC */}
        <nav
          aria-label="Categorías de la carta"
          className="sticky top-0 z-20 mt-2 bg-background/95 backdrop-blur-sm border-y border-border px-4 py-2.5"
        >
          <LayoutGroup id="client-menu-categories">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={TACTILE_SPRING}
                onClick={() => setActiveCategory('all')}
                aria-pressed={activeCategory === 'all'}
                className={cn(
                  'relative shrink-0 min-h-11 rounded-full bg-subtle px-4 py-2 text-xs font-semibold transition-colors duration-150 cursor-pointer select-none',
                  activeCategory === 'all'
                    ? 'text-primary-foreground'
                    : 'text-foreground hover:bg-border/70'
                )}
              >
                {activeCategory === 'all' && (
                  <motion.span
                    layoutId="activeCategoryPill"
                    transition={CATEGORY_PILL_SPRING}
                    className="absolute inset-0 rounded-full bg-primary shadow-xs"
                  />
                )}
                <span className="relative z-10">Toda la carta</span>
              </motion.button>

              {tenant.categories.map((cat) => {
                const isActive = activeCategory === cat.id
                return (
                  <motion.button
                    key={cat.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={TACTILE_SPRING}
                    onClick={() => setActiveCategory(cat.id)}
                    aria-pressed={isActive}
                    className={cn(
                      'relative shrink-0 min-h-11 rounded-full bg-subtle px-4 py-2 text-xs font-semibold transition-colors duration-150 cursor-pointer select-none',
                      isActive
                        ? 'text-primary-foreground'
                        : 'text-foreground hover:bg-border/70'
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeCategoryPill"
                        transition={CATEGORY_PILL_SPRING}
                        className="absolute inset-0 rounded-full bg-primary shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{cat.label}</span>
                  </motion.button>
                )
              })}

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={TACTILE_SPRING}
                onClick={() => setOnlySinTacc((v) => !v)}
                aria-pressed={onlySinTacc}
                className={cn(
                  'shrink-0 min-h-11 rounded-full border px-4 py-2 text-xs font-semibold transition-colors duration-150 cursor-pointer select-none',
                  onlySinTacc
                    ? 'border-accent bg-accent text-accent-foreground shadow-xs'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                Sin TACC
              </motion.button>
            </div>
          </LayoutGroup>
        </nav>

        {/* Listado Editorial de Productos */}
        <main className="px-4 py-5 space-y-7">
          {groupedSections.length === 0 ? (
            <motion.div
              key={`empty-${filterKey}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="py-12 text-center space-y-2"
            >
              <UtensilsCrossed className="size-8 mx-auto text-muted-foreground/60" />
              <p className="text-sm font-semibold text-foreground">
                No hay platos en esta categoría con ese filtro
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveCategory('all')
                  setOnlySinTacc(false)
                }}
              >
                Ver toda la carta
              </Button>
            </motion.div>
          ) : (
            groupedSections.map((section, sectionIdx) => (
              <section key={`${filterKey}-${section.id}`} className="space-y-3">
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.2,
                    delay: Math.min(sectionIdx * 0.04, 0.12),
                    ease: EASE_OUT_EXPO,
                  }}
                  className="flex items-baseline justify-between border-b border-border pb-2"
                >
                  <h2 className="font-editorial text-2xl font-semibold text-foreground">
                    {section.label}
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {section.items.length} opciones
                  </span>
                </motion.div>

                <div className="divide-y divide-border/80">
                  {section.items.map((item, itemIdx) => {
                    const globalIdx = section.startIndex + itemIdx
                    const isOutOfStock = item.inStock === false
                    const itemBadges = item.badges ?? []

                    return (
                      <motion.article
                        key={`${filterKey}-${item.id}`}
                        initial={{ opacity: 0, y: 12, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{
                          duration: 0.22,
                          delay: Math.min(globalIdx * 0.035, 0.28),
                          ease: EASE_OUT_EXPO,
                        }}
                        aria-disabled={isOutOfStock || undefined}
                        data-out-of-stock={isOutOfStock ? 'true' : 'false'}
                        onClick={() => {
                          if (!isOutOfStock) {
                            setSelectedProduct(item)
                          }
                        }}
                        className={cn(
                          'group py-4 first:pt-1 flex items-start gap-3.5 transition-opacity',
                          isOutOfStock
                            ? 'opacity-60 grayscale-[35%] cursor-not-allowed'
                            : 'cursor-pointer'
                        )}
                      >
                        <div className="flex-1 min-w-0 space-y-1.5">
                          {(isOutOfStock || itemBadges.length > 0) && (
                            <div className="flex flex-wrap gap-1">
                              {isOutOfStock && (
                                <Badge
                                  variant="bill"
                                  data-testid={`out-of-stock-badge-${item.id}`}
                                >
                                  Sin stock por hoy
                                </Badge>
                              )}
                              {itemBadges.map((badge) => (
                                <Badge
                                  key={badge}
                                  variant={
                                    badge === 'Recomendado'
                                      ? 'default'
                                      : badge === 'Sin TACC'
                                        ? 'accent'
                                        : 'outline'
                                  }
                                >
                                  {badge}
                                </Badge>
                              ))}
                            </div>
                          )}

                          <h3
                            className={cn(
                              'font-editorial text-[17px] font-semibold leading-snug text-foreground transition-colors',
                              !isOutOfStock && 'group-hover:text-primary'
                            )}
                          >
                            {item.name}
                          </h3>

                          <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
                            {item.description}
                          </p>

                          <div className="flex items-center justify-between pt-1.5">
                            <span className="text-base font-bold tabular-nums text-foreground">
                              {formatARS(item.price)}
                            </span>
                            <motion.button
                              type="button"
                              disabled={isOutOfStock}
                              whileTap={isOutOfStock ? undefined : { scale: 0.96 }}
                              transition={TACTILE_SPRING}
                              onClick={(e) => {
                                if (!isOutOfStock) {
                                  handleQuickAdd(item, e)
                                }
                              }}
                              aria-label={
                                isOutOfStock
                                  ? `${item.name} sin stock por hoy`
                                  : `Agregar ${item.name}`
                              }
                              className={cn(
                                'inline-flex min-h-11 items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold transition-colors',
                                isOutOfStock
                                  ? 'bg-subtle/75 text-muted-foreground cursor-not-allowed'
                                  : 'bg-subtle text-foreground hover:bg-primary hover:text-primary-foreground cursor-pointer'
                              )}
                            >
                              {isOutOfStock ? (
                                <>
                                  <Ban className="size-3.5" />
                                  Agotado
                                </>
                              ) : (
                                <>
                                  <Plus className="size-3.5" />
                                  Agregar
                                </>
                              )}
                            </motion.button>
                          </div>
                        </div>

                        <div className="relative size-24 sm:size-26 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-subtle">
                          <img
                            src={item.image}
                            alt={item.name}
                            loading="lazy"
                            className={cn(
                              'size-full object-cover transition-transform duration-300 ease-out',
                              !isOutOfStock &&
                                'group-hover:scale-[1.06] group-active:scale-[1.03]'
                            )}
                          />
                        </div>
                      </motion.article>
                    )
                  })}
                </div>
              </section>
            ))
          )}

          {/* Invitación a Club Bohemia al final de la carta */}
          <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-foreground">
                  {tenant.club.name}
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {currentMember
                    ? `Tenés ${currentMember.points} puntos acumulados. Sumás 1 pt cada ${formatARS(effectiveTenant.loyaltyConfig.arsPerPoint)} y podés canjear premios directo desde tu tarjeta.`
                    : `Verificá tu email en 2 pasos, arrancá con ${effectiveTenant.loyaltyConfig.welcomeBonusPoints} pts de bienvenida y recibí ${tenant.club.welcomeCouponBenefit}.`}
                </p>
              </div>
              <div className="size-11 rounded-full bg-accent-soft text-foreground flex items-center justify-center shrink-0">
                <Gift className="size-5" />
              </div>
            </div>
            <Button
              variant={currentMember ? 'outline' : 'default'}
              className="w-full"
              onClick={() => setClubOpen(true)}
            >
              {currentMember ? 'Ver mi tarjeta y premios' : `Sumarme a ${tenant.club.name}`}
            </Button>
          </section>

          <footer className="pt-3 pb-6 text-center space-y-4">
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>{tenant.hours}</p>
              <p>
                {tenant.name} · {tenant.address}
              </p>
            </div>

            {tenant.instagramUrl && (
              <div className="flex justify-center">
                <motion.a
                  href={tenant.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="tenant-instagram-link"
                  aria-label={`Seguinos en Instagram ${tenant.instagramHandle}`}
                  whileTap={{ scale: 0.96 }}
                  transition={TACTILE_SPRING}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-5 py-2.5 text-xs font-semibold text-foreground shadow-2xs hover:border-primary/40 hover:bg-primary-soft hover:text-primary transition-colors"
                >
                  <InstagramIcon className="size-4 shrink-0 text-primary" />
                  <span>Seguinos en {tenant.instagramHandle}</span>
                  <ArrowUpRight className="size-3.5 shrink-0 opacity-70" />
                </motion.a>
              </div>
            )}

            <p
              data-testid="exneon-credit"
              className="pt-3 border-t border-border/50 text-[11px] tracking-wide text-muted-foreground/70"
            >
              Hecho con{' '}
              <Heart
                className="inline-block size-3 -mt-0.5 fill-secondary/80 text-secondary/80"
                aria-label="corazón"
              />
              , <span className="font-medium text-muted-foreground/90">Exneon</span>
            </p>
          </footer>
        </main>
      </div>

      {/* Carrito flotante inferior */}
      <div className="pointer-events-none fixed inset-x-0 bottom-safe z-30 mx-auto w-full max-w-[480px] px-4">
        <AnimatePresence>
          {showFloatingBar && (
            <motion.div
              key="floating-cart-bar"
              initial={{ opacity: 0, y: 28, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="pointer-events-auto"
            >
              <motion.button
                ref={cartBarScope}
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={TACTILE_SPRING}
                onClick={() => setCartOpen(true)}
                className="w-full flex items-center justify-between gap-3 rounded-2xl bg-primary text-primary-foreground px-4 py-3.5 shadow-xl cursor-pointer hover:opacity-95 transition-opacity"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="relative size-7 overflow-hidden rounded-full bg-primary-foreground/15 text-xs font-bold tabular-nums flex items-center justify-center shrink-0">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={cartCount > 0 ? cartCount : `orders-${tableOrders.length}`}
                        initial={{ y: -12, opacity: 0, scale: 0.72 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        exit={{ y: 12, opacity: 0, scale: 0.72 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                        className="inline-block"
                      >
                        {cartCount > 0 ? cartCount : tableOrders.length}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                  <span className="text-sm font-semibold truncate">
                    {cartCount > 0
                      ? 'Ver mi pedido'
                      : `Pedidos enviados (${tableOrders.length})`}
                  </span>
                </div>
                <span className="flex items-center gap-1.5 text-sm font-bold tabular-nums shrink-0">
                  {cartCount > 0
                    ? formatARS(cartTotal)
                    : formatARS(tableState?.currentTotal ?? 0)}
                  <ShoppingBag className="size-4 opacity-90" />
                </span>
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Toast discreto de confirmación */}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-50 mx-auto flex max-w-[480px] justify-center px-4">
        <AnimatePresence mode="wait">
          {toast && (
            <motion.div
              key={toast}
              role="status"
              initial={{ opacity: 0, y: -14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className="pointer-events-auto max-w-full rounded-full bg-foreground text-background px-4 py-2 text-xs font-semibold shadow-lg text-center"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Modales y Drawers */}
      <ProductModal
        item={activeSelectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        open={cartOpen}
        tableNumber={tableNumber}
        items={cart}
        tableOrders={tableOrders}
        defaultCustomerName={currentMember?.name ?? ''}
        isSubmitting={isSubmittingOrder}
        submitError={cartError}
        requireGeofence={requireGeofence}
        liveMenu={liveMenu}
        outOfStockItemIds={outOfStockItemIds}
        geofenceError={cartGeofenceError}
        geofenceLoading={geofenceLoadingTarget === 'order'}
        onClearGeofenceError={() => setCartGeofenceError(null)}
        onClose={() => {
          if (!isSubmittingOrder && geofenceLoadingTarget !== 'order') {
            setCartError(null)
            setCartGeofenceError(null)
            setCartOpen(false)
          }
        }}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onSubmitOrder={handleSubmitOrder}
      />

      <BillDrawer
        open={billOpen}
        tableNumber={tableNumber}
        tenantName={tenant.name}
        orders={activeBillOrders}
        accumulatedTotal={tableState?.currentTotal ?? 0}
        alreadyRequested={tableState?.status === 'requesting_bill'}
        activePaymentMethod={tableState?.paymentMethod}
        isSubmitting={requestingBill}
        isRequestingBill={requestingBill}
        submitError={billError}
        billError={billError}
        requireGeofence={requireGeofence}
        geofenceLoading={geofenceLoadingTarget === 'bill'}
        isGeofenceError={billIsGeofenceError}
        onClearError={() => {
          setBillError(null)
          setBillIsGeofenceError(false)
        }}
        onClose={() => {
          if (!requestingBill && geofenceLoadingTarget !== 'bill') {
            setBillError(null)
            setBillIsGeofenceError(false)
            setBillOpen(false)
          }
        }}
        onRequestBill={handleRequestBill}
      />

      <VirtualWaiterModal
        open={waiterAiOpen}
        tenant={waiterAiTenant}
        onClose={() => setWaiterAiOpen(false)}
        onSelectProduct={(item) => {
          const latest = liveMenu.find((m) => m.id === item.id) ?? item
          if (latest.inStock === false) {
            setToast(`${latest.name} está sin stock por hoy`)
            return
          }
          setSelectedProduct(latest)
        }}
      />

      <ClubBohemiaModal
        open={clubOpen}
        tenant={effectiveTenant}
        tableNumber={tableNumber}
        member={currentMember}
        onClose={() => setClubOpen(false)}
        onAuthenticated={handleClubAuthenticated}
        onMemberUpdated={handleClubMemberUpdated}
        onLogout={handleClubLogout}
        onRewardRedeemed={handleRewardRedeemed}
      />
    </div>
  )
}
