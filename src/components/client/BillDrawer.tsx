import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  MapPin,
  MapPinOff,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  Users,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, formatARS } from '@/lib/utils'
import type { Order, PaymentMethod } from '@/types/domain'

interface BillDrawerProps {
  open: boolean
  tableNumber: number
  tenantName?: string
  orders?: Order[]
  accumulatedTotal: number
  alreadyRequested: boolean
  activePaymentMethod?: PaymentMethod
  isSubmitting?: boolean
  isRequestingBill?: boolean
  submitError?: string | null
  billError?: string | null
  requireGeofence?: boolean
  geofenceLoading?: boolean
  isGeofenceError?: boolean
  onClearError?: () => void
  onClose: () => void
  onRequestBill: (method: PaymentMethod) => void
}

interface BillUnit {
  unitId: string
  name: string
  unitPrice: number
  optionsLabel: string
  unitIndex: number
  quantityTotal: number
  isReward: boolean
}

type BillTab = 'pay' | 'split'

const MIN_PEOPLE = 2
const MAX_PEOPLE = 12

const PERSON_COLORS = [
  'oklch(38% 0.08 162)',
  'oklch(58% 0.11 52)',
  'oklch(62% 0.13 82)',
  'oklch(48% 0.09 235)',
  'oklch(50% 0.12 340)',
  'oklch(52% 0.10 135)',
  'oklch(55% 0.11 25)',
  'oklch(46% 0.08 285)',
]

const METHODS: {
  id: PaymentMethod
  label: string
  subtitle: string
  icon: typeof Banknote
}[] = [
  {
    id: 'transferencia',
    label: 'Transferencia / QR',
    subtitle: 'Mercado Pago, MODO o alias bancario en la mesa',
    icon: QrCode,
  },
  {
    id: 'tarjeta',
    label: 'Tarjeta Débito / Crédito',
    subtitle: 'Llevamos el posnet inalámbrico hasta tu mesa',
    icon: CreditCard,
  },
  {
    id: 'efectivo',
    label: 'Efectivo',
    subtitle: 'Te acercamos el detalle para abonar en pesos',
    icon: Banknote,
  },
]

function formatSharePrefix(shareCount: number): string {
  if (shareCount <= 1) return ''
  if (shareCount === 2) return '½ '
  if (shareCount === 3) return '⅓ '
  if (shareCount === 4) return '¼ '
  return `1/${shareCount} `
}

function formatPersonItemsSummary(
  entries: { name: string; shareCount: number }[]
): string {
  if (entries.length === 0) return ''
  const counts = new Map<string, { name: string; shareCount: number; qty: number }>()
  for (const entry of entries) {
    const key = `${entry.name}::${entry.shareCount}`
    const existing = counts.get(key)
    if (existing) {
      existing.qty += 1
    } else {
      counts.set(key, { ...entry, qty: 1 })
    }
  }
  return Array.from(counts.values())
    .map((item) => {
      const share = formatSharePrefix(item.shareCount)
      if (item.shareCount === 1 && item.qty > 1) {
        return `${item.qty}x ${item.name}`
      }
      if (item.shareCount > 1 && item.qty > 1) {
        return `${item.qty}× (${share.trim()} ${item.name})`
      }
      return `${share}${item.name}`
    })
    .join(' · ')
}

export function BillDrawer({
  open,
  tableNumber,
  tenantName = '',
  orders = [],
  accumulatedTotal,
  alreadyRequested,
  activePaymentMethod,
  isSubmitting = false,
  isRequestingBill,
  submitError = null,
  billError,
  requireGeofence = false,
  geofenceLoading = false,
  isGeofenceError = false,
  onClearError,
  onClose,
  onRequestBill,
}: BillDrawerProps) {
  const effectiveSubmitting = Boolean(isRequestingBill ?? isSubmitting)
  const effectiveBusy = effectiveSubmitting || geofenceLoading
  const effectiveError = billError ?? submitError ?? null
  const [activeTab, setActiveTab] = useState<BillTab>('pay')
  const [selected, setSelected] = useState<PaymentMethod>(
    activePaymentMethod ?? 'transferencia'
  )

  const [peopleCount, setPeopleCount] = useState(2)
  const [customNames, setCustomNames] = useState<Record<number, string>>({})
  const [editingPersonIdx, setEditingPersonIdx] = useState<number | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [assignments, setAssignments] = useState<Record<string, number[]>>({})
  const [copiedSplit, setCopiedSplit] = useState(false)

  useEffect(() => {
    if (activePaymentMethod) {
      setSelected(activePaymentMethod)
    }
  }, [activePaymentMethod])

  useEffect(() => {
    setActiveTab('pay')
    setAssignments({})
    setCustomNames({})
    setEditingPersonIdx(null)
    setPeopleCount(2)
  }, [tableNumber])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingPersonIdx !== null) {
          setEditingPersonIdx(null)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose, editingPersonIdx])

  const { billableUnits, rewardUnits, billableTotal } = useMemo(() => {
    const allUnits: BillUnit[] = []
    // Orden cronológico (primeros pedidos arriba)
    const chronological = [...orders].reverse()

    for (const order of chronological) {
      order.items.forEach((item, itemIdx) => {
        const qty = Math.max(1, Math.round(item.quantity || 1))
        const isReward = Boolean(order.isRewardRedemption) || item.unitPrice <= 0
        const optionsLabel = (item.options ?? [])
          .map((opt) => opt.optionLabel)
          .filter(Boolean)
          .join(' · ')

        for (let u = 0; u < qty; u += 1) {
          allUnits.push({
            unitId: `${order.id}::${itemIdx}::${u}`,
            name: item.name,
            unitPrice: item.unitPrice,
            optionsLabel,
            unitIndex: u + 1,
            quantityTotal: qty,
            isReward,
          })
        }
      })
    }

    const billable = allUnits.filter((u) => !u.isReward && u.unitPrice > 0)
    const rewards = allUnits.filter((u) => u.isReward || u.unitPrice <= 0)
    const total = billable.reduce((sum, u) => sum + u.unitPrice, 0)

    return {
      billableUnits: billable,
      rewardUnits: rewards,
      billableTotal: total,
    }
  }, [orders])

  const getPersonFullName = (idx: number): string => {
    const custom = customNames[idx]?.trim()
    return custom || `Persona ${idx + 1}`
  }

  const getPersonShortLabel = (idx: number): string => {
    const custom = customNames[idx]?.trim()
    if (!custom) return `P${idx + 1}`
    return custom.length > 9 ? `${custom.slice(0, 8)}…` : custom
  }

  const handleChangePeopleCount = (delta: number) => {
    setPeopleCount((prev) => {
      const next = Math.min(MAX_PEOPLE, Math.max(MIN_PEOPLE, prev + delta))
      if (next < prev) {
        setAssignments((current) => {
          const cleaned: Record<string, number[]> = {}
          for (const [unitId, list] of Object.entries(current)) {
            const filtered = list.filter((idx) => idx < next)
            if (filtered.length > 0) cleaned[unitId] = filtered
          }
          return cleaned
        })
        if (editingPersonIdx !== null && editingPersonIdx >= next) {
          setEditingPersonIdx(null)
        }
      }
      return next
    })
  }

  const toggleUnitPerson = (unitId: string, personIdx: number) => {
    setAssignments((prev) => {
      const current = (prev[unitId] ?? []).filter((idx) => idx >= 0 && idx < peopleCount)
      const exists = current.includes(personIdx)
      const next = exists
        ? current.filter((idx) => idx !== personIdx)
        : [...current, personIdx].sort((a, b) => a - b)

      if (next.length === 0) {
        const { [unitId]: _removed, ...rest } = prev
        return rest
      }
      return { ...prev, [unitId]: next }
    })
  }

  const toggleUnitAllPeople = (unitId: string) => {
    const allIndices = Array.from({ length: peopleCount }, (_, i) => i)
    setAssignments((prev) => {
      const current = (prev[unitId] ?? []).filter((idx) => idx >= 0 && idx < peopleCount)
      if (current.length === peopleCount) {
        const { [unitId]: _removed, ...rest } = prev
        return rest
      }
      return { ...prev, [unitId]: allIndices }
    })
  }

  const handleSplitAllEqually = () => {
    const allIndices = Array.from({ length: peopleCount }, (_, i) => i)
    const next: Record<string, number[]> = {}
    for (const unit of billableUnits) {
      next[unit.unitId] = allIndices
    }
    setAssignments(next)
  }

  const handleClearAssignments = () => {
    setAssignments({})
  }

  const startRenamePerson = (idx: number) => {
    setEditingPersonIdx(idx)
    setEditingDraft(customNames[idx] ?? '')
  }

  const commitRenamePerson = (idx: number) => {
    const trimmed = editingDraft.trim().slice(0, 22)
    setCustomNames((prev) => {
      if (!trimmed) {
        const { [idx]: _removed, ...rest } = prev
        return rest
      }
      return { ...prev, [idx]: trimmed }
    })
    setEditingPersonIdx(null)
  }

  const splitSummary = useMemo(() => {
    const rawTotals = Array.from({ length: peopleCount }, () => 0)
    const personItems: { name: string; shareCount: number }[][] = Array.from(
      { length: peopleCount },
      () => []
    )

    let assignedExactTotal = 0
    let assignedUnitCount = 0
    let unassignedUnitCount = 0

    for (const unit of billableUnits) {
      const rawAssigned = assignments[unit.unitId] ?? []
      const validAssigned = rawAssigned.filter((idx) => idx >= 0 && idx < peopleCount)

      if (validAssigned.length === 0) {
        unassignedUnitCount += 1
        continue
      }

      assignedUnitCount += 1
      assignedExactTotal += unit.unitPrice
      const share = unit.unitPrice / validAssigned.length

      for (const personIdx of validAssigned) {
        rawTotals[personIdx] += share
        personItems[personIdx].push({
          name: unit.name,
          shareCount: validAssigned.length,
        })
      }
    }

    // Método de restos mayores para que los enteros en ARS sumen exacto al total asignado
    const floors = rawTotals.map((val) => Math.floor(val))
    const remainderTarget =
      Math.round(assignedExactTotal) - floors.reduce((sum, val) => sum + val, 0)
    const remainders = rawTotals
      .map((val, idx) => ({ idx, frac: val - floors[idx] }))
      .sort((a, b) => b.frac - a.frac || a.idx - b.idx)

    const finalTotals = [...floors]
    for (let i = 0; i < remainderTarget && i < remainders.length; i += 1) {
      finalTotals[remainders[i].idx] += 1
    }

    return {
      finalTotals,
      personItems,
      assignedExactTotal,
      unassignedTotal: Math.max(0, billableTotal - assignedExactTotal),
      assignedUnitCount,
      unassignedUnitCount,
      allAssigned: billableUnits.length > 0 && unassignedUnitCount === 0,
    }
  }, [billableUnits, billableTotal, assignments, peopleCount])

  const handleCopySplitSummary = () => {
    const header = tenantName
      ? `Cuenta Mesa ${tableNumber} · ${tenantName}`
      : `Cuenta Mesa ${tableNumber}`
    const lines = [header]

    for (let idx = 0; idx < peopleCount; idx += 1) {
      const name = getPersonFullName(idx)
      const amount = formatARS(splitSummary.finalTotals[idx] ?? 0)
      const itemsText = formatPersonItemsSummary(splitSummary.personItems[idx] ?? [])
      lines.push(itemsText ? `• ${name}: ${amount} (${itemsText})` : `• ${name}: ${amount}`)
    }

    if (splitSummary.unassignedTotal > 0) {
      lines.push(`Sin asignar: ${formatARS(splitSummary.unassignedTotal)}`)
    }
    lines.push(`Total mesa: ${formatARS(billableTotal || accumulatedTotal)}`)

    const text = lines.join('\n')
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {})
    }
    setCopiedSplit(true)
    window.setTimeout(() => setCopiedSplit(false), 2200)
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="bill-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bill-drawer-title"
          onClick={onClose}
        >
          <motion.div
            key="bill-drawer-sheet"
            initial={{ opacity: 0, y: 44, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: 28,
              scale: 0.97,
              transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0"
              aria-hidden="true"
            >
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            {/* Header fijo */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div className="min-w-0 pr-2">
                <h2
                  id="bill-drawer-title"
                  className="font-editorial text-xl font-semibold truncate"
                >
                  Cuenta · Mesa {tableNumber}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {activeTab === 'split'
                    ? 'Distribuí cada consumo para saber cuánto paga cada uno'
                    : 'Elegí cómo preferís pagar y avisamos a caja'}
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                onClick={onClose}
                aria-label="Cerrar cuenta"
                className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70 transition-colors"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            {/* Cuerpo scrolleable */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-5 space-y-5">
              {/* Total acumulado */}
              <div className="rounded-xl bg-subtle/60 border border-border p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <span>Total acumulado en mesa</span>
                    {billableUnits.length > 0 && (
                      <span className="inline-flex items-center rounded-full bg-card border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground tabular-nums">
                        {billableUnits.length}{' '}
                        {billableUnits.length === 1 ? 'ítem' : 'ítems'}
                      </span>
                    )}
                  </p>
                  <p className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
                    {accumulatedTotal > 0 ? formatARS(accumulatedTotal) : 'A confirmar en caja'}
                  </p>
                </div>
                <div className="size-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <Receipt className="size-5" />
                </div>
              </div>

              {/* Pestañas: Pedir cuenta vs Dividir cuenta */}
              <LayoutGroup id="bill-drawer-tabs">
                <div
                  role="tablist"
                  aria-label="Opciones de la cuenta"
                  className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-subtle/60 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="bill-tab-pay"
                    aria-selected={activeTab === 'pay'}
                    onClick={() => setActiveTab('pay')}
                    className={cn(
                      'relative flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
                      activeTab === 'pay'
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {activeTab === 'pay' && (
                      <motion.span
                        layoutId="bill-drawer-active-tab"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-card border border-border/80 shadow-2xs"
                        aria-hidden="true"
                      />
                    )}
                    <Receipt className="relative z-10 size-3.5 shrink-0" />
                    <span className="relative z-10">Pedir cuenta</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    data-testid="bill-tab-split"
                    aria-selected={activeTab === 'split'}
                    onClick={() => setActiveTab('split')}
                    className={cn(
                      'relative flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer',
                      activeTab === 'split'
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {activeTab === 'split' && (
                      <motion.span
                        layoutId="bill-drawer-active-tab"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-card border border-border/80 shadow-2xs"
                        aria-hidden="true"
                      />
                    )}
                    <Users className="relative z-10 size-3.5 shrink-0" />
                    <span className="relative z-10">Dividir cuenta</span>
                    {splitSummary.assignedUnitCount > 0 && activeTab !== 'split' && (
                      <span className="relative z-10 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                        {peopleCount}
                      </span>
                    )}
                  </button>
                </div>
              </LayoutGroup>

              {activeTab === 'pay' ? (
                alreadyRequested ? (
                  <motion.div
                    key="bill-already-requested"
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="space-y-3"
                  >
                    <div className="rounded-xl border border-status-bill/35 bg-bill-soft p-4 flex items-start gap-3">
                      <CheckCircle2 className="size-5 text-status-bill shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Ya avisamos a caja que pediste la cuenta
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Un mozo se acerca a la Mesa {tableNumber} con el resumen
                          {activePaymentMethod
                            ? ` (${METHODS.find((m) => m.id === activePaymentMethod)?.label})`
                            : ''}
                          .
                        </p>
                      </div>
                    </div>

                    {billableUnits.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => setActiveTab('split')}
                      >
                        <Users className="size-4" />
                        Mientras tanto, dividir la cuenta entre personas
                      </Button>
                    )}
                  </motion.div>
                ) : (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Medio de pago
                      </p>
                      <LayoutGroup id="bill-payment-methods">
                        <div className="grid gap-2">
                          {METHODS.map((method) => {
                            const Icon = method.icon
                            const active = selected === method.id
                            return (
                              <motion.button
                                key={method.id}
                                type="button"
                                whileTap={{ scale: 0.98 }}
                                transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                                onClick={() => setSelected(method.id)}
                                className={cn(
                                  'relative flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer overflow-hidden',
                                  active
                                    ? 'border-transparent'
                                    : 'border-border bg-background hover:bg-subtle/60'
                                )}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="bill-payment-highlight"
                                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                                    className="pointer-events-none absolute inset-0 rounded-xl border border-primary bg-primary-soft"
                                    aria-hidden="true"
                                  />
                                )}
                                <div
                                  className={cn(
                                    'relative z-10 size-10 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-200',
                                    active
                                      ? 'bg-primary text-primary-foreground shadow-xs'
                                      : 'bg-subtle text-foreground'
                                  )}
                                >
                                  <Icon className="size-4" />
                                </div>
                                <div className="relative z-10 flex-1 min-w-0">
                                  <p className="text-sm font-semibold text-foreground">
                                    {method.label}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {method.subtitle}
                                  </p>
                                </div>
                                <div className="relative z-10 shrink-0 size-5 flex items-center justify-center">
                                  <AnimatePresence initial={false}>
                                    {active && (
                                      <motion.span
                                        key="selected-check"
                                        initial={{ scale: 0, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        exit={{ scale: 0, opacity: 0 }}
                                        transition={{
                                          type: 'spring',
                                          stiffness: 520,
                                          damping: 28,
                                        }}
                                        className="size-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center"
                                      >
                                        <Check className="size-3" />
                                      </motion.span>
                                    )}
                                  </AnimatePresence>
                                </div>
                              </motion.button>
                            )
                          })}
                        </div>
                      </LayoutGroup>
                    </div>

                    {effectiveError && (
                      <div
                        role="alert"
                        data-testid={isGeofenceError ? 'geofence-alert-banner' : 'bill-submit-error'}
                        className="rounded-xl border border-destructive/35 bg-bill-soft px-3.5 py-3 space-y-2 text-xs font-medium text-destructive"
                      >
                        <div className="flex items-start gap-2">
                          {isGeofenceError ? (
                            <MapPinOff className="size-4 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="size-4 shrink-0 mt-0.5" />
                          )}
                          <span className="leading-relaxed">{effectiveError}</span>
                        </div>
                        {isGeofenceError && (
                          <div className="flex flex-wrap items-center gap-2 pl-6">
                            <button
                              type="button"
                              disabled={effectiveBusy}
                              onClick={() => onRequestBill(selected)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-destructive/35 bg-card px-3 py-1 text-[11px] font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="size-3" />
                              Reintentar
                            </button>
                            {onClearError && (
                              <button
                                type="button"
                                onClick={onClearError}
                                className="inline-flex min-h-8 items-center rounded-full px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                Cerrar
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {requireGeofence && (
                      <p
                        data-testid="bill-geofence-hint"
                        className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-muted-foreground"
                      >
                        <MapPin className="size-3 shrink-0 text-primary" />
                        <span>Validación GPS activa en mesa</span>
                      </p>
                    )}

                    <motion.div
                      whileTap={effectiveBusy ? undefined : { scale: 0.96 }}
                      transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    >
                      <Button
                        size="lg"
                        disabled={effectiveBusy}
                        className="w-full"
                        onClick={() => onRequestBill(selected)}
                      >
                        {geofenceLoading ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            Verificando ubicación en mesa…
                          </>
                        ) : effectiveSubmitting ? (
                          <>
                            <Loader2 className="size-4 animate-spin" />
                            Avisando a caja...
                          </>
                        ) : (
                          'Avisar a caja y pedir la cuenta'
                        )}
                      </Button>
                    </motion.div>
                  </div>
                )
              ) : (
                /* Apartado: Dividir cuenta entre personas */
                <div className="space-y-4" data-testid="bill-split-panel">
                  {billableUnits.length === 0 && accumulatedTotal <= 0 ? (
                    <div className="rounded-xl border border-border bg-subtle/40 px-4 py-8 text-center space-y-2">
                      <div className="mx-auto size-11 rounded-full bg-card border border-border flex items-center justify-center text-muted-foreground">
                        <Users className="size-5" />
                      </div>
                      <p className="text-sm font-semibold text-foreground">
                        Todavía no hay consumos en la Mesa {tableNumber}
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed max-w-xs mx-auto">
                        Cuando envíes un pedido desde la carta, vas a poder elegir cuántas
                        personas son y asignar cada producto a quien lo consumió.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Selector de cantidad de personas */}
                      <div className="rounded-xl border border-border bg-background p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground">
                              ¿Cuántas personas son?
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {billableUnits.length > 0
                                ? 'Tocá quién consumió cada producto (podés compartir un plato)'
                                : 'División estimada en partes iguales'}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <motion.button
                              type="button"
                              whileTap={peopleCount <= MIN_PEOPLE ? undefined : { scale: 0.92 }}
                              disabled={peopleCount <= MIN_PEOPLE}
                              onClick={() => handleChangePeopleCount(-1)}
                              aria-label="Restar una persona"
                              data-testid="split-people-minus"
                              className="size-11 rounded-full border border-border bg-card text-foreground flex items-center justify-center cursor-pointer hover:bg-subtle disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                              <Minus className="size-4" />
                            </motion.button>
                            <span
                              data-testid="split-people-count"
                              className="w-8 text-center font-editorial text-lg font-semibold tabular-nums text-foreground"
                            >
                              {peopleCount}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={peopleCount >= MAX_PEOPLE ? undefined : { scale: 0.92 }}
                              disabled={peopleCount >= MAX_PEOPLE}
                              onClick={() => handleChangePeopleCount(1)}
                              aria-label="Sumar una persona"
                              data-testid="split-people-plus"
                              className="size-11 rounded-full border border-border bg-card text-foreground flex items-center justify-center cursor-pointer hover:bg-subtle disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                              <Plus className="size-4" />
                            </motion.button>
                          </div>
                        </div>

                        {billableUnits.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/70">
                            <button
                              type="button"
                              data-testid="split-equal-all"
                              onClick={handleSplitAllEqually}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft px-3.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15 transition-colors cursor-pointer"
                            >
                              <Users className="size-3.5" />
                              Dividir todo en partes iguales
                            </button>
                            {splitSummary.assignedUnitCount > 0 && (
                              <button
                                type="button"
                                data-testid="split-clear-all"
                                onClick={handleClearAssignments}
                                className="inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-subtle transition-colors cursor-pointer"
                              >
                                <RotateCcw className="size-3" />
                                Limpiar
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {billableUnits.length === 0 ? (
                        <div className="rounded-xl border border-border bg-subtle/50 p-4 text-center space-y-1">
                          <p className="text-xs text-muted-foreground">
                            Dividiendo {formatARS(accumulatedTotal)} entre {peopleCount} personas
                          </p>
                          <p className="font-editorial text-2xl font-semibold tabular-nums text-foreground">
                            {formatARS(Math.ceil(accumulatedTotal / peopleCount))}{' '}
                            <span className="font-sans text-xs font-medium text-muted-foreground">
                              c/u
                            </span>
                          </p>
                        </div>
                      ) : (
                        <>
                          {/* Indicador de progreso de asignación */}
                          <div
                            data-testid="split-progress-banner"
                            className={cn(
                              'rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2',
                              splitSummary.allAssigned
                                ? 'border-status-free/35 bg-free-soft text-foreground'
                                : 'border-accent/45 bg-accent-soft/65 text-foreground'
                            )}
                          >
                            {splitSummary.allAssigned ? (
                              <span className="inline-flex items-center gap-1.5">
                                <CheckCircle2 className="size-4 text-status-free shrink-0" />
                                ¡Cuenta 100% distribuida!
                              </span>
                            ) : (
                              <span>
                                Faltan asignar{' '}
                                <strong className="font-bold tabular-nums">
                                  {splitSummary.unassignedUnitCount}
                                </strong>{' '}
                                {splitSummary.unassignedUnitCount === 1
                                  ? 'producto'
                                  : 'productos'}
                              </span>
                            )}
                            <span className="font-bold tabular-nums shrink-0">
                              {splitSummary.allAssigned
                                ? formatARS(billableTotal)
                                : formatARS(splitSummary.unassignedTotal)}
                            </span>
                          </div>

                          {/* Lista de productos para distribuir */}
                          <div className="space-y-2.5">
                            <p className="text-xs font-semibold text-muted-foreground">
                              Asigná cada producto ({billableUnits.length})
                            </p>
                            {billableUnits.map((unit) => {
                              const assigned = (assignments[unit.unitId] ?? []).filter(
                                (idx) => idx >= 0 && idx < peopleCount
                              )
                              const isAssigned = assigned.length > 0
                              const isSharedAll = assigned.length === peopleCount

                              return (
                                <div
                                  key={unit.unitId}
                                  data-testid="split-unit-card"
                                  className={cn(
                                    'rounded-xl border p-3 space-y-2.5 transition-colors',
                                    isAssigned
                                      ? 'border-primary/30 bg-card'
                                      : 'border-border bg-background'
                                  )}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-foreground leading-snug">
                                        {unit.name}
                                        {unit.quantityTotal > 1 && (
                                          <span className="ml-1.5 inline-flex items-center rounded-full bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                                            {unit.unitIndex}/{unit.quantityTotal}
                                          </span>
                                        )}
                                      </p>
                                      {unit.optionsLabel && (
                                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                                          {unit.optionsLabel}
                                        </p>
                                      )}
                                    </div>
                                    <div className="text-right shrink-0">
                                      <p className="text-sm font-bold tabular-nums text-foreground">
                                        {formatARS(unit.unitPrice)}
                                      </p>
                                      {assigned.length > 1 && (
                                        <p className="text-[11px] text-primary font-semibold tabular-nums">
                                          c/u {formatARS(Math.round(unit.unitPrice / assigned.length))}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {/* Chips de personas */}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {Array.from({ length: peopleCount }, (_, personIdx) => {
                                      const selectedForUnit = assigned.includes(personIdx)
                                      return (
                                        <button
                                          key={personIdx}
                                          type="button"
                                          aria-pressed={selectedForUnit}
                                          onClick={() => toggleUnitPerson(unit.unitId, personIdx)}
                                          className={cn(
                                            'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer select-none',
                                            selectedForUnit
                                              ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                                              : 'border-border bg-subtle/50 text-foreground hover:border-primary/40 hover:bg-subtle'
                                          )}
                                        >
                                          {selectedForUnit ? (
                                            <Check className="size-3 shrink-0" />
                                          ) : (
                                            <span
                                              className="size-2 rounded-full shrink-0"
                                              style={{
                                                backgroundColor:
                                                  PERSON_COLORS[personIdx % PERSON_COLORS.length],
                                              }}
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span>{getPersonShortLabel(personIdx)}</span>
                                        </button>
                                      )
                                    })}

                                    <button
                                      type="button"
                                      aria-pressed={isSharedAll}
                                      onClick={() => toggleUnitAllPeople(unit.unitId)}
                                      className={cn(
                                        'inline-flex min-h-9 items-center rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer select-none',
                                        isSharedAll
                                          ? 'border-primary/45 bg-primary-soft text-primary'
                                          : 'border-dashed border-border bg-transparent text-muted-foreground hover:border-primary/40 hover:text-foreground'
                                      )}
                                    >
                                      Todos
                                    </button>
                                  </div>
                                </div>
                              )
                            })}

                            {rewardUnits.length > 0 && (
                              <p className="text-[11px] text-muted-foreground px-1">
                                Incluye {rewardUnits.length}{' '}
                                {rewardUnits.length === 1
                                  ? 'canje del Club sin cargo ($0)'
                                  : 'canjes del Club sin cargo ($0)'}
                                .
                              </p>
                            )}
                          </div>

                          {/* Resumen por persona */}
                          <div
                            data-testid="split-summary-section"
                            className="rounded-xl border border-border bg-subtle/40 p-3.5 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-foreground">
                                Cuánto paga cada uno
                              </p>
                              <button
                                type="button"
                                data-testid="copy-split-summary"
                                onClick={handleCopySplitSummary}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                              >
                                {copiedSplit ? (
                                  <Check className="size-3.5" />
                                ) : (
                                  <Copy className="size-3.5" />
                                )}
                                {copiedSplit ? '¡Copiado!' : 'Copiar resumen'}
                              </button>
                            </div>

                            <div className="space-y-2">
                              {Array.from({ length: peopleCount }, (_, idx) => {
                                const total = splitSummary.finalTotals[idx] ?? 0
                                const itemsSummary = formatPersonItemsSummary(
                                  splitSummary.personItems[idx] ?? []
                                )
                                const isEditing = editingPersonIdx === idx

                                return (
                                  <div
                                    key={idx}
                                    data-testid={`split-person-row-${idx}`}
                                    className="rounded-lg border border-border/80 bg-card px-3 py-2.5 flex items-center justify-between gap-3"
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                      <span
                                        className="mt-0.5 size-6 rounded-full text-[11px] font-bold text-white flex items-center justify-center shrink-0 tabular-nums"
                                        style={{
                                          backgroundColor:
                                            PERSON_COLORS[idx % PERSON_COLORS.length],
                                        }}
                                        aria-hidden="true"
                                      >
                                        {idx + 1}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        {isEditing ? (
                                          <input
                                            type="text"
                                            autoFocus
                                            value={editingDraft}
                                            onChange={(e) => setEditingDraft(e.target.value)}
                                            onBlur={() => commitRenamePerson(idx)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault()
                                                commitRenamePerson(idx)
                                              }
                                            }}
                                            placeholder={`Persona ${idx + 1}`}
                                            aria-label={`Nombre para Persona ${idx + 1}`}
                                            className="w-full max-w-[160px] rounded-md border border-primary bg-background px-2 py-0.5 text-xs font-semibold text-foreground focus:outline-none"
                                          />
                                        ) : (
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-semibold text-foreground truncate">
                                              {getPersonFullName(idx)}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => startRenamePerson(idx)}
                                              aria-label={`Renombrar ${getPersonFullName(idx)}`}
                                              className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
                                            >
                                              <Pencil className="size-3" />
                                            </button>
                                          </div>
                                        )}
                                        <p className="text-[11px] text-muted-foreground leading-snug mt-0.5 line-clamp-2">
                                          {itemsSummary || 'Sin productos asignados'}
                                        </p>
                                      </div>
                                    </div>

                                    <span
                                      data-testid={`split-person-total-${idx}`}
                                      className={cn(
                                        'text-sm font-bold tabular-nums shrink-0',
                                        total > 0 ? 'text-foreground' : 'text-muted-foreground'
                                      )}
                                    >
                                      {formatARS(total)}
                                    </span>
                                  </div>
                                )
                              })}
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-border/70 text-xs">
                              <span className="text-muted-foreground">
                                Asignado ({splitSummary.assignedUnitCount}/{billableUnits.length})
                              </span>
                              <span className="font-bold tabular-nums text-foreground">
                                {formatARS(splitSummary.assignedExactTotal)} /{' '}
                                {formatARS(billableTotal)}
                              </span>
                            </div>
                          </div>
                        </>
                      )}

                      {!alreadyRequested && (
                        <Button
                          type="button"
                          size="lg"
                          variant="default"
                          className="w-full"
                          onClick={() => setActiveTab('pay')}
                        >
                          Elegir medio de pago y pedir cuenta
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
