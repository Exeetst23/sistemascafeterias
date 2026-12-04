import { useState } from 'react'
import { BarChart3, Clock, Sparkles, TrendingUp, Trophy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatARS, formatClock } from '@/lib/utils'
import { generateBusinessDiagnosis } from '@/services/aiService'
import type {
  AIBusinessDiagnosis,
  TenantConfig,
  TenantRuntimeState,
} from '@/types/domain'

interface AiAnalystPanelProps {
  tenant: TenantConfig
  state: TenantRuntimeState
}

const HOURLY_TRAFFIC = [
  { hour: '08h', pct: 48 },
  { hour: '10h', pct: 86 },
  { hour: '12h', pct: 58 },
  { hour: '14h', pct: 34 },
  { hour: '16h', pct: 62 },
  { hour: '18h', pct: 96 },
  { hour: '20h', pct: 74 },
]

export function AiAnalystPanel({ tenant, state }: AiAnalystPanelProps) {
  const [diagnosis, setDiagnosis] = useState<AIBusinessDiagnosis | null>(null)
  const [loading, setLoading] = useState(false)

  const handleRunDiagnosis = async () => {
    setLoading(true)
    try {
      const result = await generateBusinessDiagnosis(tenant, state)
      setDiagnosis(result)
    } finally {
      setLoading(false)
    }
  }

  const totalRevenue = state.orders.reduce((s, o) => s + o.total, 0)
  const avgTicket =
    state.orders.length > 0 ? Math.round(totalRevenue / state.orders.length) : 11400

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-editorial text-2xl font-semibold text-foreground">
            Analista IA del Negocio
          </h2>
          <p className="text-sm text-muted-foreground">
            Cruza las comandas del turno, horarios pico y rotación de {tenant.club.name} para proponer mejoras de margen.
          </p>
        </div>

        <Button size="lg" onClick={handleRunDiagnosis} disabled={loading}>
          <Sparkles className="size-4" />
          {loading ? 'Analizando métricas...' : 'Diagnóstico IA del Local'}
        </Button>
      </div>

      {/* Resultado del Diagnóstico IA (primero para lectura inmediata arriba del pliegue) */}
      {diagnosis && (
        <div className="space-y-4 animate-pop-in">
          <Card className="border-primary/35 bg-primary-soft/55">
            <CardContent className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-5 text-primary" />
                  <h3 className="font-editorial text-xl font-semibold text-foreground">
                    Lectura ejecutiva · {tenant.name}
                  </h3>
                </div>
                <Badge variant="default">
                  Generado {formatClock(diagnosis.generatedAt)}
                </Badge>
              </div>

              <p className="text-sm leading-relaxed text-foreground">
                {diagnosis.summary}
              </p>

              <div className="grid sm:grid-cols-3 gap-3 pt-1">
                <div className="rounded-xl bg-card border border-border p-3.5 flex items-center gap-3">
                  <Clock className="size-4 text-secondary shrink-0" />
                  <div>
                    <p className="text-[11px] text-muted-foreground">Horas pico</p>
                    <p className="text-xs font-bold text-foreground">{diagnosis.peakHours}</p>
                  </div>
                </div>
                <div className="rounded-xl bg-card border border-border p-3.5 flex items-center gap-3">
                  <TrendingUp className="size-4 text-primary shrink-0" />
                  <div>
                    <p className="text-[11px] text-muted-foreground">Ticket promedio</p>
                    <p className="text-xs font-bold tabular-nums text-foreground">
                      {formatARS(diagnosis.averageTicket)}
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-card border border-border p-3.5 flex items-center gap-3">
                  <Trophy className="size-4 text-accent-foreground shrink-0" />
                  <div>
                    <p className="text-[11px] text-muted-foreground">Producto estrella</p>
                    <p className="text-xs font-bold text-foreground">{diagnosis.starProduct}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid md:grid-cols-3 gap-4">
            {diagnosis.actions.map((action, idx) => (
              <Card key={action.title} className="flex flex-col justify-between">
                <CardHeader className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Acción {idx + 1}
                    </span>
                    <Badge variant="accent">{action.impact}</Badge>
                  </div>
                  <CardTitle className="text-base leading-snug">
                    {action.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {action.detail}
                  </p>
                  <p className="pt-2.5 border-t border-border text-xs font-medium text-primary">
                    {action.metricBasis}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Pulso horario + resumen de caja */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <BarChart3 className="size-4 text-primary" />
              Curva de ocupación por franja horaria
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Picos históricos en {tenant.address}: desayunos (10h) y meriendas (18h). Valle aprovechable a las 14h–16h.
            </p>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-7 gap-3 items-end h-40">
              {HOURLY_TRAFFIC.map((bar) => (
                <div key={bar.hour} className="flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {bar.pct}%
                  </span>
                  <div className="w-full max-w-11 flex-1 bg-subtle rounded-lg overflow-hidden flex items-end">
                    <div
                      className="w-full rounded-t-lg transition-all duration-500"
                      style={{
                        height: `${bar.pct}%`,
                        backgroundColor:
                          bar.pct >= 85
                            ? 'var(--brand-primary)'
                            : bar.pct <= 40
                              ? 'var(--brand-accent)'
                              : 'var(--brand-secondary)',
                      }}
                    />
                  </div>
                  <span className="text-xs font-medium text-foreground tabular-nums">
                    {bar.hour}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="text-lg">Pulso del turno actual</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-subtle/60 p-3.5">
              <p className="text-xs text-muted-foreground">Ticket promedio</p>
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {formatARS(avgTicket)}
              </p>
            </div>
            <div className="rounded-xl bg-subtle/60 p-3.5">
              <p className="text-xs text-muted-foreground">Comandas procesadas</p>
              <p className="text-2xl font-bold tabular-nums text-foreground">
                {state.orders.length}
              </p>
            </div>
            <div className="rounded-xl bg-subtle/60 p-3.5">
              <p className="text-xs text-muted-foreground">Socios a reactivar (+30d)</p>
              <p className="text-2xl font-bold tabular-nums text-primary">
                {state.clubMembers.filter((m) => m.daysSinceLastVisit >= 30).length}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
