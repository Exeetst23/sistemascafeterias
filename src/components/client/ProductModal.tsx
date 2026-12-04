import { useEffect, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn, formatARS } from '@/lib/utils'
import type { CartItem, MenuItem, SelectedOption } from '@/types/domain'

interface ProductModalProps {
  item: MenuItem | null
  onClose: () => void
  onAddToCart: (cartItem: CartItem) => void
}

export function ProductModal({ item, onClose, onAddToCart }: ProductModalProps) {
  const [selectedMap, setSelectedMap] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [quantity, setQuantity] = useState(1)

  useEffect(() => {
    if (!item) return
    const defaults: Record<string, string> = {}
    item.customizationGroups?.forEach((group) => {
      if (group.options[0]) {
        defaults[group.id] = group.options[0].id
      }
    })
    setSelectedMap(defaults)
    setNotes('')
    setQuantity(1)
  }, [item])

  if (!item) return null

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

  const unitPrice =
    item.price + selectedOptions.reduce((sum, o) => sum + o.priceDelta, 0)
  const lineTotal = unitPrice * quantity

  const handleConfirm = () => {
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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/45 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-52 w-full overflow-hidden bg-subtle">
          <img
            src={item.image}
            alt={item.name}
            className="size-full object-cover"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle del producto"
            className="absolute right-3 top-3 size-9 rounded-full bg-card/90 text-foreground flex items-center justify-center border border-border/60 cursor-pointer hover:bg-card"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="space-y-2">
            {item.badges.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.badges.map((badge) => (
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
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSelectedMap((prev) => ({ ...prev, [group.id]: opt.id }))
                      }
                      className={cn(
                        'flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer',
                        active
                          ? 'border-primary bg-primary-soft text-foreground font-medium'
                          : 'border-border bg-background hover:bg-subtle/60 text-foreground'
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            'size-4 rounded-full border flex items-center justify-center',
                            active ? 'border-primary' : 'border-muted-foreground/50'
                          )}
                        >
                          {active && <span className="size-2 rounded-full bg-primary" />}
                        </span>
                        {opt.label}
                      </span>
                      {opt.priceDelta > 0 && (
                        <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                          +{formatARS(opt.priceDelta)}
                        </span>
                      )}
                    </button>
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
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: bien caliente, sin canela, poco hielo..."
              className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <div className="inline-flex items-center rounded-xl border border-border bg-background p-1">
              <button
                type="button"
                aria-label="Restar cantidad"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="size-9 rounded-lg flex items-center justify-center text-foreground hover:bg-subtle cursor-pointer"
              >
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-sm font-bold tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Sumar cantidad"
                onClick={() => setQuantity((q) => q + 1)}
                className="size-9 rounded-lg flex items-center justify-center text-foreground hover:bg-subtle cursor-pointer"
              >
                <Plus className="size-4" />
              </button>
            </div>

            <Button onClick={handleConfirm} size="lg" className="flex-1 tabular-nums">
              Agregar · {formatARS(lineTotal)}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
