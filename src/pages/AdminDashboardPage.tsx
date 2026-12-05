import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  Gift,
  KeyRound,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  MapPinOff,
  QrCode,
  Receipt,
  RotateCcw,
  Sparkles,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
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
import { cn, formatARS, formatClock, formatTimeAgo } from '@/lib/utils'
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
  }
> = {
  new: {
    label: 'Nuevo',
    next: 'preparing',
    nextLabel: 'En preparación',
    variant: 'default',
  },
  preparing: {
    label: 'En preparación',
    next: 'ready',
    nextLabel: 'Listo en barra',
    variant: 'waiter',
  },
  ready: {
    label: 'Listo en barra',
    next: 'delivered',
    nextLabel: 'Marcar entregado',
    variant: 'accent',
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
  const [orderFilter, setOrderFilter] = useState<'active' | 'all'>('all')
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [togglingGeofence, setTogglingGeofence] = useState(false)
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
  const pendingOrdersCount = state.orders.filter(
    (o) => !o.isClosed && o.status !== 'delivered'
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

  const requireGeofence = Boolean(state.settings?.requireGeofence)
  const geofenceRadius = state.settings?.location?.radiusMeters ?? 150

  const visibleOrders = useMemo(() => {
    const filtered =
      orderFilter === 'active'
        ? state.orders.filter((o) => !o.isClosed && o.status !== 'delivered')
        : liveShiftOrders

    return [...filtered].sort((a, b) => {
      const closedDiff = Number(Boolean(a.isClosed)) - Number(Boolean(b.isClosed))
      if (closedDiff !== 0) return closedDiff
      const priorityDiff =
        ORDER_STATUS_PRIORITY[a.status] - ORDER_STATUS_PRIORITY[b.status]
      if (priorityDiff !== 0) return priorityDiff
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })
  }, [state.orders, liveShiftOrders, orderFilter])

  const handleToggleSound = () => {
    const next = !soundEnabled
    setSoundEnabled(next)
    if (next) playSoftChime('order')
  }

  const handleToggleGeofence = async () => {
    if (togglingGeofence) return
    setTogglingGeofence(true)
    const nextValue = !requireGeofence
    try {
      const res = await realtimeStore.updateTenantSettings(tenant.id, {
        requireGeofence: nextValue,
      })
      if (res.ok) {
        setWaiterToast(
          nextValue
            ? `Geocerca GPS (${geofenceRadius}m) activada: solo pedidos dentro del local.`
            : 'Modo Demo activo: pedidos sin restricción de ubicación GPS.'
        )
      } else {
        setWaiterToast(res.error || 'No se pudo actualizar la configuración de geocerca.')
      }
    } catch {
      setWaiterToast('Sin conexión al cambiar la geocerca GPS.')
    } finally {
      setTogglingGeofence(false)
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
            {/* Interruptor rápido Geocerca GPS / Modo Demo */}
            <button
              type="button"
              role="switch"
              aria-checked={requireGeofence}
              data-testid="geofence-toggle"
              disabled={togglingGeofence}
              onClick={() => void handleToggleGeofence()}
              title={
                requireGeofence
                  ? `Geocerca GPS activa (${geofenceRadius}m): exige ubicación dentro del local`
                  : `Modo Demo: permite pedidos sin validar radio GPS (${geofenceRadius}m)`
              }
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-xs font-semibold transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                requireGeofence
                  ? 'border-status-free/45 bg-free-soft text-status-free hover:border-status-free/70'
                  : 'border-status-waiter/55 bg-waiter-soft text-foreground hover:border-status-waiter'
              )}
            >
              {togglingGeofence ? (
                <Loader2 className="size-3.5 animate-spin shrink-0" />
              ) : requireGeofence ? (
                <MapPin className="size-3.5 shrink-0" />
              ) : (
                <MapPinOff className="size-3.5 text-status-waiter shrink-0" />
              )}
              <span className="sm:hidden">
                {requireGeofence ? `GPS ${geofenceRadius}m` : 'GPS: Demo'}
              </span>
              <span className="hidden sm:inline whitespace-nowrap">
                Geocerca GPS ({geofenceRadius}m):{' '}
                <strong>{requireGeofence ? 'Activa' : 'Modo Demo'}</strong>
              </span>
            </button>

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
              <span className="hidden xl:inline">Contraseña</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleToggleSound}
              title="Activar o silenciar alertas sonoras"
              aria-label={soundEnabled ? 'Silenciar alertas sonoras' : 'Activar alertas sonoras'}
              className="min-h-11"
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="size-4 text-primary" />
                  <span className="hidden 2xl:inline">Sonido activo</span>
                </>
              ) : (
                <>
                  <VolumeX className="size-4 text-muted-foreground" />
                  <span className="hidden 2xl:inline">Silenciado</span>
                </>
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void realtimeStore.resetDemo(tenant.id)
                setLiveBanner(null)
              }}
              title="Restablecer mesas y pedidos de demostración"
              aria-label="Reiniciar demo"
              className="min-h-11"
            >
              <RotateCcw className="size-4" />
              <span className="hidden 2xl:inline">Reiniciar demo</span>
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
              <span className="hidden lg:inline">Bloquear</span>
            </Button>

            <Link
              to={`/${tenant.id}?mesa=4`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-92 transition-opacity shrink-0"
            >
              <ExternalLink className="size-3.5" />
              <span className="sm:hidden">Carta</span>
              <span className="hidden sm:inline">Abrir Carta Mesa 4</span>
            </Link>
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
                {activeTablesCount} / {tenant.tableCount}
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-foreground">
                      Mapa de Mesas en Vivo
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Sincronizado al instante con cada mesa conectada al QR.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="free">Libre</Badge>
                    <Badge variant="occupied">Ocupada</Badge>
                    <Badge variant="waiter">Llamando mozo</Badge>
                    <Badge variant="bill">Pidiendo cuenta</Badge>
                  </div>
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
                                      {formatTimeAgo(table.lastEventAt)}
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
                                    {formatTimeAgo(table.lastEventAt)}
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-foreground">
                      Comandas en Tiempo Real
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Flujo de barra y cocina: Nuevo → En preparación → Listo en barra → Entregado.
                    </p>
                  </div>

                  <LayoutGroup id="admin-order-filter">
                    <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs shrink-0">
                      <button
                        type="button"
                        onClick={() => setOrderFilter('all')}
                        className={cn(
                          'relative min-h-10 rounded-md px-3 py-1.5 font-semibold cursor-pointer transition-colors select-none',
                          orderFilter === 'all'
                            ? 'text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {orderFilter === 'all' && (
                          <motion.div
                            layoutId="adminOrderFilterPill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-md bg-primary"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">Turno ({liveShiftOrders.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderFilter('active')}
                        className={cn(
                          'relative min-h-10 rounded-md px-3 py-1.5 font-semibold cursor-pointer transition-colors select-none',
                          orderFilter === 'active'
                            ? 'text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {orderFilter === 'active' && (
                          <motion.div
                            layoutId="adminOrderFilterPill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-md bg-primary"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">
                          Pendientes ({pendingOrdersCount})
                        </span>
                      </button>
                    </div>
                  </LayoutGroup>
                </div>

                <LayoutGroup id="admin-orders">
                  <div className="relative flex flex-col gap-3">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {visibleOrders.length === 0 ? (
                        <motion.div
                          key="empty-orders"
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
                        visibleOrders.map((order) => {
                          const statusMeta = ORDER_STATUS_META[order.status]
                          const isClubRedemption =
                            Boolean(order.isRewardRedemption) ||
                            order.total === 0 ||
                            order.items.some((i) => i.name.includes('CANJE CLUB'))

                          return (
                            <motion.div
                              key={order.id}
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
                                'rounded-xl border border-border bg-card text-card-foreground p-4 space-y-3 transition-colors duration-200',
                                order.isClosed
                                  ? 'border-border/75 bg-subtle/40 opacity-85'
                                  : isClubRedemption
                                    ? order.status === 'delivered'
                                      ? 'border-accent/65 bg-accent-soft/30'
                                      : 'border-2 border-accent bg-accent-soft/55 shadow-xs'
                                    : [
                                        order.status === 'new' &&
                                          'border-primary/45 bg-primary-soft/35',
                                        order.status === 'preparing' &&
                                          'border-status-waiter/45 bg-waiter-soft/20',
                                        order.status === 'ready' &&
                                          'border-accent bg-accent-soft/45 shadow-xs',
                                        order.status === 'delivered' &&
                                          'border-border/80 bg-subtle/35',
                                      ]
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded-md bg-primary text-primary-foreground px-2 py-0.5 text-xs font-bold">
                                      Mesa {order.tableNumber}
                                    </span>
                                    {isClubRedemption && (
                                      <Badge
                                        variant="accent"
                                        data-testid={`order-club-badge-${order.id}`}
                                        className="border border-accent/70 bg-accent text-accent-foreground font-bold"
                                      >
                                        <Gift className="size-3" />
                                        Canje Club · $0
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
                                    <span className="text-xs font-semibold text-foreground">
                                      {order.id}
                                    </span>
                                    {order.customerName && (
                                      <span className="text-xs text-muted-foreground">
                                        · {order.customerName}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                                    <Clock className="size-3" />
                                    {formatClock(order.createdAt)} · {formatTimeAgo(order.createdAt)}
                                  </p>
                                </div>

                                <motion.span
                                  key={order.status}
                                  initial={{ scale: 0.84, opacity: 0.55 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                                  className="inline-flex shrink-0"
                                >
                                  <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                                </motion.span>
                              </div>

                              <ul className="space-y-2 border-y border-border/80 py-2.5">
                                {order.items.map((item) => (
                                  <li key={item.cartKey} className="text-sm flex justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="font-medium text-foreground">
                                        <span className="font-bold tabular-nums text-primary">
                                          {item.quantity}x
                                        </span>{' '}
                                        {item.name}
                                      </p>
                                      {item.options.length > 0 && (
                                        <p className="text-xs text-muted-foreground">
                                          {item.options.map((o) => o.optionLabel).join(', ')}
                                        </p>
                                      )}
                                      {item.notes && (
                                        <p className="text-xs italic text-secondary">
                                          Nota: "{item.notes}"
                                        </p>
                                      )}
                                    </div>
                                    <span className="text-xs font-semibold tabular-nums text-muted-foreground shrink-0">
                                      {isClubRedemption && item.unitPrice * item.quantity === 0
                                        ? 'Premio · $0'
                                        : formatARS(item.unitPrice * item.quantity)}
                                    </span>
                                  </li>
                                ))}
                              </ul>

                              <div className="flex items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={cn(
                                      'text-base font-bold tabular-nums',
                                      isClubRedemption ? 'text-accent-foreground' : 'text-foreground'
                                    )}
                                  >
                                    {formatARS(order.total)}
                                  </span>
                                  {isClubRedemption ? (
                                    <span className="text-xs font-semibold text-accent-foreground/80">
                                      Premio del Club · Sin cargo
                                    </span>
                                  ) : (
                                    order.pointsEarned != null &&
                                    order.pointsEarned > 0 && (
                                      <Badge variant="default" className="text-[11px]">
                                        +{order.pointsEarned} pts
                                      </Badge>
                                    )
                                  )}
                                </div>

                                {statusMeta.next && !order.isClosed ? (
                                  <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                                    <Button
                                      size="sm"
                                      data-testid={`order-next-status-${order.id}`}
                                      variant={
                                        order.status === 'new' || order.status === 'ready'
                                          ? 'default'
                                          : 'secondary'
                                      }
                                      onClick={() =>
                                        void realtimeStore.updateOrderStatus(
                                          tenant.id,
                                          order.id,
                                          statusMeta.next!
                                        )
                                      }
                                    >
                                      {statusMeta.nextLabel}
                                    </Button>
                                  </motion.div>
                                ) : (
                                  <motion.span
                                    data-testid={`order-delivered-meta-${order.id}`}
                                    initial={{ opacity: 0.5, scale: 0.88 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={TAP_SPRING}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-status-free"
                                  >
                                    <CheckCircle2 className="size-4" />
                                    {order.handledByWaiter
                                      ? `Entregado · ${order.handledByWaiter}`
                                      : order.isClosed
                                        ? 'Mesa cerrada'
                                        : 'Servido en mesa'}
                                  </motion.span>
                                )}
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
              <MenuManagerPanel tenant={tenant} items={menuItems} />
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
                tenant={tenant}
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
              <WaitersManagerPanel tenant={tenant} />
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
              <ClubCrmPanel tenant={tenant} members={state.clubMembers} />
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
              <AiAnalystPanel tenant={tenant} state={state} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <TableQRModal
        tenant={tenant}
        tableNumber={qrTableNumber}
        onClose={() => setQrTableNumber(null)}
      />

      <ChangePasswordModal
        tenant={tenant}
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
