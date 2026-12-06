import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  AIBusinessDiagnosis,
  AIDiagnosisMetrics,
  TenantConfig,
  TenantRuntimeState,
} from '@/types/domain'

interface AiAnalystPanelProps {
  tenant: TenantConfig
  state: TenantRuntimeState
}

const CARD_SPRING = { type: 'spring' as const, stiffness: 380, damping: 30 }
const BAR_SPRING = { type: 'spring' as const, stiffness: 280, damping: 26 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

function formatDateTimeAR(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return ''
  }
}

export function AiAnalystPanel({ tenant, state }: AiAnalystPanelProps) {
  const prefersReducedMotion = useReducedMotion()
  const [diagnosis, setDiagnosis] = useState<AIBusinessDiagnosis | null>(null)
  const [metrics, setMetrics] = useState<AIDiagnosisMetrics | null>(null)
  const [remainingPerHour, setRemainingPerHour] = useState<number | null>(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadCached = useCallback(async () => {
    setInitialLoading(true)
    setError(null)
    try {
      const res = await realtimeStore.getCachedAiDiagnosis(tenant.id)
      if (res.ok) {
        setDiagnosis(res.diagnosis ?? null)
        if (res.metrics) setMetrics(res.metrics)
        if (typeof res.remainingPerHour === 'number') {
          setRemainingPerHour(res.remainingPerHour)
        }
      } else if (res.error) {
        setError(res.error)
      }
    } finally {
      setInitialLoading(false)
    }
  }, [tenant.id])

  useEffect(() => {
    void loadCached()
  }, [loadCached])

  const handleRunDiagnosis = async (forceRefresh: boolean) => {
    if (generating) return
    setGenerating(true)
    setError(null)
    try {
      const res = await realtimeStore.runAiDiagnosis(tenant.id, { forceRefresh })
      if (res.metrics) setMetrics(res.metrics)
      if (typeof res.remainingPerHour === 'number') {
        setRemainingPerHour(res.remainingPerHour)
      }
      if (res.ok && res.diagnosis) {
        setDiagnosis(res.diagnosis)
      } else {
        setError(res.error || 'No se pudo generar el diagnóstico IA en este momento.')
      }
    } finally {
      setGenerating(false)
    }
  }

  const liveMetrics = metrics ?? diagnosis?.metrics ?? null
  const hourlyBars = liveMetrics?.hourlyDistribution ?? []
  const maxHourlyOrders = Math.max(1, ...hourlyBars.map((b) => b.orders))
  const totalHourlyOrders = hourlyBars.reduce((sum, b) => sum + b.orders, 0)

  const fallbackRevenue = state.orders.reduce((s, o) => s + o.total, 0)
  const fallbackPaid = state.orders.filter((o) => o.total > 0).length
  const displayShiftRevenue = liveMetrics?.shiftRevenue ?? fallbackRevenue
  const display7dRevenue = liveMetrics?.last7dRevenue ?? fallbackRevenue
  const displayAvgTicket =
    liveMetrics && liveMetrics.last7dAverageTicket > 0
      ? liveMetrics.last7dAverageTicket
      : liveMetrics && liveMetrics.shiftAverageTicket > 0
        ? liveMetrics.shiftAverageTicket
        : fallbackPaid > 0
          ? Math.round(fallbackRevenue / fallbackPaid)
          : 0
  const displayInactiveClub =
    liveMetrics?.clubAnonymous.inactive30d ??
    state.clubMembers.filter((m) => m.daysSinceLastVisit >= 30).length
  const displayOutOfStock =
    liveMetrics?.outOfStockProducts.length ??
    tenant.menu.filter((m) => m.inStock === false).length

  const providerLabel =
    diagnosis?.provider === 'groq'
      ? `Groq · ${diagnosis.model}`
      : diagnosis
        ? `Gemini · ${diagnosis.model}`
        : null

  return (
    <div className="space-y-6" data-testid="ai-analyst-panel">
      {/* Cabecera y disparador */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-editorial text-2xl font-semibold text-foreground">
              Diagnóstico IA del Negocio
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-subtle/70 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              <ShieldCheck className="size-3.5 text-status-free" />
              Datos agregados sin PII
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Consultor gastronómico conectado a las métricas reales de caja, carta, stock, mozos y{' '}
            {tenant.club.name} (guardado en caché D1 para cuidar cuota).
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground pt-0.5">
            {diagnosis ? (
              <span data-testid="ai-last-generated" className="inline-flex items-center gap-1">
                <Clock className="size-3.5" />
                Último análisis: <strong className="text-foreground">{formatDateTimeAR(diagnosis.generatedAt)}</strong>
              </span>
            ) : (
              <span>Aún no generaste un diagnóstico para este local.</span>
            )}
            {remainingPerHour !== null && (
              <span className="tabular-nums">
                · {remainingPerHour}/10 actualizaciones disponibles esta hora
              </span>
            )}
          </div>
        </div>

        <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING} className="shrink-0">
          <Button
            size="lg"
            data-testid="ai-diagnose-run"
            onClick={() => void handleRunDiagnosis(true)}
            disabled={generating || initialLoading}
            className="w-full md:w-auto min-h-12"
          >
            {generating ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Analizando caja y salón…
              </>
            ) : diagnosis ? (
              <>
                <RefreshCw className="size-4" />
                Actualizar análisis ahora
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                Generar nuevo análisis con IA
              </>
            )}
          </Button>
        </motion.div>
      </div>

      {/* Error o rate limit */}
      <AnimatePresence mode="wait" initial={false}>
        {error && (
          <motion.div
            key={error}
            data-testid="ai-diagnose-error"
            role="alert"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="rounded-xl border border-status-bill/40 bg-bill-soft px-4 py-3 text-sm font-medium text-status-bill flex items-start gap-2.5"
          >
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Estado de carga suave */}
      {(initialLoading || generating) && (
        <Card className="border-primary/25 bg-primary-soft/30" data-testid="ai-diagnose-loading">
          <CardContent className="p-6 flex items-center gap-4">
            <span className="size-11 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Loader2 className="size-5 animate-spin" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                {initialLoading
                  ? 'Recuperando el último análisis guardado en D1…'
                  : 'Cruzando facturación, rotación de carta, stock y Club con IA…'}
              </p>
              <p className="text-xs text-muted-foreground">
                Enviamos únicamente métricas agregadas y anónimas (nunca emails, teléfonos ni nombres de clientes).
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Diagnóstico IA Estructurado */}
      <AnimatePresence mode="wait">
        {!initialLoading && diagnosis && (
          <motion.div
            key={`${diagnosis.generatedAt}-${diagnosis.cached ? 'c' : 'f'}`}
            data-testid="ai-diagnosis-result"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8, transition: { duration: 0.14 } }}
            transition={CARD_SPRING}
            className="space-y-5"
          >
            {/* Resumen Ejecutivo */}
            <Card className="border-primary/35 bg-primary-soft/55" data-testid="ai-executive-summary">
              <CardContent className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-5 text-primary shrink-0" />
                    <h3 className="font-editorial text-xl font-semibold text-foreground">
                      Resumen Ejecutivo · {tenant.name}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {providerLabel && (
                      <Badge variant="default" data-testid="ai-provider-badge">
                        {providerLabel}
                      </Badge>
                    )}
                    {diagnosis.cached && (
                      <Badge variant="outline" data-testid="ai-cached-badge">
                        Caché D1
                      </Badge>
                    )}
                  </div>
                </div>

                <p className="text-[15px] leading-relaxed text-foreground font-medium">
                  {diagnosis.resumenEjecutivo}
                </p>

                {liveMetrics && (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                    <div className="rounded-xl bg-card border border-border p-3">
                      <p className="text-[11px] text-muted-foreground">Turno hoy</p>
                      <p className="text-sm font-bold tabular-nums text-foreground">
                        {formatARS(displayShiftRevenue)}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {liveMetrics.shiftOrdersCount}{' '}
                        {liveMetrics.shiftOrdersCount === 1 ? 'comanda' : 'comandas'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-card border border-border p-3">
                      <p className="text-[11px] text-muted-foreground">Últimos 7 días</p>
                      <p className="text-sm font-bold tabular-nums text-primary">
                        {formatARS(display7dRevenue)}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {liveMetrics.last7dOrdersCount} comandas · {liveMetrics.paymentBreakdown.canjesClubCero} canjes $0
                      </p>
                    </div>
                    <div className="rounded-xl bg-card border border-border p-3">
                      <p className="text-[11px] text-muted-foreground">Franja pico</p>
                      <p className="text-xs font-bold text-foreground leading-snug mt-0.5">
                        {liveMetrics.peakHourBand}
                      </p>
                    </div>
                    <div className="rounded-xl bg-card border border-border p-3">
                      <p className="text-[11px] text-muted-foreground">Ticket promedio</p>
                      <p className="text-sm font-bold tabular-nums text-foreground">
                        {displayAvgTicket > 0 ? formatARS(displayAvgTicket) : 'Sin ventas aún'}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        Carta prom. {formatARS(liveMetrics.salon.avgMenuPrice)}
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Fortalezas & Alertas */}
            <div className="grid md:grid-cols-2 gap-4">
              <Card data-testid="ai-strengths" className="border-status-free/30">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <CheckCircle2 className="size-5 text-status-free shrink-0" />
                    Fortalezas detectadas
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {diagnosis.fortalezas.map((item, idx) => (
                    <div
                      key={`str-${idx}`}
                      className="rounded-xl border border-status-free/25 bg-free-soft/45 px-3.5 py-2.5 text-sm leading-relaxed text-foreground flex items-start gap-2.5"
                    >
                      <span className="size-5 rounded-full bg-status-free/15 text-status-free text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card data-testid="ai-alerts" className="border-status-bill/30">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <AlertTriangle className="size-5 text-status-bill shrink-0" />
                    Alertas y cuellos de botella
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {diagnosis.alertasYCuellosDeBotella.map((item, idx) => (
                    <div
                      key={`alt-${idx}`}
                      className="rounded-xl border border-status-bill/25 bg-bill-soft/45 px-3.5 py-2.5 text-sm leading-relaxed text-foreground flex items-start gap-2.5"
                    >
                      <span className="size-5 rounded-full bg-status-bill/15 text-status-bill text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        !
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            {/* Plan de Acción Hoy */}
            <div className="space-y-3" data-testid="ai-actions">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-editorial text-xl font-semibold text-foreground flex items-center gap-2">
                  <Flame className="size-5 text-accent-foreground" />
                  Plan de Acción para Hoy
                </h3>
                <span className="text-xs text-muted-foreground">
                  {diagnosis.accionesRecomendadas.length} acciones concretas
                </span>
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                {diagnosis.accionesRecomendadas.map((action, idx) => (
                  <motion.div
                    key={`${action.titulo}-${idx}`}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ ...CARD_SPRING, delay: 0.05 + idx * 0.05 }}
                    className="flex"
                  >
                    <Card className="flex flex-col justify-between w-full">
                      <CardHeader className="space-y-2.5 pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Acción {idx + 1}
                          </span>
                          <Badge
                            variant={action.impacto === 'Alto' ? 'waiter' : 'accent'}
                            data-testid={`ai-action-impact-${idx}`}
                          >
                            Impacto {action.impacto}
                          </Badge>
                        </div>
                        <CardTitle className="text-base leading-snug">{action.titulo}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          {action.detalle}
                        </p>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Estado vacío elegante si aún no se generó nunca un análisis */}
      {!initialLoading && !generating && !diagnosis && (
        <Card className="border-dashed border-2 border-border bg-card/60" data-testid="ai-empty-state">
          <CardContent className="p-8 text-center space-y-3">
            <span className="mx-auto size-12 rounded-2xl bg-primary-soft text-primary flex items-center justify-center">
              <Sparkles className="size-6" />
            </span>
            <h3 className="font-editorial text-xl font-semibold text-foreground">
              Listo para diagnosticar {tenant.name}
            </h3>
            <p className="text-sm text-muted-foreground max-w-lg mx-auto leading-relaxed">
              Tocá <strong>“Generar nuevo análisis con IA”</strong> para obtener una lectura
              ejecutiva de tus ventas, productos estrella, ítems sin stock, rendimiento de mozos y
              oportunidades en {tenant.club.name}. Incluso con pocos pedidos hoy, analiza tu carta,
              premios y {tenant.tableCount} mesas.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Pulso real desde D1: distribución horaria + snapshot operativo */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <BarChart3 className="size-4 text-primary" />
              Comandas por franja horaria (últimos 7 días)
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {totalHourlyOrders > 0
                ? `Franja pico registrada: ${liveMetrics?.peakHourBand}.`
                : 'A medida que ingresen comandas en el salón, esta curva reflejará tus franjas reales en tiempo real.'}
            </p>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-40">
              {(hourlyBars.length > 0
                ? hourlyBars
                : ['08h', '10h', '12h', '14h', '16h', '18h', '20h'].map((hour) => ({
                    hour,
                    orders: 0,
                    revenue: 0,
                  }))
              ).map((bar, idx) => {
                const pct =
                  bar.orders > 0 ? Math.max(14, Math.round((bar.orders / maxHourlyOrders) * 100)) : 6
                return (
                  <div key={bar.hour} className="flex flex-col items-center gap-2 h-full justify-end">
                    <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {bar.orders}
                    </span>
                    <div className="w-full max-w-11 flex-1 bg-subtle rounded-lg overflow-hidden flex items-end">
                      <motion.div
                        className="w-full rounded-t-lg origin-bottom"
                        initial={prefersReducedMotion ? false : { scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ ...BAR_SPRING, delay: 0.04 + idx * 0.03 }}
                        style={{
                          height: `${pct}%`,
                          backgroundColor:
                            bar.orders === 0
                              ? 'var(--border-subtle)'
                              : bar.orders === maxHourlyOrders
                                ? 'var(--brand-primary)'
                                : 'var(--brand-secondary)',
                        }}
                      />
                    </div>
                    <span className="text-xs font-medium text-foreground tabular-nums">
                      {bar.hour}
                    </span>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" />
              Instantánea operativa
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl bg-subtle/60 p-3.5">
              <p className="text-xs text-muted-foreground">Medios de pago (7d)</p>
              <p className="text-sm font-bold tabular-nums text-foreground mt-0.5">
                Efectivo: {formatARS(liveMetrics?.paymentBreakdown.efectivo ?? 0)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Transf./Tarjeta: {formatARS(liveMetrics?.paymentBreakdown.transferenciaTarjeta ?? 0)}
              </p>
            </div>
            <div className="rounded-xl bg-subtle/60 p-3.5 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-muted-foreground">Productos sin stock hoy</p>
                <p className="text-xl font-bold tabular-nums text-foreground">
                  {displayOutOfStock}
                </p>
              </div>
              <span
                className={cn(
                  'text-xs font-semibold px-2.5 py-1 rounded-full',
                  displayOutOfStock > 0
                    ? 'bg-bill-soft text-status-bill'
                    : 'bg-free-soft text-status-free'
                )}
              >
                {displayOutOfStock > 0 ? 'Revisar carta' : 'Carta completa'}
              </span>
            </div>
            <div className="rounded-xl bg-subtle/60 p-3.5 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Users className="size-3.5" />
                  Socios inactivos (+30d)
                </p>
                <p className="text-xl font-bold tabular-nums text-primary">
                  {displayInactiveClub}
                </p>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {liveMetrics?.clubAnonymous.verifiedMembers ?? state.clubMembers.filter((m) => m.verified).length}{' '}
                verificados
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
