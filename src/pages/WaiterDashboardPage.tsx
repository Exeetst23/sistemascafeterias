import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Gift,
  LayoutGrid,
  Loader2,
  LogOut,
  Receipt,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { TenantLogo } from '@/components/TenantLogo'
import { WaiterLockScreen } from '@/components/waiter/WaiterLockScreen'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { resolveTenant } from '@/config/tenants'
import { useTenantRealtime } from '@/hooks/useTenantRealtime'
import { playSoftChime, triggerHapticAlert, unlockAudioContext } from '@/lib/sound'
import { cn, formatARS, formatClock, formatTimeAgo } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  LiveAlert,
  PaymentMethod,
  TableState,
  TableStatus,
  WaiterSession,
} from '@/types/domain'

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta',
}

const TABLE_STATUS_COMPACT: Record<
  TableStatus,
  {
    label: string
    dotClass: string
    cardClass: string
    badgeVariant: 'free' | 'occupied' | 'waiter' | 'bill'
  }
> = {
  free: {
    label: 'Libre',
    dotClass: 'bg-status-free',
    cardClass: 'border-border bg-card',
    badgeVariant: 'free',
  },
  occupied: {
    label: 'Ocupada',
    dotClass: 'bg-primary',
    cardClass: 'border-primary/25 bg-card',
    badgeVariant: 'occupied',
  },
  calling_waiter: {
    label: 'Llama mozo',
    dotClass: 'bg-status-waiter',
    cardClass: 'border-status-waiter bg-waiter-soft',
    badgeVariant: 'waiter',
  },
  requesting_bill: {
    label: 'Pide cuenta',
    dotClass: 'bg-status-bill',
    cardClass: 'border-status-bill bg-bill-soft',
    badgeVariant: 'bill',
  },
}

const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

interface UrgentTableCall {
  table: TableState
  kind: 'waiter' | 'bill'
  since: string
  paymentMethod?: PaymentMethod
}

export function WaiterDashboardPage() {
  const { tenantId } = useParams()
  const resolvedTenant = resolveTenant(tenantId)
  const prefersReducedMotion = useReducedMotion()

  const [sessionState, setSessionState] = useState<{
    tenantId: string
    session: WaiterSession | null
  }>(() => ({
    tenantId: resolvedTenant.id,
    session: realtimeStore.getStoredWaiterSession(resolvedTenant.id),
  }))
  const [lockNotice, setLockNotice] = useState<string | null>(null)
  const [alertsEnabled, setAlertsEnabled] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [, setClockTick] = useState(0)

  const seenReadyIdsRef = useRef<Set<string> | null>(null)
  const seenUrgentAlertIdsRef = useRef<Set<string> | null>(null)

  const session =
    sessionState.tenantId === resolvedTenant.id
      ? sessionState.session
      : realtimeStore.getStoredWaiterSession(resolvedTenant.id)

  useEffect(() => {
    setSessionState({
      tenantId: resolvedTenant.id,
      session: realtimeStore.getStoredWaiterSession(resolvedTenant.id),
    })
    setLockNotice(null)
    seenReadyIdsRef.current = null
    seenUrgentAlertIdsRef.current = null
  }, [resolvedTenant.id])

  // Refresco de tiempos relativos cada 15s
  useEffect(() => {
    if (!session) return
    const timer = window.setInterval(() => setClockTick((t) => t + 1), 15_000)
    return () => window.clearInterval(timer)
  }, [session])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const handleSessionRevoked = useCallback(() => {
    realtimeStore.clearWaiterSession(resolvedTenant.id)
    setSessionState({ tenantId: resolvedTenant.id, session: null })
    setLockNotice('Tu acceso fue desactivado o expiró. Consultá en Caja.')
  }, [resolvedTenant.id])

  const notifyPocket = useCallback(
    (kind: 'waiter' | 'bill' | 'ready', bannerText: string) => {
      setToast(bannerText)
      if (!alertsEnabled) return
      triggerHapticAlert([200, 100, 200])
      playSoftChime(kind)
    },
    [alertsEnabled]
  )

  const handleIncomingAlert = useCallback(
    (alert: LiveAlert) => {
      if (!session) return
      if (alert.type === 'waiter' || alert.type === 'bill') {
        seenUrgentAlertIdsRef.current?.add(alert.id)
        notifyPocket(alert.type, alert.message)
      }
    },
    [session, notifyPocket]
  )

  const { tenant, state, syncMode } = useTenantRealtime(tenantId, {
    onIncomingAlert: handleIncomingAlert,
    onUnauthorized: handleSessionRevoked,
    pollIntervalMs: 3500,
    adminToken: null,
    waiterToken: session?.token ?? null,
    enabled: Boolean(session),
  })

  useEffect(() => {
    document.title = session
      ? `${tenant.name} · Salón (${session.waiter.name})`
      : `${tenant.name} · Acceso Mozos`
  }, [tenant.name, session])

  // Detectar nuevos pedidos en estado 'ready' o alertas urgentes recién sincronizadas
  useEffect(() => {
    if (!session) {
      seenReadyIdsRef.current = null
      seenUrgentAlertIdsRef.current = null
      return
    }

    const readyOrders = state.orders.filter((o) => o.status === 'ready')
    if (seenReadyIdsRef.current === null) {
      seenReadyIdsRef.current = new Set(readyOrders.map((o) => o.id))
    } else {
      const newlyReady = readyOrders.filter((o) => !seenReadyIdsRef.current!.has(o.id))
      for (const ord of readyOrders) {
        seenReadyIdsRef.current.add(ord.id)
      }
      if (newlyReady.length > 0) {
        const first = newlyReady[0]
        notifyPocket('ready', `Pedido listo en barra · Mesa ${first.tableNumber}`)
      }
    }

    const activeUrgentAlerts = state.alerts.filter(
      (a) => !a.acknowledged && (a.type === 'waiter' || a.type === 'bill')
    )
    if (seenUrgentAlertIdsRef.current === null) {
      seenUrgentAlertIdsRef.current = new Set(activeUrgentAlerts.map((a) => a.id))
    } else {
      const freshUrgent = activeUrgentAlerts.filter(
        (a) => !seenUrgentAlertIdsRef.current!.has(a.id)
      )
      for (const a of activeUrgentAlerts) {
        seenUrgentAlertIdsRef.current.add(a.id)
      }
      if (freshUrgent.length > 0) {
        const first = freshUrgent[0]
        notifyPocket(first.type === 'bill' ? 'bill' : 'waiter', first.message)
      }
    }
  }, [state.orders, state.alerts, session, notifyPocket])

  const tablesList = useMemo(
    () => Object.values(state.tables).sort((a, b) => a.tableNumber - b.tableNumber),
    [state.tables]
  )

  // Llamados urgentes: calling_waiter siempre + requesting_bill si aún no fue atendido por un mozo
  const urgentCalls = useMemo<UrgentTableCall[]>(() => {
    const calls: UrgentTableCall[] = []

    for (const table of tablesList) {
      if (table.status === 'calling_waiter') {
        calls.push({
          table,
          kind: 'waiter',
          since: table.waiterCalledAt || table.lastEventAt || state.updatedAt,
        })
      } else if (table.status === 'requesting_bill') {
        const tableBillAlerts = state.alerts.filter(
          (a) => a.type === 'bill' && a.tableNumber === table.tableNumber
        )
        const latestBillAlert = tableBillAlerts[0]
        const alreadyAttendedByWaiter =
          latestBillAlert !== undefined && latestBillAlert.acknowledged

        if (!alreadyAttendedByWaiter) {
          calls.push({
            table,
            kind: 'bill',
            since: table.billRequestedAt || table.lastEventAt || state.updatedAt,
            paymentMethod: table.paymentMethod,
          })
        }
      }
    }

    // Más antiguos primero (prioridad de atención)
    return calls.sort(
      (a, b) => new Date(a.since).getTime() - new Date(b.since).getTime()
    )
  }, [tablesList, state.alerts, state.updatedAt])

  // Pedidos listos en barra/cocina (status === 'ready'), más antiguos primero
  const readyOrders = useMemo(
    () =>
      state.orders
        .filter((o) => o.status === 'ready')
        .sort(
          (a, b) =>
            new Date(a.updatedAt || a.createdAt).getTime() -
            new Date(b.updatedAt || b.createdAt).getTime()
        ),
    [state.orders]
  )

  const handleToggleAlerts = () => {
    const next = !alertsEnabled
    setAlertsEnabled(next)
    if (next) {
      unlockAudioContext()
      triggerHapticAlert(60)
      playSoftChime('ready')
      setToast('Sonido y vibración activados')
    } else {
      setToast('Alertas silenciadas')
    }
  }

  const handleLogout = () => {
    realtimeStore.clearWaiterSession(tenant.id)
    setSessionState({ tenantId: tenant.id, session: null })
    setLockNotice(null)
    seenReadyIdsRef.current = null
    seenUrgentAlertIdsRef.current = null
  }

  const handleAttendTable = async (tableNumber: number) => {
    if (!session || busyKey) return
    const key = `table-${tableNumber}`
    setBusyKey(key)
    try {
      const res = await realtimeStore.waiterAckTableAlert(
        tenant.id,
        session.token,
        tableNumber
      )
      if (res.unauthorized) {
        handleSessionRevoked()
        return
      }
      if (!res.ok) {
        setToast(res.error || 'No se pudo marcar como atendido.')
        return
      }
      setToast(`Mesa ${tableNumber} atendida · ${session.waiter.name}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleDeliverOrder = async (orderId: string, tableNumber: number) => {
    if (!session || busyKey) return
    const key = `order-${orderId}`
    setBusyKey(key)
    try {
      const res = await realtimeStore.waiterDeliverOrder(tenant.id, session.token, orderId)
      if (res.unauthorized) {
        handleSessionRevoked()
        return
      }
      if (!res.ok) {
        setToast(res.error || 'No se pudo marcar el pedido como entregado.')
        return
      }
      setToast(`Entregado en Mesa ${tableNumber} · ${session.waiter.name}`)
    } finally {
      setBusyKey(null)
    }
  }

  if (!session) {
    return (
      <WaiterLockScreen
        tenant={tenant}
        initialNotice={lockNotice}
        onUnlocked={(nextSession) => {
          setLockNotice(null)
          setSessionState({ tenantId: tenant.id, session: nextSession })
          setToast(`Hola, ${nextSession.waiter.name}`)
        }}
      />
    )
  }

  const occupiedCount = tablesList.filter((t) => t.status !== 'free').length
  const liveTableCount = state.settings?.tableCount ?? tenant.tableCount

  return (
    <div
      data-testid="waiter-dashboard"
      className="min-h-dvh bg-background paper-grain text-foreground pb-10"
    >
      {/* Header Sticky Mobile-First */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[960px] px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <TenantLogo tenant={tenant} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1
                  data-testid="waiter-greeting"
                  className="font-editorial text-lg font-semibold leading-tight text-foreground truncate"
                >
                  Hola, {session.waiter.name}
                </h1>
                <span
                  className="inline-flex size-2 rounded-full bg-status-free shrink-0"
                  title={syncMode === 'cloud' ? 'Sincronizado en vivo con D1' : 'Modo local'}
                />
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {tenant.name} · Salón en vivo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              data-testid="waiter-alerts-toggle"
              aria-pressed={alertsEnabled}
              aria-label={`Sonido y vibración: ${alertsEnabled ? 'ON' : 'OFF'}`}
              whileTap={{ scale: 0.95 }}
              transition={TAP_SPRING}
              onClick={handleToggleAlerts}
              className={cn(
                'inline-flex min-h-12 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer select-none',
                alertsEnabled
                  ? 'border-primary/40 bg-primary-soft text-primary'
                  : 'border-border bg-subtle/60 text-muted-foreground'
              )}
            >
              {alertsEnabled ? (
                <>
                  <Volume2 className="size-4 shrink-0" />
                  <Vibrate className="size-3.5 shrink-0 hidden xs:inline" />
                  <span>ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="size-4 shrink-0" />
                  <span>OFF</span>
                </>
              )}
            </motion.button>

            <motion.button
              type="button"
              data-testid="waiter-logout-btn"
              aria-label="Cerrar sesión de mozo"
              title="Cambiar de mozo"
              whileTap={{ scale: 0.95 }}
              transition={TAP_SPRING}
              onClick={handleLogout}
              className="inline-flex size-12 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-subtle transition-colors cursor-pointer"
            >
              <LogOut className="size-4" />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Toast flotante */}
      <div className="pointer-events-none fixed inset-x-0 top-[74px] z-40 mx-auto flex max-w-[480px] justify-center px-4">
        <AnimatePresence mode="wait">
          {toast && (
            <motion.div
              key={toast}
              role="status"
              initial={{ opacity: 0, y: -12, scale: 0.95 }}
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

      <main className="mx-auto max-w-[960px] px-4 py-5 space-y-7">
        {/* Resumen rápido superior */}
        <section
          aria-label="Indicadores de salón"
          className="grid grid-cols-3 gap-2.5 text-center"
        >
          <div
            className={cn(
              'rounded-2xl border p-3',
              urgentCalls.length > 0
                ? 'border-status-bill/60 bg-bill-soft/65'
                : 'border-border bg-card'
            )}
          >
            <p className="font-editorial text-2xl font-bold tabular-nums text-foreground leading-none">
              {urgentCalls.length}
            </p>
            <p className="text-[11px] font-semibold text-muted-foreground mt-1">
              Llamados
            </p>
          </div>

          <div
            className={cn(
              'rounded-2xl border p-3',
              readyOrders.length > 0
                ? 'border-accent bg-accent-soft/65'
                : 'border-border bg-card'
            )}
          >
            <p className="font-editorial text-2xl font-bold tabular-nums text-foreground leading-none">
              {readyOrders.length}
            </p>
            <p className="text-[11px] font-semibold text-muted-foreground mt-1">
              Listos barra
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-3">
            <p className="font-editorial text-2xl font-bold tabular-nums text-foreground leading-none">
              {occupiedCount}/{liveTableCount}
            </p>
            <p className="text-[11px] font-semibold text-muted-foreground mt-1">
              Mesas activas
            </p>
          </div>
        </section>

        {/* 1. Urgente · Llamados de Mesa */}
        <section className="space-y-3" aria-labelledby="waiter-urgent-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="waiter-urgent-heading"
              className="font-editorial text-xl sm:text-2xl font-semibold text-foreground flex items-center gap-2"
            >
              <BellRing className="size-5 text-status-bill shrink-0" />
              Urgente · Llamados de Mesa
            </h2>
            {urgentCalls.length > 0 && (
              <Badge variant="bill">{urgentCalls.length} ahora</Badge>
            )}
          </div>

          <AnimatePresence mode="popLayout" initial={false}>
            {urgentCalls.length === 0 ? (
              <motion.div
                key="no-urgent-calls"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl border border-border bg-card/85 px-4 py-5 text-center flex items-center justify-center gap-2 text-xs font-medium text-muted-foreground"
              >
                <CheckCircle2 className="size-4 text-status-free shrink-0" />
                Sin llamados urgentes en el salón
              </motion.div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {urgentCalls.map((call) => {
                  const isBill = call.kind === 'bill'
                  const isBusy = busyKey === `table-${call.table.tableNumber}`

                  return (
                    <motion.article
                      key={`${call.kind}-${call.table.tableNumber}`}
                      layout
                      data-testid={`waiter-urgent-table-${call.table.tableNumber}`}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: -10, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.16 } }}
                      className={cn(
                        'rounded-2xl border-2 p-4 space-y-3.5 shadow-sm',
                        isBill
                          ? 'border-status-bill bg-bill-soft'
                          : 'border-status-waiter bg-waiter-soft'
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-editorial text-2xl font-bold leading-none text-foreground">
                              Mesa {call.table.tableNumber}
                            </span>
                            <Badge variant={isBill ? 'bill' : 'waiter'}>
                              {isBill ? (
                                <>
                                  <Receipt className="size-3" />
                                  Cuenta
                                </>
                              ) : (
                                <>
                                  <BellRing className="size-3" />
                                  Llamado
                                </>
                              )}
                            </Badge>
                          </div>

                          <p className="text-sm font-bold text-foreground">
                            {isBill ? '💳 Pide la cuenta' : '🙋‍♂️ Llama al mozo'}
                          </p>

                          {isBill && (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/90 pt-0.5">
                              {call.paymentMethod && (
                                <span className="rounded-md bg-card/90 border border-status-bill/25 px-2 py-0.5 font-semibold">
                                  {PAYMENT_LABEL[call.paymentMethod]}
                                </span>
                              )}
                              {call.table.currentTotal > 0 && (
                                <span className="font-bold tabular-nums">
                                  {formatARS(call.table.currentTotal)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <span className="inline-flex items-center gap-1 rounded-full bg-card/85 border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground shrink-0">
                          <Clock className="size-3 text-muted-foreground" />
                          {formatTimeAgo(call.since)}
                        </span>
                      </div>

                      <motion.div whileTap={isBusy ? undefined : { scale: 0.97 }} transition={TAP_SPRING}>
                        <Button
                          type="button"
                          size="lg"
                          data-testid={`waiter-attend-table-${call.table.tableNumber}`}
                          disabled={isBusy}
                          variant={isBill ? 'destructive' : 'default'}
                          className="w-full min-h-12 text-sm font-bold"
                          onClick={() => void handleAttendTable(call.table.tableNumber)}
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="size-4 animate-spin" />
                              Registrando…
                            </>
                          ) : (
                            <>
                              <Check className="size-4" />
                              Atendido
                            </>
                          )}
                        </Button>
                      </motion.div>
                    </motion.article>
                  )
                })}
              </div>
            )}
          </AnimatePresence>
        </section>

        {/* 2. Listos en Barra/Cocina (status === 'ready') */}
        <section className="space-y-3" aria-labelledby="waiter-ready-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="waiter-ready-heading"
              className="font-editorial text-xl sm:text-2xl font-semibold text-foreground flex items-center gap-2"
            >
              <ChefHat className="size-5 text-primary shrink-0" />
              Listos en Barra / Cocina
            </h2>
            {readyOrders.length > 0 && (
              <Badge variant="accent">{readyOrders.length} para llevar</Badge>
            )}
          </div>

          <AnimatePresence mode="popLayout" initial={false}>
            {readyOrders.length === 0 ? (
              <motion.div
                key="no-ready-orders"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl border border-border bg-card/85 px-4 py-6 text-center space-y-1"
              >
                <p className="text-xs font-semibold text-foreground">
                  Nada pendiente para retirar en barra
                </p>
                <p className="text-xs text-muted-foreground">
                  Cuando cocina o cafetería marque un pedido como listo, aparecerá acá al instante.
                </p>
              </motion.div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {readyOrders.map((order) => {
                  const isClubRedemption =
                    Boolean(order.isRewardRedemption) ||
                    order.total === 0 ||
                    order.items.some((i) => i.name.includes('CANJE CLUB'))
                  const isBusy = busyKey === `order-${order.id}`

                  return (
                    <motion.article
                      key={order.id}
                      layout
                      data-testid={`waiter-ready-order-${order.id}`}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: -10, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.16 } }}
                      className={cn(
                        'rounded-2xl border-2 p-4 space-y-3.5 shadow-sm',
                        isClubRedemption
                          ? 'border-accent bg-accent-soft/65'
                          : 'border-primary/45 bg-card'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-primary text-primary-foreground px-2.5 py-1 text-sm font-bold">
                              Mesa {order.tableNumber}
                            </span>
                            {isClubRedemption && (
                              <Badge
                                variant="accent"
                                className="border border-accent bg-accent text-accent-foreground font-bold"
                              >
                                <Gift className="size-3" />
                                🎁 CANJE CLUB
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {order.id}
                            {order.customerName ? ` · ${order.customerName}` : ''}
                          </p>
                        </div>

                        <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2.5 py-1 text-[11px] font-semibold text-foreground shrink-0">
                          <Clock className="size-3 text-muted-foreground" />
                          {formatClock(order.updatedAt || order.createdAt)}
                        </span>
                      </div>

                      <ul className="space-y-2 border-y border-border/80 py-2.5">
                        {order.items.map((item) => (
                          <li key={item.cartKey} className="text-sm leading-snug">
                            <p className="font-semibold text-foreground">
                              <span className="font-bold tabular-nums text-primary">
                                {item.quantity}x
                              </span>{' '}
                              {item.name}
                            </p>
                            {item.options.length > 0 && (
                              <p className="text-xs text-muted-foreground">
                                {item.options.map((o) => o.optionLabel).join(' · ')}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-xs italic text-secondary">
                                Nota: &ldquo;{item.notes}&rdquo;
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>

                      <motion.div whileTap={isBusy ? undefined : { scale: 0.97 }} transition={TAP_SPRING}>
                        <Button
                          type="button"
                          size="lg"
                          data-testid={`waiter-deliver-order-${order.id}`}
                          disabled={isBusy}
                          className="w-full min-h-12 text-sm font-bold"
                          onClick={() => void handleDeliverOrder(order.id, order.tableNumber)}
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="size-4 animate-spin" />
                              Marcando entrega…
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="size-4" />
                              Entregado en Mesa
                            </>
                          )}
                        </Button>
                      </motion.div>
                    </motion.article>
                  )
                })}
              </div>
            )}
          </AnimatePresence>
        </section>

        {/* 3. Mapa Rápido de Mesas */}
        <section className="space-y-3" aria-labelledby="waiter-map-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="waiter-map-heading"
              className="font-editorial text-xl sm:text-2xl font-semibold text-foreground flex items-center gap-2"
            >
              <LayoutGrid className="size-5 text-secondary shrink-0" />
              Mapa Rápido de Mesas
            </h2>
            <span className="text-xs text-muted-foreground">Solo lectura de salón</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {tablesList.map((table) => {
              const meta = TABLE_STATUS_COMPACT[table.status]
              return (
                <div
                  key={table.tableNumber}
                  data-testid={`waiter-map-table-${table.tableNumber}`}
                  className={cn(
                    'rounded-xl border p-3 flex flex-col justify-between gap-2 transition-colors',
                    meta.cardClass
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-editorial text-base font-semibold text-foreground">
                      Mesa {table.tableNumber}
                    </span>
                    <span
                      className={cn('size-2.5 rounded-full shrink-0', meta.dotClass)}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <Badge variant={meta.badgeVariant} className="text-[10px] px-2 py-0.5">
                      {meta.label}
                    </Badge>
                    {table.currentTotal > 0 && (
                      <span className="text-[11px] font-bold tabular-nums text-foreground">
                        {formatARS(table.currentTotal)}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </main>
    </div>
  )
}
