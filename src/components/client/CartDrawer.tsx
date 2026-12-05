import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertCircle, CheckCircle2, Clock, Loader2, Minus, Plus, Send, ShoppingBag, Trash2, X } from 'lucide-react'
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
  isSubmitting?: boolean
  submitError?: string | null
  onClose: () => void
  onUpdateQty: (cartKey: string, delta: number) => void
  onRemoveItem: (cartKey: string) => void
  onSubmitOrder: (customerName?: string) => void
}

const STATUS_LABEL: Record<Order['status'], string> = {
  new: 'Recibido en barra',
  preparing: 'En preparación',
  ready: 'Listo en barra',
  delivered: 'Entregado',
}

export function CartDrawer({
  open,
  tableNumber,
  items,
  tableOrders,
  defaultCustomerName = '',
  isSubmitting = false,
  submitError = null,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onSubmitOrder,
}: CartDrawerProps) {
  const [customerName, setCustomerName] = useState(defaultCustomerName)

  useEffect(() => {
    if (defaultCustomerName && !customerName) {
      setCustomerName(defaultCustomerName)
    }
  }, [defaultCustomerName, customerName])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  const cartTotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)

  const handleSend = () => {
    if (items.length === 0 || isSubmitting) return
    onSubmitOrder(customerName.trim() || undefined)
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cart-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cart-drawer-title"
          onClick={onClose}
        >
          <motion.div
            key="cart-drawer-sheet"
            initial={{ opacity: 0, y: 44, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: 28,
              scale: 0.97,
              transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div>
                <h2 id="cart-drawer-title" className="font-editorial text-xl font-semibold">
                  Tu pedido · Mesa {tableNumber}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Va directo a barra y cocina apenas confirmás
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                onClick={onClose}
                aria-label="Cerrar carrito"
                className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70 transition-colors"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 space-y-5">
              {items.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="py-8 text-center space-y-2"
                >
                  <div className="mx-auto size-12 rounded-full bg-subtle flex items-center justify-center text-muted-foreground">
                    <ShoppingBag className="size-5" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    Todavía no sumaste nada al carrito
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Elegí un café, algo fresco o pastelería de la carta para enviar a la barra.
                  </p>
                </motion.div>
              ) : (
                <div className="space-y-3">
                  <div className="relative space-y-3">
                    <AnimatePresence initial={false} mode="popLayout">
                      {items.map((item) => (
                        <motion.div
                          key={item.cartKey}
                          layout
                          initial={{ opacity: 0, y: 12, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{
                            opacity: 0,
                            x: -24,
                            scale: 0.95,
                            transition: { duration: 0.18, ease: [0.4, 0, 1, 1] },
                          }}
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="w-full flex gap-3 rounded-xl border border-border bg-background p-3"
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
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.88 }}
                                transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                                onClick={() => onRemoveItem(item.cartKey)}
                                disabled={isSubmitting}
                                aria-label={`Quitar ${item.name}`}
                                className="size-11 -mr-2.5 -mt-2.5 shrink-0 rounded-lg text-muted-foreground hover:text-destructive flex items-center justify-center cursor-pointer transition-colors disabled:opacity-40"
                              >
                                <Trash2 className="size-4" />
                              </motion.button>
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
                              <div className="inline-flex items-center gap-0.5 rounded-xl border border-border bg-card p-0.5">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.88 }}
                                  transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                                  aria-label="Restar unidad"
                                  disabled={isSubmitting}
                                  onClick={() => onUpdateQty(item.cartKey, -1)}
                                  className="size-10 rounded-lg flex items-center justify-center hover:bg-subtle cursor-pointer disabled:opacity-40"
                                >
                                  <Minus className="size-4" />
                                </motion.button>
                                <div className="relative w-6 h-5 flex items-center justify-center overflow-hidden">
                                  <AnimatePresence mode="popLayout" initial={false}>
                                    <motion.span
                                      key={item.quantity}
                                      initial={{ opacity: 0, scale: 0.75 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.75 }}
                                      transition={{ type: 'spring', stiffness: 520, damping: 30 }}
                                      className="text-xs font-bold tabular-nums"
                                    >
                                      {item.quantity}
                                    </motion.span>
                                  </AnimatePresence>
                                </div>
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.88 }}
                                  transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                                  aria-label="Sumar unidad"
                                  disabled={isSubmitting}
                                  onClick={() => onUpdateQty(item.cartKey, 1)}
                                  className="size-10 rounded-lg flex items-center justify-center hover:bg-subtle cursor-pointer disabled:opacity-40"
                                >
                                  <Plus className="size-4" />
                                </motion.button>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>

                  <motion.div layout className="pt-1 space-y-1.5">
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
                  </motion.div>
                </div>
              )}

              {tableOrders.length > 0 && (
                <motion.div layout className="space-y-2.5 pt-4 border-t border-border">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Ya pedido en Mesa {tableNumber}
                  </p>
                  {tableOrders.map((ord) => (
                    <motion.div
                      key={ord.id}
                      layout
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
                              : ord.status === 'ready'
                                ? 'accent'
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
                    </motion.div>
                  ))}
                </motion.div>
              )}
            </div>

            <AnimatePresence initial={false}>
              {items.length > 0 && (
                <motion.div
                  key="cart-drawer-footer"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 16, transition: { duration: 0.14 } }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="p-5 border-t border-border bg-card space-y-3 shrink-0"
                >
                  <AnimatePresence initial={false}>
                    {submitError && (
                      <motion.div
                        key="cart-submit-error"
                        data-testid="cart-submit-error"
                        role="alert"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        className="rounded-xl border border-destructive/35 bg-bill-soft px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium text-destructive"
                      >
                        <AlertCircle className="size-4 shrink-0 mt-0.5" />
                        <span>{submitError}</span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Total de este envío</span>
                    <span className="text-lg font-bold tabular-nums text-foreground">
                      {formatARS(cartTotal)}
                    </span>
                  </div>
                  <motion.div
                    whileTap={isSubmitting ? undefined : { scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                  >
                    <Button
                      data-testid="submit-order-btn"
                      onClick={handleSend}
                      size="lg"
                      disabled={isSubmitting}
                      className="w-full"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Enviando pedido...
                        </>
                      ) : (
                        <>
                          <Send className="size-4" />
                          Enviar a cocina y barra
                        </>
                      )}
                    </Button>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
