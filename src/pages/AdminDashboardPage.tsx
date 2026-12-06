import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertCircle,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Gift,
  KeyRound,
  LayoutGrid,
  Loader2,
  Lock,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Sparkles,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { TenantLogo } from '@/components/TenantLogo'
import { AdminLockScreen } from '@/components/admin/AdminLockScreen'
import { AiAnalystPanel } from '@/components/admin/AiAnalystPanel'
import { ChangePasswordModal } from '@/components/admin/ChangePasswordModal'
import { ClubCrmPanel } from '@/components/admin/ClubCrmPanel'
import { MenuManagerPanel } from '@/components/admin/MenuManagerPanel'
import { ShiftClosePanel } from '@/components/admin/ShiftClosePanel'
import { TableQRModal } from '@/components/admin/TableQRModal'
import { WaitersManagerPanel } from '@/components/admin/WaitersManagerPanel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { resolveTenant } from '@/config/tenants'
import { useTenantRealtime } from '@/hooks/useTenantRealtime'
import { playSoftChime } from '@/lib/sound'
import { cn, formatARS, formatClock } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  LiveAlert,
  OrderStatus,
  PaymentMethod,
  TableStatus,
  WaiterProfile,
} from '@/types/domain'

type AdminTab = 'salon' | 'menu' | 'shift' | 'waiters' | 'club' | 'ai'

const TABLE_STATUS_META: Record<
  TableStatus,
  {
    label: string
    badgeVariant: 'free' | 'occupied' | 'waiter' | 'bill'
    cardClass: string
  }
> = {
  free: {
    label: 'Libre',
    badgeVariant: 'free',
    cardClass: 'border-border bg-card',
  },
  occupied: {
    label: 'Ocupada',
    badgeVariant: 'occupied',
    cardClass: 'border-primary/30 bg-card',
  },
  calling_waiter: {
    label: 'Llamando al mozo',
    badgeVariant: 'waiter',
    cardClass: 'border-status-waiter bg-waiter-soft shadow-sm',
  },
  requesting_bill: {
    label: 'Pidiendo cuenta',
    badgeVariant: 'bill',
    cardClass: 'border-status-bill bg-bill-soft shadow-sm',
  },
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta',
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string
    next?: OrderStatus
    nextLabel?: string
    variant: 'default' | 'waiter' | 'accent' | 'free'
    actionVariant?: 'default' | 'secondary' | 'accent'
  }
> = {
  new: {
    label: 'Nuevo',
    next: 'preparing',
    nextLabel: 'Aceptar y preparar',
    variant: 'default',
    actionVariant: 'default',
  },
  preparing: {
    label: 'En preparación',
    next: 'ready',
    nextLabel: 'Marcar listo',
    variant: 'waiter',
    actionVariant: 'secondary',
  },
  ready: {
    label: 'Listo en barra',
    next: 'delivered',
    nextLabel: 'Entregado',
    variant: 'accent',
    actionVariant: 'accent',
  },
  delivered: {
    label: 'Entregado',
    variant: 'free',
  },
}

const ORDER_STATUS_PRIORITY: Record<OrderStatus, number> = {
  new: 0,
  preparing: 1,
  ready: 2,
  delivered: 3,
}

const TAB_SPRING = { type: 'spring' as const, stiffness: 460, damping: 34 }
const LAYOUT_SPRING = { type: 'spring' as const, stiffness: 420, damping: 34 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatElapsed(isoDate: string, nowMs: number): string {
  const parsed = new Date(isoDate).getTime()
  if (Number.isNaN(parsed)) return 'Recién'
  const mins = Math.max(0, Math.floor((nowMs - parsed) / 60_000))
  if (mins < 1) return 'Recién'
  if (mins === 1) return 'hace 1 min'
  if (mins < 60) return `hace ${mins} min`
  const hours = Math.floor(mins / 60)
  const remMins = mins % 60
  if (remMins === 0) return hours === 1 ? 'hace 1 h' : `hace ${hours} h`
  return `hace ${hours} h ${remMins} min`
}

export function AdminDashboardPage() {
  const { tenantId } = useParams()
  const resolvedTenant = resolveTenant(tenantId)
  const prefersReducedMotion = useReducedMotion()
  const [tokenSession, setTokenSession] = useState<{ tenantId: string; token: string | null }>(
    () => ({
      tenantId: resolvedTenant.id,
      token: realtimeStore.getStoredAdminToken(resolvedTenant.id),
    })
  )
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [liveBanner, setLiveBanner] = useState<LiveAlert | null>(null)
  const [waiterToast, setWaiterToast] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<AdminTab>('salon')
  const [qrTableNumber, setQrTableNumber] = useState<number | null>(null)
  const [orderFilter, setOrderFilter] = useState<'pending' | 'history'>('pending')
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [updatingTables, setUpdatingTables] = useState(false)
  const [tableCountError, setTableCountError] = useState<string | null>(null)
  const [advancingOrderIds, setAdvancingOrderIds] = useState<Record<string, boolean>>({})
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [waiters, setWaiters] = useState<WaiterProfile[]>([])

  const adminToken =
    tokenSession.tenantId === resolvedTenant.id
      ? tokenSession.token
      : realtimeStore.getStoredAdminToken(resolvedTenant.id)

  useEffect(() => {
    setTokenSession({
      tenantId: resolvedTenant.id,
      token: realtimeStore.getStoredAdminToken(resolvedTenant.id),
    })
    setLiveBanner(null)
    setQrTableNumber(null)
    setChangePasswordOpen(false)
    setTableCountError(null)
    setWaiters([])
  }, [resolvedTenant.id])

  const handleUnauthorized = useCallback(() => {
    realtimeStore.clearAdminToken(resolvedTenant.id)
    setTokenSession({ tenantId: resolvedTenant.id, token: null })
    setLiveBanner(null)
    setQrTableNumber(null)
    setChangePasswordOpen(false)
  }, [resolvedTenant.id])

  const handleIncomingAlert = useCallback(
    (alert: LiveAlert) => {
      if (!adminToken || alert.acknowledged) return
      setLiveBanner(alert)
      if (soundEnabled && alert.type !== 'club') {
        playSoftChime(alert.type)
      }
    },
    [adminToken, soundEnabled]
  )

  const { tenant, state, syncMode } = useTenantRealtime(tenantId, {
    onIncomingAlert: handleIncomingAlert,
    onUnauthorized: handleUnauthorized,
    pollIntervalMs: 4000,
    adminToken,
    enabled: Boolean(adminToken),
  })

  // Cargar equipo de mozos al abrir Cierre de Turno para la tabla de rendimiento
  useEffect(() => {
    if (!adminToken || activeTab !== 'shift') return

    let cancelled = false
    const loadWaiters = async () => {
      try {
        const res = await realtimeStore.listWaiters(tenant.id)
        if (!cancelled && res.ok) {
          setWaiters(res.waiters)
        }
      } catch {
        // Mantener lista previa ante fallo transitorio
      }
    }

    void loadWaiters()
    return () => {
      cancelled = true
    }
  }, [adminToken, activeTab, tenant.id])

  // Auto-ocultar el banner en vivo de Caja cuando un mozo (o cualquier dispositivo) atiende la alerta o mesa
  useEffect(() => {
    if (!liveBanner) return

    const syncedAlert = state.alerts.find((a) => a.id === liveBanner.id)
    const table = liveBanner.tableNumber ? state.tables[liveBanner.tableNumber] : undefined

    const alertAcknowledged = syncedAlert?.acknowledged === true
    const waiterCallResolved =
      liveBanner.type === 'waiter' &&
      table !== undefined &&
      table.status !== 'calling_waiter'
    const billCallResolved =
      liveBanner.type === 'bill' &&
      table !== undefined &&
      table.status !== 'requesting_bill'

    if (alertAcknowledged || waiterCallResolved || billCallResolved) {
      setLiveBanner(null)
      if (syncedAlert?.handledByWaiter && liveBanner.tableNumber) {
        setWaiterToast(
          `Mesa ${liveBanner.tableNumber} atendida por ${syncedAlert.handledByWaiter}`
        )
      }
    }
  }, [liveBanner, state.alerts, state.tables])

  useEffect(() => {
    if (!waiterToast) return
    const timer = window.setTimeout(() => setWaiterToast(null), 3500)
    return () => window.clearTimeout(timer)
  }, [waiterToast])

  useEffect(() => {
    if (!adminToken) return
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [adminToken])

  useEffect(() => {
    document.title = adminToken
      ? `${tenant.name} · Panel de Gestión`
      : `${tenant.name} · Acceso a Gestión`
  }, [tenant.name, adminToken])

  const tablesList = useMemo(
    () =>
      Object.values(state.tables).sort((a, b) => a.tableNumber - b.tableNumber),
    [state.tables]
  )

  const todayKey = toLocalDateKey(new Date())

  // En la vista en vivo del Salón mostramos comandas abiertas y las del turno de hoy
  // (evitando saturar cocina/barra con comandas cerradas de días anteriores)
  const liveShiftOrders = useMemo(
    () =>
      state.orders.filter((o) => {
        if (!o.isClosed) return true
        const dt = new Date(o.createdAt)
        if (Number.isNaN(dt.getTime())) return false
        return toLocalDateKey(dt) === todayKey
      }),
    [state.orders, todayKey]
  )

  const activeTablesCount = tablesList.filter((t) => t.status !== 'free').length
  const urgentTablesCount = tablesList.filter(
    (t) => t.status === 'calling_waiter' || t.status === 'requesting_bill'
  ).length
  const totalRevenue = liveShiftOrders.reduce((sum, o) => sum + o.total, 0)
  const dormantClubCount = state.clubMembers.filter(
    (m) => m.daysSinceLastVisit >= 30
  ).length

  const menuItems = useMemo(
    () => (Array.isArray(state.menu) ? state.menu : tenant.menu),
    [state.menu, tenant.menu]
  )
  const outOfStockCount = useMemo(
    () => menuItems.filter((item) => item.inStock === false).length,
    [menuItems]
  )

  const tableCount = state.settings?.tableCount ?? tenant.tableCount

  const effectiveTenant = useMemo(
    () => ({
      ...tenant,
      tableCount,
      menu: menuItems,
      loyaltyConfig: state.settings?.loyaltyConfig ?? tenant.loyaltyConfig,
    }),
    [tenant, tableCount, menuItems, state.settings?.loyaltyConfig]
  )

  const pendingOrders = useMemo(() => {
    return state.orders
      .filter((o) => !o.isClosed && o.status !== 'delivered')
      .sort((a, b) => {
        const priorityDiff =
          ORDER_STATUS_PRIORITY[a.status] - ORDER_STATUS_PRIORITY[b.status]
        if (priorityDiff !== 0) return priorityDiff
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      })
  }, [state.orders])

  const historyOrders = useMemo(() => {
    return liveShiftOrders
      .filter((o) => o.isClosed || o.status === 'delivered')
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      )
  }, [liveShiftOrders])

  const pendingOrdersCount = pendingOrders.length

  const handleToggleSound = () => {
    const next = !soundEnabled
    setSoundEnabled(next)
    if (next) playSoftChime('order')
  }

  const handleChangeTableCount = async (delta: -1 | 1) => {
    if (updatingTables) return
    const nextCount = Math.max(1, Math.min(60, tableCount + delta))
    if (nextCount === tableCount) return

    setUpdatingTables(true)
    setTableCountError(null)
    try {
      const res = await realtimeStore.updateTenantSettings(tenant.id, {
        tableCount: nextCount,
      })
      if (res.ok) {
        const finalCount = res.settings?.tableCount ?? nextCount
        setWaiterToast(
          `Salón actualizado a ${finalCount} ${finalCount === 1 ? 'mesa' : 'mesas'}`
        )
      } else {
        const fallbackMessage =
          res.code === 'TABLES_OCCUPIED'
            ? res.occupiedTables && res.occupiedTables.length > 0
              ? `No podés reducir a ${nextCount} mesas porque las mesas ${res.occupiedTables.join(', ')} tienen actividad o pedidos abiertos.`
              : `No podés reducir a ${nextCount} mesas porque hay mesas ocupadas o con pedidos abiertos.`
            : 'No se pudo actualizar la cantidad de mesas del salón.'
        setTableCountError(res.error || fallbackMessage)
      }
    } catch {
      setTableCountError('Sin conexión con el servidor al actualizar las mesas del salón.')
    } finally {
      setUpdatingTables(false)
    }
  }

  const handleAdvanceOrder = async (orderId: string, nextStatus: OrderStatus) => {
    if (advancingOrderIds[orderId]) return
    setAdvancingOrderIds((prev) => ({ ...prev, [orderId]: true }))
    try {
      const ok = await realtimeStore.updateOrderStatus(tenant.id, orderId, nextStatus)
      if (!ok) {
        setWaiterToast('No se pudo actualizar el estado de la comanda.')
      }
    } catch {
      setWaiterToast('Sin conexión al actualizar el estado de la comanda.')
    } finally {
      setAdvancingOrderIds((prev) => {
        const next = { ...prev }
        delete next[orderId]
        return next
      })
    }
  }

  const handleLockPanel = () => {
    realtimeStore.clearAdminToken(tenant.id)
    setTokenSession({ tenantId: tenant.id, token: null })
    setLiveBanner(null)
    setQrTableNumber(null)
    setChangePasswordOpen(false)
  }

  if (!adminToken) {
    return (
      <AdminLockScreen
        tenant={tenant}
        onUnlocked={(token) => setTokenSession({ tenantId: tenant.id, token })}
      />
    )
  }

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* Barra superior responsiva */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-5 lg:px-8 min-h-16 py-2.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <TenantLogo tenant={tenant} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-editorial text-base sm:text-lg font-semibold leading-tight truncate">
                  {tenant.name} · Gestión
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-free-soft text-status-free px-2.5 py-0.5 text-xs font-semibold shrink-0">
                  <span className="relative inline-flex size-2 items-center justify-center">
                    {!prefersReducedMotion && (
                      <motion.span
                        className="absolute inset-0 rounded-full bg-status-free"
                        animate={{ scale: [1, 2.3], opacity: [0.6, 0] }}
                        transition={{
                          duration: 2,
                          repeat: Infinity,
                          ease: 'easeOut',
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative size-1.5 rounded-full bg-status-free" />
                  </span>
                  {syncMode === 'cloud' ? 'En vivo · D1' : 'En vivo'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {tenant.address}, {tenant.city}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              data-testid="toggle-sound-button"
              onClick={handleToggleSound}
              title="Activar o silenciar alertas sonoras"
              aria-label={soundEnabled ? 'Silenciar alertas sonoras' : 'Activar alertas sonoras'}
              className="min-h-11"
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="size-4 text-primary" />
                  <span className="hidden sm:inline">Sonido activo</span>
                </>
              ) : (
                <>
                  <VolumeX className="size-4 text-muted-foreground" />
                  <span className="hidden sm:inline">Silenciado</span>
                </>
              )}
            </Button>

            <Button
              variant="outline"
              size="sm"
              data-testid="change-password-button"
              onClick={() => setChangePasswordOpen(true)}
              title="Cambiar contraseña de gestión"
              aria-label="Cambiar contraseña"
              className="min-h-11"
            >
              <KeyRound className="size-4 text-secondary" />
              <span className="hidden sm:inline">Contraseña</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              data-testid="lock-admin-panel"
              onClick={handleLockPanel}
              title="Bloquear panel de gestión"
              aria-label="Bloquear panel"
              className="min-h-11"
            >
              <Lock className="size-4 text-muted-foreground" />
              <span className="hidden sm:inline">Bloquear</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 sm:px-5 lg:px-8 py-6 space-y-6">
        {/* Banner instantáneo de alerta en tiempo real */}
        <AnimatePresence mode="wait" initial={false}>
          {liveBanner ? (
            <motion.div
              key={liveBanner.id}
              data-testid="admin-live-banner"
              role="alert"
              layout
              initial={{ opacity: 0, y: -14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.985, transition: { duration: 0.1 } }}
              transition={{ type: 'spring', stiffness: 440, damping: 32 }}
              className={cn(
                'rounded-2xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm',
                liveBanner.type === 'bill'
                  ? 'border-status-bill bg-bill-soft'
                  : liveBanner.type === 'waiter'
                    ? 'border-status-waiter bg-waiter-soft'
                    : 'border-primary/40 bg-primary-soft'
              )}
            >
              <div className="flex items-center gap-3">
                {liveBanner.type === 'bill' ? (
                  <motion.span
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : { scale: [1, 1.14, 1], opacity: [1, 0.72, 1] }
                    }
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                    className="inline-flex shrink-0"
                  >
                    <Receipt className="size-5 text-status-bill" />
                  </motion.span>
                ) : liveBanner.type === 'waiter' ? (
                  <motion.span
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : { rotate: [0, -14, 14, -10, 10, 0] }
                    }
                    transition={{
                      duration: 0.7,
                      repeat: Infinity,
                      repeatDelay: 1.1,
                      ease: 'easeInOut',
                    }}
                    className="inline-flex shrink-0 origin-top"
                  >
                    <BellRing className="size-5 text-foreground" />
                  </motion.span>
                ) : (
                  <ChefHat className="size-5 text-primary shrink-0" />
                )}
                <div>
                  <p className="text-sm font-bold text-foreground">{liveBanner.message}</p>
                  <p className="text-xs text-muted-foreground">
                    Recibido en tiempo real a las {formatClock(liveBanner.createdAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {liveBanner.tableNumber && liveBanner.type === 'waiter' && (
                  <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                    <Button
                      size="sm"
                      onClick={() => {
                        void realtimeStore.markTableAttended(tenant.id, liveBanner.tableNumber!)
                        setLiveBanner(null)
                      }}
                    >
                      Marcar atendido
                    </Button>
                  </motion.div>
                )}
                <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void realtimeStore.acknowledgeAlerts(tenant.id)
                      setLiveBanner(null)
                    }}
                  >
                    Entendido
                  </Button>
                </motion.div>
              </div>
            </motion.div>
          ) : waiterToast ? (
            <motion.div
              key={waiterToast}
              data-testid="admin-waiter-resolved-toast"
              role="status"
              layout
              initial={{ opacity: 0, y: -10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.985, transition: { duration: 0.14 } }}
              transition={{ type: 'spring', stiffness: 440, damping: 32 }}
              className="rounded-2xl border border-status-free/40 bg-free-soft px-5 py-3 flex items-center gap-2.5 text-sm font-semibold text-foreground shadow-xs"
            >
              <CheckCircle2 className="size-4 text-status-free shrink-0" />
              <span>{waiterToast}</span>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* KPIs del turno */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4" aria-label="Resumen operativo">
          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Mesas activas</p>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {activeTablesCount} / {tableCount}
              </p>
              <AnimatePresence initial={false}>
                {urgentTablesCount > 0 && (
                  <motion.span
                    key={urgentTablesCount}
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    transition={TAP_SPRING}
                    className="inline-flex"
                  >
                    <Badge variant="waiter">{urgentTablesCount} con alerta</Badge>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </Card>

          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Comandas en curso</p>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {pendingOrdersCount}
              </p>
              <span className="text-xs text-muted-foreground tabular-nums">
                {liveShiftOrders.length} hoy
              </span>
            </div>
          </Card>

          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Facturación del turno</p>
            <p className="text-2xl font-bold tabular-nums text-primary">
              {formatARS(totalRevenue)}
            </p>
          </Card>

          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{tenant.club.name}</p>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {state.clubMembers.length} socios
              </p>
              {dormantClubCount > 0 && (
                <Badge variant="bill">{dormantClubCount} +30d</Badge>
              )}
            </div>
          </Card>
        </section>

        {/* Navegación principal del Panel */}
        <LayoutGroup id="admin-nav-tabs">
          <div
            role="tablist"
            aria-label="Módulos de gestión"
            className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
          >
            <button
              type="button"
              role="tab"
              data-testid="admin-tab-salon"
              aria-selected={activeTab === 'salon'}
              onClick={() => setActiveTab('salon')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'salon'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'salon' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <LayoutGrid className="size-4" />
                Salón y Comandas
                {pendingOrdersCount + urgentTablesCount > 0 && (
                  <span className="rounded-full bg-accent text-accent-foreground px-2 py-0.5 text-xs font-bold tabular-nums">
                    {pendingOrdersCount + urgentTablesCount}
                  </span>
                )}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="admin-tab-menu"
              aria-selected={activeTab === 'menu'}
              onClick={() => setActiveTab('menu')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'menu'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'menu' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <UtensilsCrossed className="size-4" />
                Carta & Stock
                {outOfStockCount > 0 && (
                  <span className="rounded-full bg-status-bill text-white px-2 py-0.5 text-xs font-bold tabular-nums">
                    {outOfStockCount}
                  </span>
                )}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="admin-tab-shift"
              aria-selected={activeTab === 'shift'}
              onClick={() => setActiveTab('shift')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'shift'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'shift' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <BarChart3 className="size-4" />
                Cierre de Turno
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="admin-tab-waiters"
              aria-selected={activeTab === 'waiters'}
              onClick={() => setActiveTab('waiters')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'waiters'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'waiters' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <Users className="size-4" />
                Equipo / Mozos
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="admin-tab-club"
              aria-selected={activeTab === 'club'}
              onClick={() => setActiveTab('club')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'club'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'club' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <Gift className="size-4" />
                CRM {tenant.club.name}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="admin-tab-ai"
              aria-selected={activeTab === 'ai'}
              onClick={() => setActiveTab('ai')}
              className={cn(
                'relative inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 sm:px-4 py-2 text-sm font-semibold transition-colors cursor-pointer select-none',
                activeTab === 'ai'
                  ? 'border-transparent text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-subtle'
              )}
            >
              {activeTab === 'ai' && (
                <motion.div
                  layoutId="adminActiveTab"
                  transition={TAB_SPRING}
                  className="absolute -inset-px rounded-xl bg-primary shadow-xs"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <Sparkles className="size-4" />
                Diagnóstico IA
              </span>
            </button>
          </div>
        </LayoutGroup>

        {/* Contenido según módulo activo */}
        <AnimatePresence mode="wait" initial={false}>
          {activeTab === 'salon' && (
            <motion.div
              key="tab-salon"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="grid xl:grid-cols-[1.35fr_1fr] gap-6 items-start"
            >
              {/* Mapa de Mesas en Vivo */}
              <section className="space-y-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-editorial text-2xl font-semibold text-foreground">
                        Mapa de Mesas en Vivo
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Sincronizado al instante con cada mesa conectada al QR.
                      </p>
                    </div>

                    <div
                      data-testid="table-count-control"
                      className="inline-flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-1.5 shadow-2xs shrink-0"
                    >
                      <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                        Mesas del salón
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-border/75 bg-subtle/70 p-0.5">
                        <button
                          type="button"
                          data-testid="table-count-dec"
                          disabled={tableCount <= 1 || updatingTables}
                          onClick={() => void handleChangeTableCount(-1)}
                          aria-label="Reducir cantidad de mesas"
                          title="Quitar una mesa"
                          className="inline-flex size-8 items-center justify-center rounded-md bg-card text-foreground border border-border/70 transition-colors hover:bg-subtle cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span
                          data-testid="table-count-value"
                          className="min-w-8 text-center text-sm font-bold tabular-nums text-foreground select-none"
                        >
                          {tableCount}
                        </span>
                        <button
                          type="button"
                          data-testid="table-count-inc"
                          disabled={tableCount >= 60 || updatingTables}
                          onClick={() => void handleChangeTableCount(1)}
                          aria-label="Aumentar cantidad de mesas"
                          title="Agregar una mesa"
                          className="inline-flex size-8 items-center justify-center rounded-md bg-card text-foreground border border-border/70 transition-colors hover:bg-subtle cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      {updatingTables && (
                        <Loader2
                          className="size-3.5 animate-spin text-primary shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="free">Libre</Badge>
                    <Badge variant="occupied">Ocupada</Badge>
                    <Badge variant="waiter">Llamando mozo</Badge>
                    <Badge variant="bill">Pidiendo cuenta</Badge>
                  </div>

                  <AnimatePresence initial={false}>
                    {tableCountError && (
                      <motion.div
                        key="table-count-error"
                        data-testid="table-count-error"
                        role="alert"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6, transition: { duration: 0.14 } }}
                        transition={{ duration: 0.18 }}
                        className="rounded-xl border border-status-bill/40 bg-bill-soft px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs font-semibold text-status-bill"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertCircle className="size-4 shrink-0 mt-0.5" />
                          <span className="leading-snug">{tableCountError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTableCountError(null)}
                          aria-label="Cerrar aviso"
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-status-bill/80 hover:bg-card/60 hover:text-status-bill cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <LayoutGroup id="admin-tables">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {tablesList.map((table) => {
                      const meta = TABLE_STATUS_META[table.status]
                      const isWaiter = table.status === 'calling_waiter'
                      const isBill = table.status === 'requesting_bill'
                      const isUrgent = isWaiter || isBill

                      return (
                        <motion.div
                          key={table.tableNumber}
                          layout
                          transition={{ layout: LAYOUT_SPRING }}
                          data-testid={`table-card-${table.tableNumber}`}
                          className={cn(
                            'relative rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-colors duration-200',
                            meta.cardClass
                          )}
                        >
                          {/* Halo perimetral GPU para mesas urgentes */}
                          {isUrgent && !prefersReducedMotion && (
                            <motion.span
                              aria-hidden="true"
                              className={cn(
                                'pointer-events-none absolute -inset-[1px] rounded-2xl border-2',
                                isWaiter ? 'border-status-waiter/75' : 'border-status-bill/75'
                              )}
                              animate={{ scale: [1, 1.03], opacity: [0.65, 0] }}
                              transition={{
                                duration: isBill ? 1.55 : 1.75,
                                repeat: Infinity,
                                ease: 'easeOut',
                              }}
                            />
                          )}

                          <div className="space-y-2.5">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                                <div className="flex items-center gap-2 shrink-0">
                                  <h3 className="font-editorial text-xl font-semibold leading-none text-foreground whitespace-nowrap">
                                    Mesa {table.tableNumber}
                                  </h3>

                                  {/* Baliza pulsante + onda expansiva */}
                                  {isUrgent && (
                                    <span
                                      className="relative inline-flex size-2.5 shrink-0 items-center justify-center"
                                      aria-hidden="true"
                                    >
                                      {!prefersReducedMotion && (
                                        <>
                                          <motion.span
                                            className={cn(
                                              'absolute inset-0 rounded-full',
                                              isWaiter ? 'bg-status-waiter' : 'bg-status-bill'
                                            )}
                                            animate={{ scale: [1, 2.7], opacity: [0.8, 0] }}
                                            transition={{
                                              duration: 1.5,
                                              repeat: Infinity,
                                              ease: 'easeOut',
                                            }}
                                          />
                                          <motion.span
                                            className={cn(
                                              'absolute inset-0 rounded-full',
                                              isWaiter ? 'bg-status-waiter' : 'bg-status-bill'
                                            )}
                                            animate={{ scale: [1, 2.7], opacity: [0.65, 0] }}
                                            transition={{
                                              duration: 1.5,
                                              delay: 0.55,
                                              repeat: Infinity,
                                              ease: 'easeOut',
                                            }}
                                          />
                                        </>
                                      )}
                                      <span
                                        className={cn(
                                          'relative size-2 rounded-full',
                                          isWaiter ? 'bg-status-waiter' : 'bg-status-bill'
                                        )}
                                      />
                                    </span>
                                  )}
                                </div>

                                {!isUrgent ? (
                                  <motion.span
                                    key={table.status}
                                    initial={{ scale: 0.88, opacity: 0.6 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    transition={TAP_SPRING}
                                    className="inline-flex shrink-0"
                                  >
                                    <Badge variant={meta.badgeVariant}>{meta.label}</Badge>
                                  </motion.span>
                                ) : (
                                  table.lastEventAt && (
                                    <p className="text-[11px] text-muted-foreground whitespace-nowrap">
                                      {formatElapsed(table.lastEventAt, nowTick)}
                                    </p>
                                  )
                                )}
                              </div>

                              {isUrgent ? (
                                <motion.span
                                  key={table.status}
                                  initial={{ scale: 0.88, opacity: 0.6 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={TAP_SPRING}
                                  className="inline-flex"
                                >
                                  <Badge variant={meta.badgeVariant}>
                                    {isWaiter && (
                                      <motion.span
                                        animate={
                                          prefersReducedMotion
                                            ? undefined
                                            : { rotate: [0, -16, 16, -11, 11, 0] }
                                        }
                                        transition={{
                                          duration: 0.7,
                                          repeat: Infinity,
                                          repeatDelay: 1.15,
                                          ease: 'easeInOut',
                                        }}
                                        className="inline-flex origin-top"
                                        aria-hidden="true"
                                      >
                                        <BellRing className="size-3" />
                                      </motion.span>
                                    )}
                                    {isBill && (
                                      <motion.span
                                        animate={
                                          prefersReducedMotion
                                            ? undefined
                                            : { scale: [1, 1.16, 1], opacity: [1, 0.7, 1] }
                                        }
                                        transition={{
                                          duration: 1.35,
                                          repeat: Infinity,
                                          ease: 'easeInOut',
                                        }}
                                        className="inline-flex"
                                        aria-hidden="true"
                                      >
                                        <Receipt className="size-3" />
                                      </motion.span>
                                    )}
                                    {meta.label}
                                  </Badge>
                                </motion.span>
                              ) : (
                                table.lastEventAt &&
                                table.status !== 'free' && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {formatElapsed(table.lastEventAt, nowTick)}
                                  </p>
                                )
                              )}
                            </div>

                            <div className="flex items-baseline justify-between pt-1">
                              <span className="text-xs text-muted-foreground">Acumulado</span>
                              <span className="text-base font-bold tabular-nums text-foreground">
                                {formatARS(table.currentTotal)}
                              </span>
                            </div>

                            <AnimatePresence initial={false}>
                              {table.status === 'requesting_bill' && table.paymentMethod && (
                                <motion.div
                                  key={`payment-${table.paymentMethod}`}
                                  initial={{ opacity: 0, y: -4, scale: 0.97 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: -4, scale: 0.97 }}
                                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                                  className="rounded-lg bg-card/85 border border-status-bill/25 px-2.5 py-1.5 text-xs font-semibold text-status-bill flex items-center gap-1.5"
                                >
                                  <motion.span
                                    animate={
                                      prefersReducedMotion
                                        ? undefined
                                        : { scale: [1, 1.14, 1], opacity: [1, 0.72, 1] }
                                    }
                                    transition={{
                                      duration: 1.4,
                                      repeat: Infinity,
                                      ease: 'easeInOut',
                                    }}
                                    className="inline-flex shrink-0"
                                  >
                                    <Receipt className="size-3.5" />
                                  </motion.span>
                                  Paga con {PAYMENT_LABEL[table.paymentMethod]}
                                </motion.div>
                              )}
                            </AnimatePresence>

                            {(() => {
                              if (table.status !== 'requesting_bill') return null
                              const billAlert = state.alerts.find(
                                (a) =>
                                  a.type === 'bill' &&
                                  a.tableNumber === table.tableNumber &&
                                  a.acknowledged &&
                                  Boolean(a.handledByWaiter)
                              )
                              if (!billAlert?.handledByWaiter) return null
                              return (
                                <p className="text-[11px] font-semibold text-status-free flex items-center gap-1">
                                  <CheckCircle2 className="size-3.5 shrink-0" />
                                  Atendido por {billAlert.handledByWaiter}
                                </p>
                              )
                            })()}
                          </div>

                          <div className="space-y-2 pt-2 border-t border-border/70">
                            {table.status === 'calling_waiter' && (
                              <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                                <Button
                                  size="sm"
                                  className="w-full"
                                  onClick={() =>
                                    void realtimeStore.markTableAttended(
                                      tenant.id,
                                      table.tableNumber
                                    )
                                  }
                                >
                                  <Check className="size-3.5" />
                                  Marcar atendido
                                </Button>
                              </motion.div>
                            )}

                            {table.status === 'requesting_bill' && (
                              <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="w-full"
                                  onClick={() =>
                                    void realtimeStore.closeTable(
                                      tenant.id,
                                      table.tableNumber,
                                      table.paymentMethod
                                    )
                                  }
                                >
                                  <CheckCircle2 className="size-3.5" />
                                  Cobrar y cerrar mesa
                                </Button>
                              </motion.div>
                            )}

                            {table.status === 'occupied' && (
                              <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="w-full"
                                  onClick={() =>
                                    void realtimeStore.closeTable(
                                      tenant.id,
                                      table.tableNumber,
                                      table.paymentMethod
                                    )
                                  }
                                >
                                  Cerrar mesa
                                </Button>
                              </motion.div>
                            )}

                            <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                              <Button
                                size="sm"
                                variant="subtle"
                                className="w-full"
                                onClick={() => setQrTableNumber(table.tableNumber)}
                              >
                                <QrCode className="size-3.5" />
                                Ver QR de Mesa
                              </Button>
                            </motion.div>
                          </div>
                        </motion.div>
                      )
                    })}
                  </div>
                </LayoutGroup>
              </section>

              {/* Comandas en Tiempo Real */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-foreground">
                      Comandas en Tiempo Real
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Prioridad de cocina y barra en un toque.
                    </p>
                  </div>

                  <LayoutGroup id="admin-order-filter">
                    <div
                      role="tablist"
                      aria-label="Filtro de comandas"
                      className="inline-flex max-w-full rounded-lg border border-border bg-card p-0.5 text-xs"
                    >
                      <button
                        type="button"
                        role="tab"
                        data-testid="orders-filter-pending"
                        aria-selected={orderFilter === 'pending'}
                        data-active={orderFilter === 'pending' ? 'true' : 'false'}
                        onClick={() => setOrderFilter('pending')}
                        className={cn(
                          'relative min-h-10 rounded-md px-3 py-1.5 font-semibold cursor-pointer transition-colors select-none',
                          orderFilter === 'pending'
                            ? 'text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {orderFilter === 'pending' && (
                          <motion.div
                            layoutId="adminOrderFilterPill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-md bg-primary"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10 tabular-nums">
                          Pendientes ({pendingOrdersCount})
                        </span>
                      </button>

                      <button
                        type="button"
                        role="tab"
                        data-testid="orders-filter-history"
                        aria-selected={orderFilter === 'history'}
                        data-active={orderFilter === 'history' ? 'true' : 'false'}
                        onClick={() => setOrderFilter('history')}
                        className={cn(
                          'relative min-h-10 rounded-md px-3 py-1.5 font-semibold cursor-pointer transition-colors select-none',
                          orderFilter === 'history'
                            ? 'text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {orderFilter === 'history' && (
                          <motion.div
                            layoutId="adminOrderFilterPill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-md bg-primary"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10 tabular-nums">
                          Historial del turno ({historyOrders.length})
                        </span>
                      </button>
                    </div>
                  </LayoutGroup>
                </div>

                <LayoutGroup id="admin-orders">
                  <div className="relative flex flex-col gap-3">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {orderFilter === 'pending' ? (
                        pendingOrders.length === 0 ? (
                          <motion.div
                            key="empty-pending-orders"
                            layout
                            initial={{ opacity: 0, scale: 0.98 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.14 } }}
                            transition={{ duration: 0.18 }}
                          >
                            <Card className="p-8 text-center space-y-1.5">
                              <ChefHat className="size-7 mx-auto text-muted-foreground/60" />
                              <p className="text-sm font-semibold text-foreground">
                                Sin comandas pendientes
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Cuando una mesa envíe un pedido desde la carta digital, aparece acá al instante.
                              </p>
                            </Card>
                          </motion.div>
                        ) : (
                          pendingOrders.map((order) => {
                            const statusMeta = ORDER_STATUS_META[order.status]
                            const isAdvancing = Boolean(advancingOrderIds[order.id])
                            const isClubRedemption =
                              Boolean(order.isRewardRedemption) ||
                              order.total === 0 ||
                              order.items.some((i) => i.name.includes('CANJE CLUB'))

                            return (
                              <motion.div
                                key={`pending-${order.id}`}
                                layout
                                data-testid={`order-card-${order.id}`}
                                data-reward-redemption={isClubRedemption ? 'true' : undefined}
                                initial={{ opacity: 0, y: -12, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                                transition={{
                                  layout: LAYOUT_SPRING,
                                  opacity: { duration: 0.2 },
                                  y: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
                                  scale: { duration: 0.2 },
                                }}
                                className={cn(
                                  'rounded-2xl border bg-card text-card-foreground p-4 space-y-3.5 transition-colors duration-200',
                                  isClubRedemption
                                    ? 'border-2 border-accent bg-accent-soft/55 shadow-xs'
                                    : [
                                        order.status === 'new' &&
                                          'border-2 border-primary/50 bg-primary-soft/35 shadow-xs',
                                        order.status === 'preparing' &&
                                          'border-status-waiter/55 bg-waiter-soft/25',
                                        order.status === 'ready' &&
                                          'border-accent bg-accent-soft/45 shadow-xs',
                                      ]
                                )}
                              >
                                {/* Cabecera de lectura inmediata (1 segundo) */}
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                      <h3 className="font-editorial text-xl sm:text-2xl font-bold leading-none text-foreground">
                                        Mesa {order.tableNumber}
                                      </h3>
                                      {isClubRedemption && (
                                        <Badge
                                          variant="accent"
                                          data-testid={`order-club-badge-${order.id}`}
                                          className="border border-accent/70 bg-accent text-accent-foreground font-bold"
                                        >
                                          <Gift className="size-3" />
                                          CANJE CLUB
                                        </Badge>
                                      )}
                                    </div>

                                    <motion.span
                                      key={order.status}
                                      initial={{ scale: 0.86, opacity: 0.6 }}
                                      animate={{ scale: 1, opacity: 1 }}
                                      transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                                      className="inline-flex shrink-0"
                                    >
                                      <Badge variant={statusMeta.variant} className="font-semibold">
                                        {statusMeta.label}
                                      </Badge>
                                    </motion.span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                    <span className="inline-flex items-center gap-1 font-semibold text-foreground/85">
                                      <Clock className="size-3.5 text-muted-foreground" />
                                      {formatElapsed(order.createdAt, nowTick)}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">{formatClock(order.createdAt)}</span>
                                    {order.customerName && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-medium text-foreground/85 truncate max-w-[180px]">
                                          {order.customerName}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                {/* Lista de ítems de alto contraste */}
                                <ul className="space-y-2.5 border-y border-border/80 py-3">
                                  {order.items.map((item) => (
                                    <li key={item.cartKey} className="flex items-start gap-2.5">
                                      <span className="inline-flex min-w-8 shrink-0 items-center justify-center rounded-md bg-primary/12 px-1.5 py-0.5 text-sm font-extrabold tabular-nums text-primary">
                                        {item.quantity}×
                                      </span>
                                      <div className="min-w-0 flex-1 space-y-0.5">
                                        <p className="text-sm sm:text-[15px] font-semibold leading-snug text-foreground">
                                          {item.name}
                                        </p>
                                        {item.options.length > 0 && (
                                          <p className="text-xs text-muted-foreground leading-snug">
                                            {item.options.map((o) => o.optionLabel).join(' · ')}
                                          </p>
                                        )}
                                        {item.notes && (
                                          <p className="mt-1 inline-block rounded-md border border-status-waiter/45 bg-waiter-soft/75 px-2 py-0.5 text-xs font-semibold text-foreground">
                                            Nota: “{item.notes}”
                                          </p>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ul>

                                {/* Total sutil + único botón principal de acción */}
                                <div className="space-y-2.5">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="text-muted-foreground font-medium">
                                      {isClubRedemption ? (
                                        <span className="font-semibold text-accent-foreground">
                                          🎁 Premio del Club · Sin cargo
                                        </span>
                                      ) : (
                                        <>
                                          Total{' '}
                                          <strong className="text-sm font-bold tabular-nums text-foreground">
                                            {formatARS(order.total)}
                                          </strong>
                                        </>
                                      )}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      {order.id}
                                    </span>
                                  </div>

                                  {statusMeta.next && (
                                    <Button
                                      size="default"
                                      data-testid={`order-next-action-${order.id}`}
                                      variant={statusMeta.actionVariant ?? 'default'}
                                      disabled={isAdvancing}
                                      className="w-full min-h-11 text-sm font-bold"
                                      onClick={() =>
                                        void handleAdvanceOrder(order.id, statusMeta.next!)
                                      }
                                    >
                                      {isAdvancing && (
                                        <Loader2 className="size-4 animate-spin shrink-0" />
                                      )}
                                      {statusMeta.nextLabel}
                                    </Button>
                                  )}
                                </div>
                              </motion.div>
                            )
                          })
                        )
                      ) : historyOrders.length === 0 ? (
                        <motion.div
                          key="empty-history-orders"
                          layout
                          initial={{ opacity: 0, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.14 } }}
                          transition={{ duration: 0.18 }}
                        >
                          <Card className="p-8 text-center space-y-1.5">
                            <CheckCircle2 className="size-7 mx-auto text-muted-foreground/60" />
                            <p className="text-sm font-semibold text-foreground">
                              Todavía no hay comandas entregadas hoy
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Las comandas marcadas como entregadas aparecerán resumidas acá durante el turno.
                            </p>
                          </Card>
                        </motion.div>
                      ) : (
                        historyOrders.map((order) => {
                          const isClubRedemption =
                            Boolean(order.isRewardRedemption) ||
                            order.total === 0 ||
                            order.items.some((i) => i.name.includes('CANJE CLUB'))

                          const itemsSummary = order.items
                            .map((item) => `${item.quantity}× ${item.name}`)
                            .join(' · ')

                          return (
                            <motion.div
                              key={`history-${order.id}`}
                              layout
                              data-testid={`order-card-${order.id}`}
                              data-reward-redemption={isClubRedemption ? 'true' : undefined}
                              initial={{ opacity: 0, y: -8, scale: 0.99 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
                              transition={{ layout: LAYOUT_SPRING, duration: 0.18 }}
                              className={cn(
                                'rounded-xl border border-border/80 bg-card/85 px-3.5 py-3 space-y-1.5 transition-colors',
                                order.isClosed && 'bg-subtle/45 opacity-90',
                                isClubRedemption && 'border-accent/60 bg-accent-soft/25'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="font-editorial text-base font-bold text-foreground">
                                    Mesa {order.tableNumber}
                                  </span>
                                  <span className="text-xs text-muted-foreground tabular-nums">
                                    · {formatClock(order.createdAt)}
                                  </span>
                                  {order.customerName && (
                                    <span className="text-xs text-muted-foreground truncate max-w-[140px]">
                                      · {order.customerName}
                                    </span>
                                  )}
                                  {isClubRedemption && (
                                    <Badge
                                      variant="accent"
                                      data-testid={`order-club-badge-${order.id}`}
                                      className="text-[11px] font-semibold"
                                    >
                                      <Gift className="size-3" />
                                      Canje Club
                                    </Badge>
                                  )}
                                  {order.isClosed && (
                                    <Badge variant="outline" className="text-[11px]">
                                      Cobrada
                                      {order.paymentMethod
                                        ? ` · ${PAYMENT_LABEL[order.paymentMethod]}`
                                        : ''}
                                    </Badge>
                                  )}
                                </div>

                                <span className="text-sm font-bold tabular-nums text-foreground shrink-0">
                                  {isClubRedemption ? '$0' : formatARS(order.total)}
                                </span>
                              </div>

                              <p className="text-xs text-muted-foreground leading-snug line-clamp-2">
                                {itemsSummary}
                              </p>

                              <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                                <span
                                  data-testid={`order-delivered-meta-${order.id}`}
                                  className="inline-flex items-center gap-1 font-semibold text-status-free"
                                >
                                  <CheckCircle2 className="size-3.5 shrink-0" />
                                  {order.handledByWaiter
                                    ? `Entregado · ${order.handledByWaiter}`
                                    : 'Entregado'}
                                </span>
                                <span className="text-[11px] text-muted-foreground/80 tabular-nums">
                                  {order.id}
                                </span>
                              </div>
                            </motion.div>
                          )
                        })
                      )}
                    </AnimatePresence>
                  </div>
                </LayoutGroup>
              </section>
            </motion.div>
          )}

          {activeTab === 'menu' && (
            <motion.div
              key="tab-menu"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <MenuManagerPanel tenant={effectiveTenant} items={menuItems} />
            </motion.div>
          )}

          {activeTab === 'shift' && (
            <motion.div
              key="tab-shift"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <ShiftClosePanel
                tenant={effectiveTenant}
                orders={state.orders}
                tables={state.tables}
                waiters={waiters}
                clubMembers={state.clubMembers}
              />
            </motion.div>
          )}

          {activeTab === 'waiters' && (
            <motion.div
              key="tab-waiters"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <WaitersManagerPanel tenant={effectiveTenant} />
            </motion.div>
          )}

          {activeTab === 'club' && (
            <motion.div
              key="tab-club"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <ClubCrmPanel tenant={effectiveTenant} members={state.clubMembers} />
            </motion.div>
          )}

          {activeTab === 'ai' && (
            <motion.div
              key="tab-ai"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              <AiAnalystPanel tenant={effectiveTenant} state={state} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <TableQRModal
        tenant={effectiveTenant}
        tableNumber={qrTableNumber}
        onClose={() => setQrTableNumber(null)}
      />

      <ChangePasswordModal
        tenant={effectiveTenant}
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        onPasswordChanged={() => {
          setTokenSession({
            tenantId: tenant.id,
            token: realtimeStore.getStoredAdminToken(tenant.id),
          })
          setWaiterToast('Contraseña de Gestión actualizada correctamente.')
        }}
      />
    </div>
  )
}
