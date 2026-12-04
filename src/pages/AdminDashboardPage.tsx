import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  Gift,
  LayoutGrid,
  QrCode,
  Receipt,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { TenantLogo } from '@/components/TenantLogo'
import { AiAnalystPanel } from '@/components/admin/AiAnalystPanel'
import { ClubCrmPanel } from '@/components/admin/ClubCrmPanel'
import { TableQRModal } from '@/components/admin/TableQRModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTenantRealtime } from '@/hooks/useTenantRealtime'
import { playSoftChime } from '@/lib/sound'
import { cn, formatARS, formatClock, formatTimeAgo } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { LiveAlert, OrderStatus, PaymentMethod, TableStatus } from '@/types/domain'

type AdminTab = 'salon' | 'club' | 'ai'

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
    cardClass: 'border-status-waiter bg-waiter-soft animate-pulse-amber',
  },
  requesting_bill: {
    label: 'Pidiendo cuenta',
    badgeVariant: 'bill',
    cardClass: 'border-status-bill bg-bill-soft animate-pulse-bill',
  },
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta',
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; next?: OrderStatus; nextLabel?: string; variant: 'default' | 'waiter' | 'free' }
> = {
  new: {
    label: 'Nuevo',
    next: 'preparing',
    nextLabel: 'En preparación',
    variant: 'default',
  },
  preparing: {
    label: 'En preparación',
    next: 'delivered',
    nextLabel: 'Marcar entregado',
    variant: 'waiter',
  },
  delivered: {
    label: 'Entregado',
    variant: 'free',
  },
}

export function AdminDashboardPage() {
  const { tenantId } = useParams()
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [liveBanner, setLiveBanner] = useState<LiveAlert | null>(null)
  const [activeTab, setActiveTab] = useState<AdminTab>('salon')
  const [qrTableNumber, setQrTableNumber] = useState<number | null>(null)
  const [orderFilter, setOrderFilter] = useState<'active' | 'all'>('all')

  const handleIncomingAlert = useCallback(
    (alert: LiveAlert) => {
      setLiveBanner(alert)
      if (soundEnabled && alert.type !== 'club') {
        playSoftChime(alert.type)
      }
    },
    [soundEnabled]
  )

  const { tenant, state } = useTenantRealtime(tenantId, {
    onIncomingAlert: handleIncomingAlert,
  })

  useEffect(() => {
    document.title = `${tenant.name} · Panel Caja y Salón`
  }, [tenant.name])

  const tablesList = useMemo(
    () =>
      Object.values(state.tables).sort((a, b) => a.tableNumber - b.tableNumber),
    [state.tables]
  )

  const activeTablesCount = tablesList.filter((t) => t.status !== 'free').length
  const urgentTablesCount = tablesList.filter(
    (t) => t.status === 'calling_waiter' || t.status === 'requesting_bill'
  ).length
  const pendingOrdersCount = state.orders.filter((o) => o.status !== 'delivered').length
  const totalRevenue = state.orders.reduce((sum, o) => sum + o.total, 0)
  const dormantClubCount = state.clubMembers.filter(
    (m) => m.daysSinceLastVisit >= 30
  ).length

  const visibleOrders = useMemo(() => {
    if (orderFilter === 'active') {
      return state.orders.filter((o) => o.status !== 'delivered')
    }
    return state.orders
  }, [state.orders, orderFilter])

  const handleToggleSound = () => {
    const next = !soundEnabled
    setSoundEnabled(next)
    if (next) playSoftChime('order')
  }

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* Barra superior Desktop-First */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1400px] px-5 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <TenantLogo tenant={tenant} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-editorial text-lg font-semibold leading-tight truncate">
                  {tenant.name} · Caja y Salón
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-free-soft text-status-free px-2.5 py-0.5 text-xs font-semibold">
                  <span className="size-1.5 rounded-full bg-status-free" />
                  En vivo
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {tenant.address}, {tenant.city}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleToggleSound}
              title="Activar o silenciar alertas sonoras"
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="size-4 text-primary" />
                  <span className="hidden md:inline">Sonido activo</span>
                </>
              ) : (
                <>
                  <VolumeX className="size-4 text-muted-foreground" />
                  <span className="hidden md:inline">Silenciado</span>
                </>
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                realtimeStore.resetDemo(tenant.id)
                setLiveBanner(null)
              }}
              title="Restablecer mesas y pedidos de demostración"
            >
              <RotateCcw className="size-4" />
              <span className="hidden lg:inline">Reiniciar demo</span>
            </Button>

            <Link
              to={`/${tenant.id}?mesa=4`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-92 transition-opacity"
            >
              <ExternalLink className="size-3.5" />
              Abrir Carta Mesa 4
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 lg:px-8 py-6 space-y-6">
        {/* Banner instantáneo de alerta en tiempo real */}
        {liveBanner && (
          <div
            role="alert"
            className={cn(
              'rounded-2xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 animate-pop-in',
              liveBanner.type === 'bill'
                ? 'border-status-bill bg-bill-soft'
                : liveBanner.type === 'waiter'
                  ? 'border-status-waiter bg-waiter-soft'
                  : 'border-primary/40 bg-primary-soft'
            )}
          >
            <div className="flex items-center gap-3">
              {liveBanner.type === 'bill' ? (
                <Receipt className="size-5 text-status-bill shrink-0" />
              ) : liveBanner.type === 'waiter' ? (
                <BellRing className="size-5 text-foreground shrink-0" />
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
                <Button
                  size="sm"
                  onClick={() => {
                    realtimeStore.markTableAttended(tenant.id, liveBanner.tableNumber!)
                    setLiveBanner(null)
                  }}
                >
                  Marcar atendido
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setLiveBanner(null)}>
                Entendido
              </Button>
            </div>
          </div>
        )}

        {/* KPIs del turno */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Resumen operativo">
          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Mesas activas</p>
            <div className="flex items-baseline justify-between">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {activeTablesCount} / {tenant.tableCount}
              </p>
              {urgentTablesCount > 0 && (
                <Badge variant="waiter">{urgentTablesCount} con alerta</Badge>
              )}
            </div>
          </Card>

          <Card className="p-4 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Comandas en curso</p>
            <div className="flex items-baseline justify-between">
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {pendingOrdersCount}
              </p>
              <span className="text-xs text-muted-foreground tabular-nums">
                {state.orders.length} totales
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
            <div className="flex items-baseline justify-between">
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
        <div
          role="tablist"
          aria-label="Módulos de administración"
          className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'salon'}
            onClick={() => setActiveTab('salon')}
            className={cn(
              'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer',
              activeTab === 'salon'
                ? 'bg-primary text-primary-foreground'
                : 'bg-card border border-border text-foreground hover:bg-subtle'
            )}
          >
            <LayoutGrid className="size-4" />
            Salón y Comandas
            {pendingOrdersCount + urgentTablesCount > 0 && (
              <span className="rounded-full bg-accent text-accent-foreground px-2 py-0.5 text-xs font-bold tabular-nums">
                {pendingOrdersCount + urgentTablesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'club'}
            onClick={() => setActiveTab('club')}
            className={cn(
              'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer',
              activeTab === 'club'
                ? 'bg-primary text-primary-foreground'
                : 'bg-card border border-border text-foreground hover:bg-subtle'
            )}
          >
            <Gift className="size-4" />
            CRM {tenant.club.name}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ai'}
            onClick={() => setActiveTab('ai')}
            className={cn(
              'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer',
              activeTab === 'ai'
                ? 'bg-primary text-primary-foreground'
                : 'bg-card border border-border text-foreground hover:bg-subtle'
            )}
          >
            <Sparkles className="size-4" />
            Diagnóstico IA del Local
          </button>
        </div>

        {/* Contenido según módulo activo */}
        {activeTab === 'salon' && (
          <div className="grid xl:grid-cols-[1.35fr_1fr] gap-6 items-start">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {tablesList.map((table) => {
                  const meta = TABLE_STATUS_META[table.status]
                  return (
                    <div
                      key={table.tableNumber}
                      data-testid={`table-card-${table.tableNumber}`}
                      className={cn(
                        'rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-all',
                        meta.cardClass
                      )}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-editorial text-xl font-semibold leading-none text-foreground">
                              Mesa {table.tableNumber}
                            </h3>
                            {table.lastEventAt && table.status !== 'free' && (
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                {formatTimeAgo(table.lastEventAt)}
                              </p>
                            )}
                          </div>
                          <Badge variant={meta.badgeVariant}>{meta.label}</Badge>
                        </div>

                        <div className="flex items-baseline justify-between pt-1">
                          <span className="text-xs text-muted-foreground">Acumulado</span>
                          <span className="text-base font-bold tabular-nums text-foreground">
                            {formatARS(table.currentTotal)}
                          </span>
                        </div>

                        {table.status === 'requesting_bill' && table.paymentMethod && (
                          <div className="rounded-lg bg-card/85 border border-status-bill/25 px-2.5 py-1.5 text-xs font-semibold text-status-bill flex items-center gap-1.5">
                            <Receipt className="size-3.5 shrink-0" />
                            Paga con {PAYMENT_LABEL[table.paymentMethod]}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 pt-2 border-t border-border/70">
                        {table.status === 'calling_waiter' && (
                          <Button
                            size="sm"
                            className="w-full"
                            onClick={() =>
                              realtimeStore.markTableAttended(tenant.id, table.tableNumber)
                            }
                          >
                            <Check className="size-3.5" />
                            Marcar atendido
                          </Button>
                        )}

                        {table.status === 'requesting_bill' && (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="w-full"
                            onClick={() =>
                              realtimeStore.closeTable(tenant.id, table.tableNumber)
                            }
                          >
                            <CheckCircle2 className="size-3.5" />
                            Cobrar y cerrar mesa
                          </Button>
                        )}

                        {table.status === 'occupied' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            onClick={() =>
                              realtimeStore.closeTable(tenant.id, table.tableNumber)
                            }
                          >
                            Cerrar mesa
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="subtle"
                          className="w-full"
                          onClick={() => setQrTableNumber(table.tableNumber)}
                        >
                          <QrCode className="size-3.5" />
                          Ver QR de Mesa
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {/* Comandas en Tiempo Real */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-2xl font-semibold text-foreground">
                    Comandas en Tiempo Real
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Flujo de barra y cocina: Nuevo → En preparación → Entregado.
                  </p>
                </div>

                <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setOrderFilter('all')}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-semibold cursor-pointer',
                      orderFilter === 'all'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Todas ({state.orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderFilter('active')}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-semibold cursor-pointer',
                      orderFilter === 'active'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Pendientes ({pendingOrdersCount})
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {visibleOrders.length === 0 ? (
                  <Card className="p-8 text-center space-y-1.5">
                    <ChefHat className="size-7 mx-auto text-muted-foreground/60" />
                    <p className="text-sm font-semibold text-foreground">
                      Sin comandas pendientes
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Cuando una mesa envíe un pedido desde la carta digital, aparece acá al instante.
                    </p>
                  </Card>
                ) : (
                  visibleOrders.map((order) => {
                    const statusMeta = ORDER_STATUS_META[order.status]
                    return (
                      <Card
                        key={order.id}
                        data-testid={`order-card-${order.id}`}
                        className={cn(
                          'p-4 space-y-3 transition-colors',
                          order.status === 'new' && 'border-primary/45 bg-primary-soft/35'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="rounded-md bg-primary text-primary-foreground px-2 py-0.5 text-xs font-bold">
                                Mesa {order.tableNumber}
                              </span>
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

                          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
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
                                {formatARS(item.unitPrice * item.quantity)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        <div className="flex items-center justify-between gap-3">
                          <span className="text-base font-bold tabular-nums text-foreground">
                            {formatARS(order.total)}
                          </span>

                          {statusMeta.next ? (
                            <Button
                              size="sm"
                              variant={order.status === 'new' ? 'default' : 'secondary'}
                              onClick={() =>
                                realtimeStore.updateOrderStatus(
                                  tenant.id,
                                  order.id,
                                  statusMeta.next!
                                )
                              }
                            >
                              {statusMeta.nextLabel}
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-free">
                              <CheckCircle2 className="size-4" />
                              Servido en mesa
                            </span>
                          )}
                        </div>
                      </Card>
                    )
                  })
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'club' && (
          <ClubCrmPanel tenant={tenant} members={state.clubMembers} />
        )}

        {activeTab === 'ai' && <AiAnalystPanel tenant={tenant} state={state} />}
      </main>

      <TableQRModal
        tenant={tenant}
        tableNumber={qrTableNumber}
        onClose={() => setQrTableNumber(null)}
      />
    </div>
  )
}
