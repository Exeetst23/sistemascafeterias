import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import confetti from 'canvas-confetti'
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useAnimate,
  useReducedMotion,
} from 'motion/react'
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  Gift,
  LayoutDashboard,
  MapPin,
  PawPrint,
  Plus,
  Receipt,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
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
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  CartItem,
  ClubMember,
  ClubSession,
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

export function ClientMenuPage() {
  const { tenantId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const [pollIntervalMs, setPollIntervalMs] = useState(20000)
  const { tenant, state } = useTenantRealtime(tenantId, {
    pollIntervalMs,
  })
  const prefersReducedMotion = useReducedMotion()

  const rawMesa = searchParams.get('mesa')
  const parsedMesa =
    rawMesa !== null && rawMesa.trim() !== '' ? Number(rawMesa) : Number.NaN
  const hasExplicitTable =
    Number.isInteger(parsedMesa) && parsedMesa >= 1 && parsedMesa <= tenant.tableCount
  const tableNumber = hasExplicitTable ? parsedMesa : 4
  const splashTableNumber = hasExplicitTable ? parsedMesa : null

  const [activeCategory, setActiveCategory] = useState<'all' | MenuCategoryId>('all')
  const [onlySinTacc, setOnlySinTacc] = useState(false)
  const [tableMenuOpen, setTableMenuOpen] = useState(false)
  const tableSwitcherRef = useRef<HTMLDivElement>(null)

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
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false)
  const [cartError, setCartError] = useState<string | null>(null)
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
    if (!tableMenuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (
        tableSwitcherRef.current &&
        !tableSwitcherRef.current.contains(event.target as Node)
      ) {
        setTableMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTableMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [tableMenuOpen])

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

  const tableOrders = useMemo(
    () => state.orders.filter((o) => o.tableNumber === tableNumber),
    [state.orders, tableNumber]
  )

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
    return tenant.menu.filter((item) => {
      const catOk = activeCategory === 'all' || item.category === activeCategory
      const taccOk = !onlySinTacc || item.badges.includes('Sin TACC')
      return catOk && taccOk
    })
  }, [tenant.menu, activeCategory, onlySinTacc])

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

  const handleAddToCart = (incoming: CartItem) => {
    orderIdempotencyKeyRef.current = null
    setCartError(null)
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
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey))
  }

  const handleSubmitOrder = async (customerName?: string) => {
    if (cart.length === 0 || isSubmittingOrderRef.current) return
    isSubmittingOrderRef.current = true
    setIsSubmittingOrder(true)
    setCartError(null)

    if (!orderIdempotencyKeyRef.current) {
      orderIdempotencyKeyRef.current =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `ord_${crypto.randomUUID().slice(0, 14)}`
          : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    }

    const itemsToSubmit = cart
    const idempotencyKey = orderIdempotencyKeyRef.current

    try {
      const result = await realtimeStore.submitOrder(
        tenant.id,
        tableNumber,
        itemsToSubmit,
        customerName || currentMember?.name,
        idempotencyKey
      )

      if (!result.ok) {
        // Nunca perder el carrito ante error de red o rechazo temporal
        setCartError(
          result.error ||
            'No pudimos confirmar el pedido con la barra. Tu carrito sigue guardado: tocá para reintentar.'
        )
        return
      }

      // Éxito confirmado por el servidor: recién ahí limpiar carrito y cerrar drawer
      orderIdempotencyKeyRef.current = null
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
    try {
      const res = await realtimeStore.callWaiter(tenant.id, tableNumber)
      if (!res.ok) {
        setToast(res.error || 'Sin señal para avisar al mozo. Intentá nuevamente.')
        return
      }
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
    try {
      const res = await realtimeStore.requestBill(tenant.id, tableNumber, method)
      if (!res.ok) {
        setBillError(
          res.error || 'Sin señal para pedir la cuenta. Intentá de nuevo en unos segundos.'
        )
        return
      }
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

  const handleSelectTable = (num: number) => {
    setSearchParams({ mesa: String(num) }, { replace: true })
    setTableMenuOpen(false)
    setToast(`Cambiaste a Mesa ${num}`)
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

            {/* Indicador Mesa + Selector discreto para demo */}
            <div
              ref={tableSwitcherRef}
              className="relative flex items-center gap-1.5 shrink-0"
            >
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={TACTILE_SPRING}
                onClick={() => setTableMenuOpen((v) => !v)}
                aria-expanded={tableMenuOpen}
                aria-label="Cambiar número de mesa"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3.5 py-2 text-xs font-semibold cursor-pointer hover:opacity-92 transition-opacity shadow-xs"
              >
                <span className="relative flex size-2 shrink-0" aria-hidden="true">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-80" />
                  <span className="relative inline-flex size-2 rounded-full bg-accent" />
                </span>
                <span>Mesa {tableNumber}</span>
                <motion.span
                  animate={{ rotate: tableMenuOpen ? 180 : 0 }}
                  transition={CATEGORY_PILL_SPRING}
                  className="inline-flex items-center"
                >
                  <ChevronDown className="size-3.5 opacity-80" />
                </motion.span>
              </motion.button>

              <AnimatePresence>
                {tableMenuOpen && (
                  <motion.div
                    key="table-switcher-popover"
                    initial={{ opacity: 0, scale: 0.94, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 top-10 z-30 w-44 rounded-xl border border-border bg-card p-2 shadow-lg"
                  >
                    <p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                      Probar otra mesa
                    </p>
                    <div className="grid grid-cols-2 gap-1">
                      {Array.from({ length: tenant.tableCount }, (_, i) => i + 1).map(
                        (num) => (
                          <motion.button
                            key={num}
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            transition={TACTILE_SPRING}
                            onClick={() => handleSelectTable(num)}
                            className={cn(
                              'rounded-lg px-2 py-1.5 text-xs font-semibold text-left cursor-pointer transition-colors',
                              num === tableNumber
                                ? 'bg-primary text-primary-foreground'
                                : 'hover:bg-subtle text-foreground'
                            )}
                          >
                            Mesa {num}
                          </motion.button>
                        )
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Info real del local + acceso a Club y Caja */}
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              {tenant.bakeryPartner && (
                <span className="truncate">
                  Pastelería propia{' '}
                  <strong className="text-foreground font-medium">
                    {tenant.bakeryPartner}
                  </strong>
                </span>
              )}
              {tenant.petFriendly && (
                <span className="inline-flex items-center gap-1 text-primary font-medium">
                  <PawPrint className="size-3" />
                  Pet friendly
                </span>
              )}
            </div>

            <Link
              to={`/${tenant.id}/admin`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-muted-foreground hover:text-primary hover:bg-primary-soft transition-colors shrink-0"
              title="Abrir panel de caja y salón"
            >
              <LayoutDashboard className="size-3.5" />
              Caja
            </Link>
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
                'relative overflow-hidden flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs sm:text-sm font-semibold transition-colors cursor-pointer',
                waiterCooldown > 0
                  ? 'border-status-waiter/55 bg-waiter-soft text-foreground cursor-default'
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
              </span>
              <span className="relative z-10 truncate">
                {waiterCooldown > 0 ? `Mozo en camino (${waiterCooldown}s)` : 'Llamar al mozo'}
              </span>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => {
                setBillError(null)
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
                        onClick={() => setSelectedProduct(item)}
                        className="group py-4 first:pt-1 flex items-start gap-3.5 cursor-pointer"
                      >
                        <div className="flex-1 min-w-0 space-y-1.5">
                          {item.badges.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {item.badges.map((badge) => (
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

                          <h3 className="font-editorial text-[17px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors">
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
                              whileTap={{ scale: 0.96 }}
                              transition={TACTILE_SPRING}
                              onClick={(e) => handleQuickAdd(item, e)}
                              aria-label={`Agregar ${item.name}`}
                              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-subtle px-4 py-2 text-xs font-semibold text-foreground hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
                            >
                              <Plus className="size-3.5" />
                              Agregar
                            </motion.button>
                          </div>
                        </div>

                        <div className="relative size-24 sm:size-26 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-subtle">
                          <img
                            src={item.image}
                            alt={item.name}
                            loading="lazy"
                            className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.06] group-active:scale-[1.03]"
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
                    ? `Tenés ${currentMember.points} puntos acumulados. Sumás 1 pt cada ${formatARS(tenant.loyaltyConfig.arsPerPoint)} y podés canjear premios directo desde tu tarjeta.`
                    : `Verificá tu email en 2 pasos, arrancá con ${tenant.loyaltyConfig.welcomeBonusPoints} pts de bienvenida y recibí ${tenant.club.welcomeCouponBenefit}.`}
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

          <footer className="pt-2 pb-4 text-center text-xs text-muted-foreground space-y-1">
            <p>{tenant.hours}</p>
            <p>
              {tenant.name} · {tenant.address} · {tenant.instagramHandle}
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
        item={selectedProduct}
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
        onClose={() => {
          if (!isSubmittingOrder) {
            setCartError(null)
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
        accumulatedTotal={tableState?.currentTotal ?? 0}
        alreadyRequested={tableState?.status === 'requesting_bill'}
        activePaymentMethod={tableState?.paymentMethod}
        isSubmitting={requestingBill}
        submitError={billError}
        onClose={() => {
          if (!requestingBill) {
            setBillError(null)
            setBillOpen(false)
          }
        }}
        onRequestBill={handleRequestBill}
      />

      <VirtualWaiterModal
        open={waiterAiOpen}
        tenant={tenant}
        onClose={() => setWaiterAiOpen(false)}
        onSelectProduct={(item) => setSelectedProduct(item)}
      />

      <ClubBohemiaModal
        open={clubOpen}
        tenant={tenant}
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
