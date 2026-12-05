import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Ban, Minus, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn, formatARS } from '@/lib/utils'
import type { CartItem, MenuItem, SelectedOption } from '@/types/domain'

interface ProductModalProps {
  item: MenuItem | null
  onClose: () => void
  onAddToCart: (cartItem: CartItem) => void
}

function getDefaultOptions(item: MenuItem): Record<string, string> {
  const defaults: Record<string, string> = {}
  item.customizationGroups?.forEach((group) => {
    if (group.options[0]) {
      defaults[group.id] = group.options[0].id
    }
  })
  return defaults
}

function ProductModalSheet({
  item,
  onClose,
  onAddToCart,
}: {
  item: MenuItem
  onClose: () => void
  onAddToCart: (cartItem: CartItem) => void
}) {
  const [selectedMap, setSelectedMap] = useState<Record<string, string>>(() =>
    getDefaultOptions(item)
  )
  const [notes, setNotes] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [qtyDirection, setQtyDirection] = useState<1 | -1>(1)

  const selectedOptions: SelectedOption[] = (item.customizationGroups ?? [])
    .map((group) => {
      const optId = selectedMap[group.id] ?? group.options[0]?.id
      const opt = group.options.find((o) => o.id === optId) ?? group.options[0]
      if (!opt) return null
      return {
        groupId: group.id,
        groupLabel: group.label,
        optionId: opt.id,
        optionLabel: opt.label,
        priceDelta: opt.priceDelta,
      }
    })
    .filter((o): o is SelectedOption => o !== null)

  const isOutOfStock = item.inStock === false
  const unitPrice =
    item.price + selectedOptions.reduce((sum, o) => sum + o.priceDelta, 0)
  const lineTotal = unitPrice * quantity

  const handleStepQty = (delta: 1 | -1) => {
    if (isOutOfStock) return
    setQtyDirection(delta)
    setQuantity((q) => Math.max(1, q + delta))
  }

  const handleConfirm = () => {
    if (isOutOfStock) return
    const optSignature = selectedOptions.map((o) => `${o.groupId}:${o.optionId}`).join('|')
    const cleanNotes = notes.trim()
    onAddToCart({
      cartKey: `${item.id}::${optSignature}::${cleanNotes}`,
      menuItemId: item.id,
      name: item.name,
      unitPrice,
      quantity,
      image: item.image,
      options: selectedOptions,
      notes: cleanNotes,
    })
    onClose()
  }

  return (
    <motion.div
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
      <div className="relative h-52 w-full overflow-hidden bg-subtle">
        <motion.img
          src={item.image}
          alt={item.name}
          initial={{ scale: 1.07, opacity: 0.85 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            'size-full object-cover transition-all',
            isOutOfStock && 'grayscale-[35%] opacity-75'
          )}
        />
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/15"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 sm:hidden"
          aria-hidden="true"
        >
          <span className="block h-1 w-10 rounded-full bg-card/85 shadow-xs" />
        </div>
        <motion.button
          type="button"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          aria-label="Cerrar detalle del producto"
          className="absolute right-3 top-3 size-11 rounded-full bg-card/90 backdrop-blur-xs text-foreground flex items-center justify-center border border-border/60 cursor-pointer hover:bg-card shadow-xs"
        >
          <X className="size-4" />
        </motion.button>
      </div>

      <div className="p-5 space-y-5">
        <div className="space-y-2">
          {(isOutOfStock || (item.badges?.length ?? 0) > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {isOutOfStock && (
                <Badge variant="bill" data-testid={`modal-out-of-stock-badge-${item.id}`}>
                  Sin stock por hoy
                </Badge>
              )}
              {(item.badges ?? []).map((badge) => (
                <Badge
                  key={badge}
                  variant={
                    badge === 'Recomendado'
                      ? 'default'
                      : badge === 'Sin TACC'
                        ? 'accent'
                        : 'secondary'
                  }
                >
                  {badge}
                </Badge>
              ))}
            </div>
          )}
          <div className="flex items-start justify-between gap-3">
            <h2
              id="product-modal-title"
              className="font-editorial text-2xl font-semibold leading-tight text-foreground"
            >
              {item.name}
            </h2>
            <span className="text-lg font-bold tabular-nums text-primary shrink-0">
              {formatARS(item.price)}
            </span>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {item.description}
          </p>
          {isOutOfStock && (
            <div
              role="status"
              data-testid="product-modal-out-of-stock"
              className="rounded-xl border border-destructive/30 bg-bill-soft px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-destructive"
            >
              <Ban className="size-4 shrink-0" />
              <span>Sin stock por hoy · Este producto no está disponible en este momento.</span>
            </div>
          )}
        </div>

        {item.customizationGroups?.map((group) => (
          <div key={group.id} className="space-y-2.5 pt-2 border-t border-border">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">
                {group.label}
              </span>
              {group.required && (
                <span className="text-xs text-muted-foreground">Elegí una opción</span>
              )}
            </div>
            <div className="grid gap-2">
              {group.options.map((opt) => {
                const active = (selectedMap[group.id] ?? group.options[0]?.id) === opt.id
                return (
                  <motion.button
                    key={opt.id}
                    type="button"
                    disabled={isOutOfStock}
                    whileTap={isOutOfStock ? undefined : { scale: 0.98 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    onClick={() =>
                      setSelectedMap((prev) => ({ ...prev, [group.id]: opt.id }))
                    }
                    className={cn(
                      'flex min-h-11 items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed',
                      active
                        ? 'border-primary bg-primary-soft text-foreground font-medium shadow-xs'
                        : 'border-border bg-background hover:bg-subtle/60 text-foreground'
                    )}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          'size-4 rounded-full border flex items-center justify-center transition-colors',
                          active ? 'border-primary' : 'border-muted-foreground/50'
                        )}
                      >
                        <AnimatePresence initial={false}>
                          {active && (
                            <motion.span
                              key="dot"
                              initial={{ scale: 0, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0, opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                              className="size-2 rounded-full bg-primary"
                            />
                          )}
                        </AnimatePresence>
                      </span>
                      {opt.label}
                    </span>
                    {opt.priceDelta > 0 && (
                      <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                        +{formatARS(opt.priceDelta)}
                      </span>
                    )}
                  </motion.button>
                )
              })}
            </div>
          </div>
        ))}

        <div className="space-y-2 pt-2 border-t border-border">
          <label
            htmlFor="kitchen-notes"
            className="block text-sm font-semibold text-foreground"
          >
            Notas para cocina o barra
          </label>
          <textarea
            id="kitchen-notes"
            rows={2}
            value={notes}
            disabled={isOutOfStock}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej: bien caliente, sin canela, poco hielo..."
            className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-55 disabled:cursor-not-allowed"
          />
        </div>

        <div className="flex items-center gap-3 pt-2">
          <div
            className={cn(
              'inline-flex items-center rounded-xl border border-border bg-background p-1',
              isOutOfStock && 'opacity-50'
            )}
          >
            <motion.button
              type="button"
              disabled={isOutOfStock}
              whileTap={isOutOfStock ? undefined : { scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              aria-label="Restar cantidad"
              onClick={() => handleStepQty(-1)}
              className={cn(
                'size-11 rounded-lg flex items-center justify-center text-foreground hover:bg-subtle cursor-pointer transition-opacity disabled:cursor-not-allowed',
                quantity <= 1 && 'opacity-45'
              )}
            >
              <Minus className="size-4" />
            </motion.button>
            <div className="relative w-8 h-6 flex items-center justify-center overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={quantity}
                  initial={{ opacity: 0, y: qtyDirection > 0 ? -10 : 10, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: qtyDirection > 0 ? 10 : -10, scale: 0.8 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 30 }}
                  className="text-sm font-bold tabular-nums"
                >
                  {quantity}
                </motion.span>
              </AnimatePresence>
            </div>
            <motion.button
              type="button"
              disabled={isOutOfStock}
              whileTap={isOutOfStock ? undefined : { scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              aria-label="Sumar cantidad"
              onClick={() => handleStepQty(1)}
              className="size-11 rounded-lg flex items-center justify-center text-foreground hover:bg-subtle cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="size-4" />
            </motion.button>
          </div>

          <motion.div
            whileTap={isOutOfStock ? undefined : { scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 450, damping: 30 }}
            className="flex-1"
          >
            <Button
              onClick={handleConfirm}
              size="lg"
              disabled={isOutOfStock}
              className="w-full tabular-nums"
            >
              {isOutOfStock ? (
                <>
                  <Ban className="size-4" />
                  Sin stock por hoy
                </>
              ) : (
                `Agregar · ${formatARS(lineTotal)}`
              )}
            </Button>
          </motion.div>
        </div>
      </div>
    </motion.div>
  )
}

export function ProductModal({ item, onClose, onAddToCart }: ProductModalProps) {
  useEffect(() => {
    if (!item) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [item, onClose])

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          key="product-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-foreground/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
          onClick={onClose}
        >
          <ProductModalSheet
            key={item.id}
            item={item}
            onClose={onClose}
            onAddToCart={onAddToCart}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
