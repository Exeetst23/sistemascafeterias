import { useEffect, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { AlertCircle, Banknote, Check, CheckCircle2, CreditCard, Loader2, QrCode, Receipt, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, formatARS } from '@/lib/utils'
import type { PaymentMethod } from '@/types/domain'

interface BillDrawerProps {
  open: boolean
  tableNumber: number
  accumulatedTotal: number
  alreadyRequested: boolean
  activePaymentMethod?: PaymentMethod
  isSubmitting?: boolean
  submitError?: string | null
  onClose: () => void
  onRequestBill: (method: PaymentMethod) => void
}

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

export function BillDrawer({
  open,
  tableNumber,
  accumulatedTotal,
  alreadyRequested,
  activePaymentMethod,
  isSubmitting = false,
  submitError = null,
  onClose,
  onRequestBill,
}: BillDrawerProps) {
  const [selected, setSelected] = useState<PaymentMethod>(
    activePaymentMethod ?? 'transferencia'
  )

  useEffect(() => {
    if (activePaymentMethod) {
      setSelected(activePaymentMethod)
    }
  }, [activePaymentMethod])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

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
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <h2 id="bill-drawer-title" className="font-editorial text-xl font-semibold">
                  Pedir la cuenta · Mesa {tableNumber}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Elegí cómo preferís pagar y avisamos a caja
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

            <div className="p-5 space-y-5">
              <div className="rounded-xl bg-subtle/60 border border-border p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Total acumulado en mesa</p>
                  <p className="text-2xl font-bold tabular-nums text-foreground">
                    {accumulatedTotal > 0 ? formatARS(accumulatedTotal) : 'A confirmar en caja'}
                  </p>
                </div>
                <div className="size-11 rounded-full bg-primary-soft text-primary flex items-center justify-center">
                  <Receipt className="size-5" />
                </div>
              </div>

              {alreadyRequested ? (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="rounded-xl border border-status-bill/35 bg-bill-soft p-4 flex items-start gap-3"
                >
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
                </motion.div>
              ) : (
                <>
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
                                      transition={{ type: 'spring', stiffness: 520, damping: 28 }}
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

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-destructive/35 bg-bill-soft px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium text-destructive"
                    >
                      <AlertCircle className="size-4 shrink-0 mt-0.5" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <motion.div
                    whileTap={isSubmitting ? undefined : { scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                  >
                    <Button
                      size="lg"
                      disabled={isSubmitting}
                      className="w-full"
                      onClick={() => onRequestBill(selected)}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Avisando a caja...
                        </>
                      ) : (
                        'Avisar a caja y pedir la cuenta'
                      )}
                    </Button>
                  </motion.div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
