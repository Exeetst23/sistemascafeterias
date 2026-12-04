import { useState } from 'react'
import { Plus, Send, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatARS } from '@/lib/utils'
import { askVirtualWaiter } from '@/services/aiService'
import type { AIWaiterMessage, MenuItem, TenantConfig } from '@/types/domain'

interface VirtualWaiterModalProps {
  open: boolean
  tenant: TenantConfig
  onClose: () => void
  onSelectProduct: (item: MenuItem) => void
}

const QUICK_PROMPTS = [
  'Algo fresco para merendar',
  'Para acompañar un Flat White',
  'Opciones sin TACC',
  'Algo salado para el brunch',
]

export function VirtualWaiterModal({
  open,
  tenant,
  onClose,
  onSelectProduct,
}: VirtualWaiterModalProps) {
  const [messages, setMessages] = useState<AIWaiterMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `¡Hola! Soy el mozo virtual de ${tenant.name}. Contame qué te tienta hoy y te armo opciones reales de nuestra carta.`,
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  if (!open) return null

  const sendQuery = async (promptText: string) => {
    const clean = promptText.trim()
    if (!clean || loading) return

    const userMsg: AIWaiterMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      text: clean,
    }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const reply = await askVirtualWaiter(clean, tenant)
      setMessages((prev) => [...prev, reply])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/45 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-waiter-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-[84dvh] sm:h-[640px] flex flex-col rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
              <Sparkles className="size-4" />
            </div>
            <div>
              <h2 id="ai-waiter-title" className="font-editorial text-lg font-semibold leading-tight">
                Mozo Virtual IA
              </h2>
              <p className="text-xs text-muted-foreground">
                Lee en vivo la carta de {tenant.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar asistente"
            className="size-9 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-border bg-background/70">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendQuery(prompt)}
                className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:bg-primary-soft transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.map((msg) => {
            const recs = (msg.recommendedItemIds ?? [])
              .map((id) => tenant.menu.find((m) => m.id === id))
              .filter((m): m is MenuItem => Boolean(m))

            return (
              <div
                key={msg.id}
                className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2.5'}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-4 py-2.5 text-sm'
                      : 'max-w-[95%] rounded-2xl rounded-bl-sm bg-subtle text-foreground px-4 py-3 text-sm leading-relaxed'
                  }
                >
                  {msg.text}
                  {msg.comboNote && (
                    <p className="mt-2 pt-2 border-t border-border/70 text-xs font-medium text-primary">
                      {msg.comboNote}
                    </p>
                  )}
                </div>

                {recs.length > 0 && (
                  <div className="flex flex-col gap-2 w-full min-w-0">
                    {recs.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 rounded-xl border border-border bg-background p-2.5 w-full min-w-0"
                      >
                        <img
                          src={item.image}
                          alt={item.name}
                          className="size-14 rounded-lg object-cover shrink-0 bg-subtle"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {item.name}
                          </p>
                          <p className="text-xs font-bold tabular-nums text-primary">
                            {formatARS(item.price)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          className="shrink-0"
                          onClick={() => {
                            onClose()
                            onSelectProduct(item)
                          }}
                        >
                          <Plus className="size-3.5" />
                          Ver
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {loading && (
            <div className="inline-flex items-center gap-2 rounded-2xl bg-subtle px-4 py-2.5 text-xs text-muted-foreground">
              Pensando la mejor combinación de la carta...
            </div>
          )}
        </div>

        <form
          className="p-4 border-t border-border bg-card flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            sendQuery(input)
          }}
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ej: algo dulce sin café, o brunch para dos..."
            aria-label="Escribí qué te gustaría pedir"
          />
          <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label="Enviar consulta">
            <Send className="size-4" />
          </Button>
        </form>
      </div>
    </div>
  )
}
