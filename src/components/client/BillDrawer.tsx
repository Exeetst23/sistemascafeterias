import { useState } from 'react'
import { Banknote, CheckCircle2, CreditCard, QrCode, Receipt, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, formatARS } from '@/lib/utils'
import type { PaymentMethod } from '@/types/domain'

interface BillDrawerProps {
  open: boolean
  tableNumber: number
  accumulatedTotal: number
  alreadyRequested: boolean
  activePaymentMethod?: PaymentMethod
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
  onClose,
  onRequestBill,
}: BillDrawerProps) {
  const [selected, setSelected] = useState<PaymentMethod>(
    activePaymentMethod ?? 'transferencia'
  )

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/45 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 id="bill-drawer-title" className="font-editorial text-xl font-semibold">
              Pedir la cuenta · Mesa {tableNumber}
            </h2>
            <p className="text-xs text-muted-foreground">
              Elegí cómo preferís pagar y avisamos a caja
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cuenta"
            className="size-9 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer"
          >
            <X className="size-4" />
          </button>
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
            <div className="rounded-xl border border-status-bill/35 bg-bill-soft p-4 flex items-start gap-3">
              <CheckCircle2 className="size-5 text-status-bill shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Ya avisamos a caja que pediste la cuenta
                </p>
                <p className="text-xs text-muted-foreground">
                  Un mozo se acerca a la Mesa {tableNumber} con el resumen
                  {activePaymentMethod ? ` (${METHODS.find((m) => m.id === activePaymentMethod)?.label})` : ''}.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Medio de pago
                </p>
                <div className="grid gap-2">
                  {METHODS.map((method) => {
                    const Icon = method.icon
                    const active = selected === method.id
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => setSelected(method.id)}
                        className={cn(
                          'flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft'
                            : 'border-border bg-background hover:bg-subtle/60'
                        )}
                      >
                        <div
                          className={cn(
                            'size-10 rounded-lg flex items-center justify-center shrink-0',
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-subtle text-foreground'
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            {method.label}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {method.subtitle}
                          </p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              <Button
                size="lg"
                className="w-full"
                onClick={() => onRequestBill(selected)}
              >
                Avisar a caja y pedir la cuenta
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
