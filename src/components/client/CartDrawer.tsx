import { useState } from 'react'
import { CheckCircle2, Clock, Minus, Plus, Send, ShoppingBag, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatARS, formatClock } from '@/lib/utils'
import type { CartItem, Order } from '@/types/domain'

interface CartDrawerProps {
  open: boolean
  tableNumber: number
  items: CartItem[]
  tableOrders: Order[]
  defaultCustomerName?: string
  onClose: () => void
  onUpdateQty: (cartKey: string, delta: number) => void
  onRemoveItem: (cartKey: string) => void
  onSubmitOrder: (customerName?: string) => void
}

const STATUS_LABEL: Record<Order['status'], string> = {
  new: 'Recibido en barra',
  preparing: 'En preparación',
  delivered: 'Entregado',
}

export function CartDrawer({
  open,
  tableNumber,
  items,
  tableOrders,
  defaultCustomerName = '',
  onClose,
  onUpdateQty,
  onRemoveItem,
  onSubmitOrder,
}: CartDrawerProps) {
  const [customerName, setCustomerName] = useState(defaultCustomerName)

  if (!open) return null

  const cartTotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)

  const handleSend = () => {
    if (items.length === 0) return
    onSubmitOrder(customerName.trim() || undefined)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/45 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 id="cart-drawer-title" className="font-editorial text-xl font-semibold">
              Tu pedido · Mesa {tableNumber}
            </h2>
            <p className="text-xs text-muted-foreground">
              Va directo a barra y cocina apenas confirmás
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar carrito"
            className="size-9 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {items.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <div className="mx-auto size-12 rounded-full bg-subtle flex items-center justify-center text-muted-foreground">
                <ShoppingBag className="size-5" />
              </div>
              <p className="text-sm font-medium text-foreground">
                Todavía no sumaste nada al carrito
              </p>
              <p className="text-xs text-muted-foreground">
                Elegí un café, algo fresco o pastelería de la carta para enviar a la barra.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.cartKey}
                  className="flex gap-3 rounded-xl border border-border bg-background p-3"
                >
                  <img
                    src={item.image}
                    alt={item.name}
                    className="size-16 rounded-lg object-cover shrink-0 bg-subtle"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground leading-snug">
                        {item.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.cartKey)}
                        aria-label={`Quitar ${item.name}`}
                        className="text-muted-foreground hover:text-destructive cursor-pointer p-0.5"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>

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

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm font-bold tabular-nums text-primary">
                        {formatARS(item.unitPrice * item.quantity)}
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5">
                        <button
                          type="button"
                          aria-label="Restar unidad"
                          onClick={() => onUpdateQty(item.cartKey, -1)}
                          className="size-7 rounded-md flex items-center justify-center hover:bg-subtle cursor-pointer"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label="Sumar unidad"
                          onClick={() => onUpdateQty(item.cartKey, 1)}
                          className="size-7 rounded-md flex items-center justify-center hover:bg-subtle cursor-pointer"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              <div className="pt-1 space-y-1.5">
                <label
                  htmlFor="order-customer-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  ¿A nombre de quién? (opcional)
                </label>
                <Input
                  id="order-customer-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ej: Agus, Sofi..."
                />
              </div>
            </div>
          )}

          {tableOrders.length > 0 && (
            <div className="space-y-2.5 pt-4 border-t border-border">
              <p className="text-xs font-semibold text-muted-foreground">
                Ya pedido en Mesa {tableNumber}
              </p>
              {tableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-xl border border-border bg-subtle/45 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      {ord.status === 'delivered' ? (
                        <CheckCircle2 className="size-3.5 text-status-free" />
                      ) : (
                        <Clock className="size-3.5 text-secondary" />
                      )}
                      {ord.id} · {formatClock(ord.createdAt)}
                    </span>
                    <Badge
                      variant={
                        ord.status === 'delivered'
                          ? 'free'
                          : ord.status === 'preparing'
                            ? 'waiter'
                            : 'default'
                      }
                    >
                      {STATUS_LABEL[ord.status]}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {ord.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                  </p>
                  <p className="text-xs font-bold tabular-nums text-foreground">
                    {formatARS(ord.total)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="p-5 border-t border-border bg-card space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total de este envío</span>
              <span className="text-lg font-bold tabular-nums text-foreground">
                {formatARS(cartTotal)}
              </span>
            </div>
            <Button onClick={handleSend} size="lg" className="w-full">
              <Send className="size-4" />
              Enviar a cocina y barra
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
