import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Banknote,
  BarChart3,
  Calendar,
  Check,
  Clock,
  CreditCard,
  Download,
  Gift,
  MessageCircle,
  Receipt,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn, formatARS, formatClock } from '@/lib/utils'
import type {
  ClubMember,
  Order,
  PaymentMethod,
  TableState,
  TenantConfig,
  WaiterProfile,
} from '@/types/domain'

interface ShiftClosePanelProps {
  tenant: TenantConfig
  orders: Order[]
  tables: Record<number, TableState>
  waiters: WaiterProfile[]
  clubMembers: ClubMember[]
}

type ShiftPreset = 'today' | 'yesterday' | '7d' | 'all' | 'custom'

interface TopProductRow {
  name: string
  units: number
  revenue: number
}

interface TimeBandStat {
  id: string
  label: string
  count: number
  revenue: number
}

interface WaiterStatRow {
  key: string
  name: string
  isUnassigned?: boolean
  active?: boolean
  deliveries: number
  revenue: number
  sharePct: number
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta',
}

const BASE_TIME_BANDS: { id: string; label: string; startHour: number; endHour: number }[] = [
  { id: '07-09', label: '07–09h', startHour: 7, endHour: 9 },
  { id: '09-11', label: '09–11h', startHour: 9, endHour: 11 },
  { id: '11-13', label: '11–13h', startHour: 11, endHour: 13 },
  { id: '13-15', label: '13–15h', startHour: 13, endHour: 15 },
  { id: '15-17', label: '15–17h', startHour: 15, endHour: 17 },
  { id: '17-19', label: '17–19h', startHour: 17, endHour: 19 },
  { id: '19-21', label: '19–21h', startHour: 19, endHour: 21 },
  { id: '21-23', label: '21–23h', startHour: 21, endHour: 23 },
]

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDays(base: Date, deltaDays: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  next.setDate(next.getDate() + deltaDays)
  return next
}

function formatDateKeyForDisplay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-')
  if (!y || !m || !d) return dateKey
  return `${d}/${m}/${y}`
}

function isRedemptionOrder(order: Order): boolean {
  return (
    Boolean(order.isRewardRedemption) ||
    order.total === 0 ||
    order.items.some((item) => item.name.includes('CANJE CLUB'))
  )
}

function resolveOrderPaymentMethod(
  order: Order,
  tables: Record<number, TableState>
): PaymentMethod | undefined {
  if (order.paymentMethod) return order.paymentMethod
  if (!order.isClosed) {
    return tables[order.tableNumber]?.paymentMethod
  }
  return undefined
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value == null ? '' : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function toCsvLine(cells: (string | number | boolean | null | undefined)[]): string {
  return cells.map(escapeCsvCell).join(',')
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Continuar con fallback de textarea
    }
  }

  if (typeof document === 'undefined') return false
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function ShiftClosePanel({
  tenant,
  orders,
  tables,
  waiters,
  clubMembers,
}: ShiftClosePanelProps) {
  const prefersReducedMotion = useReducedMotion()
  const todayKey = toLocalDateKey(new Date())
  const yesterdayKey = toLocalDateKey(addDays(new Date(), -1))
  const sevenDaysAgoKey = toLocalDateKey(addDays(new Date(), -6))

  const [preset, setPreset] = useState<ShiftPreset>('today')
  const [customDate, setCustomDate] = useState<string>(todayKey)
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false)
  const [exportedCsv, setExportedCsv] = useState(false)

  const copyTimerRef = useRef<number | null>(null)
  const exportTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      if (exportTimerRef.current !== null) window.clearTimeout(exportTimerRef.current)
    }
  }, [])

  const periodMeta = useMemo(() => {
    switch (preset) {
      case 'today':
        return {
          label: `Turno actual (Hoy · ${formatDateKeyForDisplay(todayKey)})`,
          fileSlug: todayKey,
        }
      case 'yesterday':
        return {
          label: `Ayer (${formatDateKeyForDisplay(yesterdayKey)})`,
          fileSlug: yesterdayKey,
        }
      case '7d':
        return {
          label: `Últimos 7 días (${formatDateKeyForDisplay(sevenDaysAgoKey)} al ${formatDateKeyForDisplay(todayKey)})`,
          fileSlug: `ultimos-7d-${todayKey}`,
        }
      case 'custom':
        return {
          label: `Fecha puntual (${formatDateKeyForDisplay(customDate || todayKey)})`,
          fileSlug: customDate || todayKey,
        }
      case 'all':
      default:
        return {
          label: 'Todo el historial registrado',
          fileSlug: `historial-${todayKey}`,
        }
    }
  }, [preset, customDate, todayKey, yesterdayKey, sevenDaysAgoKey])

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const createdDate = new Date(order.createdAt)
      if (Number.isNaN(createdDate.getTime())) return preset === 'all'
      const key = toLocalDateKey(createdDate)

      switch (preset) {
        case 'today':
          return key === todayKey
        case 'yesterday':
          return key === yesterdayKey
        case '7d':
          return key >= sevenDaysAgoKey && key <= todayKey
        case 'custom':
          return key === (customDate || todayKey)
        case 'all':
        default:
          return true
      }
    })
  }, [orders, preset, customDate, todayKey, yesterdayKey, sevenDaysAgoKey])

  const metrics = useMemo(() => {
    let grossTotal = 0
    let closedRevenue = 0
    let openRevenue = 0
    let closedPaidCount = 0
    let openPaidCount = 0

    let cashTotal = 0
    let cashCount = 0
    let transferTotal = 0
    let transferCount = 0
    let cardTotal = 0
    let cardCount = 0
    let unassignedTotal = 0
    let unassignedCount = 0

    let paidCount = 0
    let redemptionCount = 0

    for (const order of filteredOrders) {
      if (isRedemptionOrder(order)) {
        redemptionCount += 1
        continue
      }

      paidCount += 1
      grossTotal += order.total

      if (order.isClosed) {
        closedRevenue += order.total
        closedPaidCount += 1
      } else {
        openRevenue += order.total
        openPaidCount += 1
      }

      const method = resolveOrderPaymentMethod(order, tables)
      if (method === 'efectivo') {
        cashTotal += order.total
        cashCount += 1
      } else if (method === 'transferencia') {
        transferTotal += order.total
        transferCount += 1
      } else if (method === 'tarjeta') {
        cardTotal += order.total
        cardCount += 1
      } else {
        unassignedTotal += order.total
        unassignedCount += 1
      }
    }

    const digitalTotal = transferTotal + cardTotal
    const digitalCount = transferCount + cardCount
    const averageTicket = paidCount > 0 ? Math.round(grossTotal / paidCount) : 0
    const openTablesCount = Object.values(tables).filter((t) => t.status !== 'free').length

    return {
      totalOrders: filteredOrders.length,
      paidCount,
      redemptionCount,
      grossTotal,
      closedRevenue,
      openRevenue,
      closedPaidCount,
      openPaidCount,
      cashTotal,
      cashCount,
      transferTotal,
      transferCount,
      cardTotal,
      cardCount,
      digitalTotal,
      digitalCount,
      unassignedTotal,
      unassignedCount,
      averageTicket,
      openTablesCount,
    }
  }, [filteredOrders, tables])

  const topProducts = useMemo<TopProductRow[]>(() => {
    const agg = new Map<string, TopProductRow>()
    for (const order of filteredOrders) {
      if (isRedemptionOrder(order)) continue
      for (const item of order.items) {
        const cleanName = item.name.trim()
        if (!cleanName || cleanName.includes('CANJE CLUB')) continue
        const key = cleanName.toLowerCase()
        const existing = agg.get(key)
        const lineRevenue = item.unitPrice * item.quantity
        if (existing) {
          existing.units += item.quantity
          existing.revenue += lineRevenue
        } else {
          agg.set(key, {
            name: cleanName,
            units: item.quantity,
            revenue: lineRevenue,
          })
        }
      }
    }
    return Array.from(agg.values())
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue || a.name.localeCompare(b.name, 'es'))
      .slice(0, 5)
  }, [filteredOrders])

  const timeBands = useMemo(() => {
    const bands: TimeBandStat[] = BASE_TIME_BANDS.map((b) => ({
      id: b.id,
      label: b.label,
      count: 0,
      revenue: 0,
    }))
    const offHours: TimeBandStat = {
      id: '23-07',
      label: '23–07h',
      count: 0,
      revenue: 0,
    }

    for (const order of filteredOrders) {
      const dt = new Date(order.createdAt)
      if (Number.isNaN(dt.getTime())) continue
      const hour = dt.getHours()
      const idx = BASE_TIME_BANDS.findIndex((b) => hour >= b.startHour && hour < b.endHour)
      const amount = isRedemptionOrder(order) ? 0 : order.total
      if (idx >= 0) {
        bands[idx].count += 1
        bands[idx].revenue += amount
      } else {
        offHours.count += 1
        offHours.revenue += amount
      }
    }

    const finalBands = offHours.count > 0 ? [...bands, offHours] : bands
    const peakBand = finalBands.reduce<TimeBandStat | null>((best, curr) => {
      if (curr.count === 0) return best
      if (!best || curr.count > best.count || (curr.count === best.count && curr.revenue > best.revenue)) {
        return curr
      }
      return best
    }, null)

    const maxCount = Math.max(1, ...finalBands.map((b) => b.count))
    return { bands: finalBands, peakBand, maxCount }
  }, [filteredOrders])

  const waiterPerformance = useMemo<WaiterStatRow[]>(() => {
    const map = new Map<
      string,
      { name: string; active?: boolean; isUnassigned?: boolean; deliveries: number; revenue: number }
    >()

    for (const waiter of waiters) {
      const key = waiter.name.trim().toLowerCase()
      if (!key) continue
      map.set(key, {
        name: waiter.name.trim(),
        active: waiter.active,
        deliveries: 0,
        revenue: 0,
      })
    }

    let unassignedDeliveries = 0
    let unassignedRevenue = 0
    let totalAttributedDeliveries = 0

    for (const order of filteredOrders) {
      const amount = isRedemptionOrder(order) ? 0 : order.total
      const handler = order.handledByWaiter?.trim()
      if (handler) {
        const key = handler.toLowerCase()
        const existing = map.get(key)
        if (existing) {
          existing.deliveries += 1
          existing.revenue += amount
        } else {
          map.set(key, {
            name: handler,
            deliveries: 1,
            revenue: amount,
          })
        }
        totalAttributedDeliveries += 1
      } else if (order.status === 'delivered' || order.isClosed) {
        unassignedDeliveries += 1
        unassignedRevenue += amount
        totalAttributedDeliveries += 1
      }
    }

    const rows: WaiterStatRow[] = Array.from(map.entries()).map(([key, row]) => ({
      key,
      name: row.name,
      active: row.active,
      deliveries: row.deliveries,
      revenue: row.revenue,
      sharePct:
        totalAttributedDeliveries > 0
          ? Math.round((row.deliveries / totalAttributedDeliveries) * 100)
          : 0,
    }))

    rows.sort(
      (a, b) =>
        b.deliveries - a.deliveries ||
        b.revenue - a.revenue ||
        a.name.localeCompare(b.name, 'es')
    )

    if (unassignedDeliveries > 0) {
      rows.push({
        key: '__caja__',
        name: 'Caja / Barra (sin mozo asignado)',
        isUnassigned: true,
        deliveries: unassignedDeliveries,
        revenue: unassignedRevenue,
        sharePct:
          totalAttributedDeliveries > 0
            ? Math.round((unassignedDeliveries / totalAttributedDeliveries) * 100)
            : 0,
      })
    }

    return rows
  }, [waiters, filteredOrders])

  const handleExportCsv = () => {
    const nowLabel = new Date().toLocaleString('es-AR')
    const lines: string[] = [
      toCsvLine(['CIERRE DE TURNO', tenant.name]),
      toCsvLine(['Período', periodMeta.label]),
      toCsvLine(['Generado', nowLabel]),
      '',
      toCsvLine(['RESUMEN FINANCIERO', 'Valor', 'Detalle']),
      toCsvLine([
        'Total facturado bruto (ARS)',
        metrics.grossTotal,
        `${metrics.paidCount} comandas pagas`,
      ]),
      toCsvLine([
        'Cobrado en mesas cerradas (ARS)',
        metrics.closedRevenue,
        `${metrics.closedPaidCount} comandas cerradas`,
      ]),
      toCsvLine([
        'Pendiente en mesas abiertas (ARS)',
        metrics.openRevenue,
        `${metrics.openPaidCount} comandas abiertas`,
      ]),
      toCsvLine(['Efectivo (ARS)', metrics.cashTotal, `${metrics.cashCount} comandas`]),
      toCsvLine([
        'Transferencia / QR (ARS)',
        metrics.transferTotal,
        `${metrics.transferCount} comandas`,
      ]),
      toCsvLine(['Tarjeta (ARS)', metrics.cardTotal, `${metrics.cardCount} comandas`]),
      toCsvLine([
        'Transferencia + Tarjeta (ARS)',
        metrics.digitalTotal,
        `${metrics.digitalCount} comandas`,
      ]),
      toCsvLine([
        'Sin medio de pago definido (ARS)',
        metrics.unassignedTotal,
        `${metrics.unassignedCount} comandas abiertas`,
      ]),
      toCsvLine(['Canjes Club $0', metrics.redemptionCount, `${clubMembers.length} socios en Club`]),
      toCsvLine(['Comandas totales', metrics.totalOrders, 'Pagas + canjes']),
      toCsvLine(['Ticket promedio (ARS)', metrics.averageTicket, 'Sobre comandas pagas']),
      toCsvLine([
        'Franja horaria pico',
        timeBands.peakBand ? timeBands.peakBand.label : 'Sin datos',
        timeBands.peakBand ? `${timeBands.peakBand.count} comandas` : '',
      ]),
      '',
      toCsvLine([
        'DETALLE DE COMANDAS',
        'Fecha y hora',
        'Mesa',
        'Cliente',
        'Estado',
        'Cerrada',
        'Medio de pago',
        'Mozo',
        'Canje Club',
        'Productos',
        'Total ARS',
      ]),
      ...filteredOrders.map((order) => {
        const redemption = isRedemptionOrder(order)
        const method = resolveOrderPaymentMethod(order, tables)
        const itemsSummary = order.items
          .map((i) => `${i.quantity}x ${i.name}`)
          .join(' | ')
        return toCsvLine([
          order.id,
          `${formatDateKeyForDisplay(toLocalDateKey(new Date(order.createdAt)))} ${formatClock(order.createdAt)}`,
          `Mesa ${order.tableNumber}`,
          order.customerName || '',
          order.status,
          order.isClosed ? 'Sí' : 'No',
          redemption ? 'Canje Club ($0)' : method ? PAYMENT_LABEL[method] : 'Sin definir',
          order.handledByWaiter || 'Caja / Barra',
          redemption ? 'Sí' : 'No',
          itemsSummary,
          order.total,
        ])
      }),
      '',
      toCsvLine(['TOP 5 PRODUCTOS MAS VENDIDOS', 'Producto', 'Unidades', 'Facturación ARS']),
      ...(topProducts.length > 0
        ? topProducts.map((p, idx) => toCsvLine([`#${idx + 1}`, p.name, p.units, p.revenue]))
        : [toCsvLine(['-', 'Sin ventas registradas en este período', 0, 0])]),
      '',
      toCsvLine(['RENDIMIENTO POR MOZO', 'Entregas en período', 'Monto entregado ARS', 'Participación %']),
      ...(waiterPerformance.length > 0
        ? waiterPerformance.map((w) =>
            toCsvLine([w.name, w.deliveries, w.revenue, `${w.sharePct}%`])
          )
        : [toCsvLine(['Sin entregas registradas', 0, 0, '0%'])]),
    ]

    const csvContent = `\uFEFF${lines.join('\r\n')}`
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `cierre-${tenant.id}-${periodMeta.fileSlug}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)

    setExportedCsv(true)
    if (exportTimerRef.current !== null) window.clearTimeout(exportTimerRef.current)
    exportTimerRef.current = window.setTimeout(() => setExportedCsv(false), 2400)
  }

  const handleCopyWhatsappReport = async () => {
    const topLines =
      topProducts.length > 0
        ? topProducts.map(
            (p, idx) => `${idx + 1}. ${p.name} — ${p.units} u. (${formatARS(p.revenue)})`
          )
        : ['• Sin ventas registradas en este período']

    const waiterLines =
      waiterPerformance.filter((w) => w.deliveries > 0).length > 0
        ? waiterPerformance
            .filter((w) => w.deliveries > 0)
            .map(
              (w) =>
                `• ${w.name}: ${w.deliveries} ${w.deliveries === 1 ? 'entrega' : 'entregas'} (${formatARS(w.revenue)} · ${w.sharePct}%)`
            )
        : ['• Sin entregas registradas']

    const lines = [
      `📊 *Cierre de Turno · ${tenant.name}*`,
      `📅 ${periodMeta.label}`,
      '',
      '💰 *Resumen Financiero*',
      `• Total facturado bruto: *${formatARS(metrics.grossTotal)}*`,
      ...(metrics.openRevenue > 0
        ? [
            `  (Cobradas: ${formatARS(metrics.closedRevenue)} · Abiertas: ${formatARS(metrics.openRevenue)})`,
          ]
        : []),
      `• Efectivo: ${formatARS(metrics.cashTotal)} (${metrics.cashCount})`,
      `• Transferencia / QR: ${formatARS(metrics.transferTotal)} (${metrics.transferCount})`,
      `• Tarjeta: ${formatARS(metrics.cardTotal)} (${metrics.cardCount})`,
      ...(metrics.unassignedTotal > 0
        ? [`• Sin medio definido (mesas abiertas): ${formatARS(metrics.unassignedTotal)}`]
        : []),
      `• Canjes ${tenant.club.name} ($0): ${metrics.redemptionCount}`,
      `• Comandas: ${metrics.totalOrders} · Ticket promedio: *${formatARS(metrics.averageTicket)}*`,
      '',
      '🏆 *Top 5 productos*',
      ...topLines,
      '',
      `⏰ *Franja horaria pico:* ${
        timeBands.peakBand
          ? `${timeBands.peakBand.label} (${timeBands.peakBand.count} comandas)`
          : 'Sin actividad registrada'
      }`,
      '',
      '👥 *Rendimiento por mozo*',
      ...waiterLines,
    ]

    await copyTextToClipboard(lines.join('\n'))
    setCopiedWhatsapp(true)
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setCopiedWhatsapp(false), 2600)
  }

  return (
    <div className="space-y-6" data-testid="shift-close-panel">
      {/* Cabecera + Exportación */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="font-editorial text-2xl font-semibold text-foreground">
              Cierre de Turno & Analítica
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Arqueo por medio de pago, rendimiento de salón y exportación lista para contabilidad o
              WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              data-testid="shift-export-csv"
              onClick={handleExportCsv}
              className="min-h-11 flex-1 sm:flex-none"
            >
              {exportedCsv ? (
                <Check className="size-4 text-status-free" />
              ) : (
                <Download className="size-4 text-primary" />
              )}
              {exportedCsv ? 'CSV descargado' : 'Descargar CSV / Excel'}
            </Button>

            <Button
              type="button"
              data-testid="shift-copy-whatsapp"
              onClick={() => void handleCopyWhatsappReport()}
              className="min-h-11 flex-1 sm:flex-none"
            >
              {copiedWhatsapp ? (
                <Check className="size-4" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              {copiedWhatsapp ? '¡Reporte copiado!' : 'Copiar reporte para WhatsApp'}
            </Button>
          </div>
        </div>

        {/* Filtros de fecha y turno */}
        <div className="pt-3 border-t border-border/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Seleccionar rango de turno"
          >
            {(
              [
                { id: 'today', label: 'Turno actual (Hoy)', testId: 'shift-filter-today' },
                { id: 'yesterday', label: 'Ayer', testId: 'shift-filter-yesterday' },
                { id: '7d', label: 'Últimos 7 días', testId: 'shift-filter-7d' },
                { id: 'all', label: 'Todo el historial', testId: 'shift-filter-all' },
              ] as const
            ).map((opt) => {
              const active = preset === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={opt.testId}
                  onClick={() => setPreset(opt.id)}
                  className={cn(
                    'inline-flex min-h-10 items-center rounded-xl border px-3.5 text-xs font-semibold transition-colors cursor-pointer select-none',
                    active
                      ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                      : 'border-border bg-background text-foreground hover:bg-subtle'
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="shift-date-picker"
              className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1.5 shrink-0"
            >
              <Calendar className="size-3.5 text-secondary" />
              Fecha puntual:
            </label>
            <input
              id="shift-date-picker"
              type="date"
              data-testid="shift-filter-date"
              value={customDate}
              max={todayKey}
              onChange={(e) => {
                const value = e.target.value
                setCustomDate(value)
                if (value) {
                  setPreset('custom')
                }
              }}
              className={cn(
                'h-10 rounded-xl border bg-background px-3 text-xs font-semibold text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                preset === 'custom' ? 'border-primary ring-1 ring-primary/30' : 'border-border'
              )}
            />
          </div>
        </div>
      </div>

      {/* Tarjetas financieras clave */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        aria-label="Resumen financiero del turno"
      >
        {/* 1. Total facturado bruto */}
        <Card
          data-testid="shift-kpi-gross"
          className="p-4 sm:p-5 border-primary/30 bg-primary-soft/30 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Total facturado bruto
            </span>
            <span className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <Wallet className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-primary leading-none">
            {formatARS(metrics.grossTotal)}
          </p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {metrics.openRevenue > 0 ? (
              <>
                Cobradas:{' '}
                <span className="font-semibold text-foreground tabular-nums">
                  {formatARS(metrics.closedRevenue)}
                </span>{' '}
                · Abiertas:{' '}
                <span className="font-semibold text-foreground tabular-nums">
                  {formatARS(metrics.openRevenue)}
                </span>
              </>
            ) : metrics.paidCount > 0 ? (
              '100% cobrado en mesas cerradas'
            ) : (
              'Sin ventas pagas en este rango'
            )}
          </p>
        </Card>

        {/* 2. Efectivo */}
        <Card data-testid="shift-kpi-cash" className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Efectivo</span>
            <span className="size-8 rounded-lg bg-free-soft text-status-free flex items-center justify-center shrink-0">
              <Banknote className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-foreground leading-none">
            {formatARS(metrics.cashTotal)}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {metrics.cashCount} {metrics.cashCount === 1 ? 'comanda en efectivo' : 'comandas en efectivo'}
            {metrics.grossTotal > 0 && (
              <> · {Math.round((metrics.cashTotal / metrics.grossTotal) * 100)}% del bruto</>
            )}
          </p>
        </Card>

        {/* 3. Transferencia / Tarjeta */}
        <Card data-testid="shift-kpi-digital" className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Transferencia / Tarjeta
            </span>
            <span className="size-8 rounded-lg bg-secondary-soft text-secondary flex items-center justify-center shrink-0">
              <CreditCard className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-foreground leading-none">
            {formatARS(metrics.digitalTotal)}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
            <span>
              Transferencia:{' '}
              <strong className="text-foreground">{formatARS(metrics.transferTotal)}</strong> (
              {metrics.transferCount})
            </span>
            <span>
              Tarjeta: <strong className="text-foreground">{formatARS(metrics.cardTotal)}</strong> (
              {metrics.cardCount})
            </span>
          </div>
        </Card>

        {/* 4. Canjes Club $0 */}
        <Card data-testid="shift-kpi-redemptions" className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Canjes {tenant.club.name} ($0)
            </span>
            <span className="size-8 rounded-lg bg-accent-soft text-accent-foreground flex items-center justify-center shrink-0">
              <Gift className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-foreground leading-none">
            {metrics.redemptionCount}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {metrics.redemptionCount === 1 ? 'premio entregado sin cargo' : 'premios entregados sin cargo'} ·{' '}
            {clubMembers.length} socios en base
          </p>
        </Card>

        {/* 5. Comandas */}
        <Card data-testid="shift-kpi-orders" className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Comandas del período</span>
            <span className="size-8 rounded-lg bg-subtle text-foreground flex items-center justify-center shrink-0">
              <Receipt className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-foreground leading-none">
            {metrics.totalOrders}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {metrics.paidCount} pagas · {metrics.redemptionCount} canjes ·{' '}
            {metrics.openTablesCount} {metrics.openTablesCount === 1 ? 'mesa abierta' : 'mesas abiertas'} ahora
          </p>
        </Card>

        {/* 6. Ticket promedio */}
        <Card data-testid="shift-kpi-avg-ticket" className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Ticket promedio</span>
            <span className="size-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <TrendingUp className="size-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-foreground leading-none">
            {formatARS(metrics.averageTicket)}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Facturación bruta dividida por {metrics.paidCount}{' '}
            {metrics.paidCount === 1 ? 'comanda paga' : 'comandas pagas'}
          </p>
        </Card>
      </section>

      {metrics.unassignedTotal > 0 && (
        <div className="rounded-xl border border-status-waiter/45 bg-waiter-soft/75 px-4 py-2.5 text-xs text-foreground flex flex-wrap items-center justify-between gap-2">
          <span>
            Hay{' '}
            <strong className="tabular-nums">
              {metrics.unassignedCount}{' '}
              {metrics.unassignedCount === 1 ? 'comanda abierta' : 'comandas abiertas'}
            </strong>{' '}
            sin medio de pago elegido todavía ({formatARS(metrics.unassignedTotal)}). Al cobrar y
            cerrar la mesa, se imputan automáticamente al arqueo.
          </span>
        </div>
      )}

      {/* Analítica operativa: Top 5 productos + Franja horaria pico */}
      <div className="grid lg:grid-cols-2 gap-5">
        {/* Top 5 productos */}
        <Card data-testid="shift-top-products">
          <CardHeader className="pb-3 border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Trophy className="size-4 text-accent-foreground" />
                Top 5 productos más vendidos
              </CardTitle>
              <Badge variant="outline" className="tabular-nums">
                {periodMeta.label.split(' ')[0]}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {topProducts.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">Sin productos vendidos en este rango</p>
                <p>Cuando se registren pedidos pagos, verás el ranking por unidades e ingresos.</p>
              </div>
            ) : (
              <ul className="space-y-3.5">
                {topProducts.map((product, idx) => {
                  const maxUnits = Math.max(1, topProducts[0].units)
                  const pct = Math.max(8, Math.round((product.units / maxUnits) * 100))
                  return (
                    <li key={product.name} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-semibold text-foreground truncate">
                          <span className="text-xs font-bold text-primary tabular-nums mr-2">
                            #{idx + 1}
                          </span>
                          {product.name}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                          <strong className="text-foreground">{product.units} u.</strong> ·{' '}
                          {formatARS(product.revenue)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-subtle overflow-hidden">
                        <motion.div
                          className={cn(
                            'h-full rounded-full origin-left',
                            idx === 0 ? 'bg-primary' : 'bg-secondary/85'
                          )}
                          initial={prefersReducedMotion ? false : { scaleX: 0 }}
                          animate={{ scaleX: pct / 100 }}
                          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Franja horaria pico */}
        <Card data-testid="shift-peak-hours">
          <CardHeader className="pb-3 border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <BarChart3 className="size-4 text-primary" />
                Franja horaria pico
              </CardTitle>
              {timeBands.peakBand ? (
                <Badge variant="default" className="tabular-nums">
                  <Clock className="size-3" />
                  Pico: {timeBands.peakBand.label} ({timeBands.peakBand.count})
                </Badge>
              ) : (
                <Badge variant="outline">Sin actividad</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            <div
              className="grid gap-2 items-end h-44"
              style={{
                gridTemplateColumns: `repeat(${timeBands.bands.length}, minmax(0, 1fr))`,
              }}
            >
              {timeBands.bands.map((band) => {
                const isPeak = timeBands.peakBand?.id === band.id && band.count > 0
                const heightPct =
                  band.count === 0
                    ? 6
                    : Math.max(16, Math.round((band.count / timeBands.maxCount) * 100))
                return (
                  <div
                    key={band.id}
                    className="flex flex-col items-center gap-1.5 h-full justify-end min-w-0"
                    title={`${band.label}: ${band.count} comandas (${formatARS(band.revenue)})`}
                  >
                    <span
                      className={cn(
                        'text-[11px] font-semibold tabular-nums',
                        isPeak ? 'text-primary font-bold' : 'text-muted-foreground'
                      )}
                    >
                      {band.count}
                    </span>
                    <div className="w-full max-w-10 flex-1 bg-subtle/80 rounded-lg overflow-hidden flex items-end">
                      <motion.div
                        className={cn(
                          'w-full rounded-t-lg origin-bottom',
                          isPeak
                            ? 'bg-primary'
                            : band.count > 0
                              ? 'bg-secondary/80'
                              : 'bg-border/70'
                        )}
                        initial={prefersReducedMotion ? false : { scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-medium text-foreground tabular-nums truncate max-w-full">
                      {band.label.replace('h', '')}
                    </span>
                  </div>
                )
              })}
            </div>
            <p className="text-[11px] text-muted-foreground mt-3">
              Distribución de comandas según hora local de emisión.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Rendimiento por mozo */}
      <Card data-testid="shift-waiter-performance">
        <CardHeader className="border-b border-border flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="size-4 text-secondary" />
              Rendimiento por mozo
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Entregas confirmadas, monto movido y participación sobre el salón en el período
              elegido.
            </p>
          </div>
          <Badge variant="outline" className="tabular-nums">
            {waiters.length} en equipo
          </Badge>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-subtle/50 text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-5">Mozo / Responsable</th>
                <th className="py-3 px-4 text-right">Entregas</th>
                <th className="py-3 px-4 text-right">Monto entregado</th>
                <th className="py-3 px-5 text-right">Participación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {waiterPerformance.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-8 px-5 text-center text-xs text-muted-foreground"
                  >
                    Todavía no hay entregas registradas ni mozos cargados para este período.
                  </td>
                </tr>
              ) : (
                waiterPerformance.map((row) => (
                  <tr
                    key={row.key}
                    className={cn(
                      'hover:bg-subtle/35 transition-colors',
                      row.isUnassigned && 'bg-subtle/20'
                    )}
                  >
                    <td className="py-3 px-5 align-middle">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            'font-semibold',
                            row.isUnassigned
                              ? 'text-muted-foreground italic text-xs'
                              : 'text-foreground'
                          )}
                        >
                          {row.name}
                        </span>
                        {row.active === false && (
                          <Badge variant="outline" className="text-[10px]">
                            Inactivo
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 align-middle text-right font-semibold tabular-nums text-foreground">
                      {row.deliveries}
                    </td>
                    <td className="py-3 px-4 align-middle text-right font-semibold tabular-nums text-foreground">
                      {formatARS(row.revenue)}
                    </td>
                    <td className="py-3 px-5 align-middle text-right">
                      <div className="inline-flex items-center justify-end gap-2.5 min-w-[110px]">
                        <div className="w-16 h-2 rounded-full bg-subtle overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full',
                              row.isUnassigned ? 'bg-muted-foreground/50' : 'bg-primary'
                            )}
                            style={{ width: `${row.sharePct}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold tabular-nums text-foreground w-9 text-right">
                          {row.sharePct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
