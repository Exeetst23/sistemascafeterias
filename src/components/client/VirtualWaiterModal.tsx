import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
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

function buildWelcomeMessage(tenantName: string): AIWaiterMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    text: `¡Hola! Soy el mozo virtual de ${tenantName}. Contame qué te tienta hoy y te armo opciones reales de nuestra carta.`,
  }
}

export function VirtualWaiterModal({
  open,
  tenant,
  onClose,
  onSelectProduct,
}: VirtualWaiterModalProps) {
  const prefersReducedMotion = useReducedMotion()
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [messages, setMessages] = useState<AIWaiterMessage[]>(() => [
    buildWelcomeMessage(tenant.name),
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0]?.id === 'welcome') {
        return [buildWelcomeMessage(tenant.name)]
      }
      return prev
    })
  }, [tenant.name])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const el = scrollContainerRef.current
    if (!el) return
    el.scrollTo({
      top: el.scrollHeight,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    })
  }, [messages.length, loading, open, prefersReducedMotion])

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

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const startedAt = Date.now()

    try {
      const reply = await askVirtualWaiter(clean, tenant)
      if (!reduceMotion) {
        const elapsed = Date.now() - startedAt
        const remaining = 240 - elapsed
        if (remaining > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, remaining)
          })
        }
      }
      setMessages((prev) => [...prev, reply])
    } finally {
      setLoading(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="waiter-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-waiter-title"
          onClick={onClose}
        >
          <motion.div
            key="waiter-modal-sheet"
            initial={{ opacity: 0, y: 44, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: 28,
              scale: 0.97,
              transition: { duration: 0.15, ease: [0.4, 0, 1, 1] },
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            className="w-full max-w-md h-[84dvh] sm:h-[640px] flex flex-col rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                  <Sparkles className="size-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="ai-waiter-title"
                    className="font-editorial text-lg font-semibold leading-tight truncate"
                  >
                    Mozo Virtual IA
                  </h2>
                  <p className="text-xs text-muted-foreground truncate">
                    Lee en vivo la carta de {tenant.name}
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                onClick={onClose}
                aria-label="Cerrar asistente"
                className="size-11 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70 transition-colors shrink-0"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            <div className="px-5 py-3 border-b border-border bg-background/70 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <motion.button
                    key={prompt}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                    disabled={loading}
                    onClick={() => sendQuery(prompt)}
                    className="min-h-10 rounded-full border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:border-primary hover:bg-primary-soft transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {prompt}
                  </motion.button>
                ))}
              </div>
            </div>

            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 space-y-4"
            >
              {messages.map((msg, msgIndex) => {
                const recs = (msg.recommendedItemIds ?? [])
                  .map((id) => tenant.menu.find((m) => m.id === id))
                  .filter((m): m is MenuItem => Boolean(m))

                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 10, scale: msg.role === 'user' ? 0.96 : 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 420,
                      damping: 32,
                      delay: msgIndex === 0 ? 0.04 : 0,
                    }}
                    className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2.5 min-w-0'}
                  >
                    <div
                      className={
                        msg.role === 'user'
                          ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-4 py-2.5 text-sm shadow-xs'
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
                        {recs.map((item, idx) => (
                          <motion.div
                            key={item.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.26,
                              delay: idx * 0.06,
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className="flex items-center gap-3 rounded-xl border border-border bg-background p-2.5 w-full min-w-0 shadow-2xs"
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
                            <motion.div
                              whileTap={{ scale: 0.96 }}
                              transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                              className="shrink-0"
                            >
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
                            </motion.div>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )
              })}

              <AnimatePresence>
                {loading && (
                  <motion.div
                    key="typing-indicator"
                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96, transition: { duration: 0.12 } }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    role="status"
                    aria-label="El mozo virtual está escribiendo"
                    className="inline-flex items-center gap-2.5 rounded-2xl rounded-bl-sm bg-subtle px-4 py-2.5 text-xs text-muted-foreground"
                  >
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      {[0, 1, 2].map((dotIdx) => (
                        <motion.span
                          key={dotIdx}
                          className="size-1.5 rounded-full bg-primary/75"
                          animate={
                            prefersReducedMotion
                              ? { opacity: 0.7 }
                              : { y: [0, -4, 0], opacity: [0.4, 1, 0.4] }
                          }
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                  duration: 0.65,
                                  repeat: Infinity,
                                  delay: dotIdx * 0.13,
                                  ease: 'easeInOut',
                                }
                          }
                        />
                      ))}
                    </span>
                    <span>Pensando la mejor combinación...</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <form
              className="p-4 border-t border-border bg-card flex items-center gap-2 shrink-0"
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
              <motion.div
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                className="shrink-0"
              >
                <Button
                  type="submit"
                  size="icon"
                  disabled={loading || !input.trim()}
                  aria-label="Enviar consulta"
                >
                  <Send className="size-4" />
                </Button>
              </motion.div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
