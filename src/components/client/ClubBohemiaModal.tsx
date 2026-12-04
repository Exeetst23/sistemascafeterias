import { useEffect, useState } from 'react'
import confetti from 'canvas-confetti'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, Coffee, Copy, Gift, Sparkles, X } from 'lucide-react'
import { TenantLogo } from '@/components/TenantLogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ClubMember, TenantConfig } from '@/types/domain'

interface ClubBohemiaModalProps {
  open: boolean
  tenant: TenantConfig
  member: ClubMember | null
  onClose: () => void
  onJoin: (name: string, whatsapp: string) => void
}

const BOHEMIA_CONFETTI_COLORS = ['#1C4A3B', '#C8922A', '#9A7B5C', '#FAF7F2']

function launchWelcomeConfetti() {
  if (typeof window === 'undefined') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  try {
    void confetti({
      particleCount: 54,
      spread: 68,
      startVelocity: 32,
      gravity: 0.95,
      scalar: 0.9,
      ticks: 165,
      origin: { x: 0.5, y: 0.6 },
      colors: BOHEMIA_CONFETTI_COLORS,
      disableForReducedMotion: true,
      zIndex: 70,
    })
  } catch {
    // Ignorar en entornos sin canvas 2D disponible
  }
}

export function ClubBohemiaModal({
  open,
  tenant,
  member,
  onClose,
  onJoin,
}: ClubBohemiaModalProps) {
  const prefersReducedMotion = useReducedMotion()
  const [name, setName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) {
      setError('Escribí tu nombre para activar la tarjeta.')
      return
    }
    if (whatsapp.replace(/\D/g, '').length < 8) {
      setError('Ingresá un número de WhatsApp válido (con código de área).')
      return
    }
    setError('')
    onJoin(name.trim(), whatsapp.trim())
    launchWelcomeConfetti()
  }

  const handleCopyCoupon = () => {
    navigator.clipboard?.writeText(tenant.club.welcomeCouponCode).catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const required = tenant.club.pointsRequired
  const currentPts = member?.points ?? 0
  const progressPct = Math.min(100, Math.round((currentPts / required) * 100))
  const remainingPts = Math.max(0, required - currentPts)
  const totalStamps = 5
  const filledStamps = Math.min(totalStamps, Math.floor((currentPts / required) * totalStamps))

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="club-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/50 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="club-modal-title"
          onClick={onClose}
        >
          <motion.div
            key="club-modal-sheet"
            initial={{ opacity: 0, y: 44, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: 28,
              scale: 0.97,
              transition: { duration: 0.16, ease: [0.4, 0, 1, 1] },
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto overflow-x-hidden rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <h2 id="club-modal-title" className="font-editorial text-xl font-semibold">
                  {tenant.club.name}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Sumá puntos en cada visita y canjeá café o pastelería
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                onClick={onClose}
                aria-label="Cerrar club"
                className="size-9 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70 transition-colors"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            <div className="p-5">
              <AnimatePresence mode="wait" initial={false}>
                {!member ? (
                  <motion.form
                    key="club-join-form"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8, transition: { duration: 0.14 } }}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    onSubmit={handleSubmit}
                    className="space-y-4"
                  >
                    <div className="rounded-xl bg-primary-soft border border-primary/15 p-4 space-y-1.5">
                      <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                        <Gift className="size-4" />
                        Regalo inmediato al sumarte
                      </p>
                      <p className="text-xs text-foreground leading-relaxed">
                        Activás tus primeros <strong>{tenant.club.pointsPerOrder} puntos</strong> y un cupón de{' '}
                        <strong>{tenant.club.welcomeCouponBenefit}</strong> en 10 segundos.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="club-name" className="text-xs font-semibold text-foreground">
                        Tu nombre
                      </label>
                      <Input
                        id="club-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ej: Martina Gómez"
                        autoComplete="name"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="club-wa" className="text-xs font-semibold text-foreground">
                        Tu WhatsApp
                      </label>
                      <Input
                        id="club-wa"
                        type="tel"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        placeholder="Ej: 3482 554120"
                        autoComplete="tel"
                      />
                    </div>

                    <AnimatePresence>
                      {error && (
                        <motion.p
                          key="club-form-error"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          className="text-xs font-medium text-destructive"
                          role="alert"
                        >
                          {error}
                        </motion.p>
                      )}
                    </AnimatePresence>

                    <motion.div
                      whileTap={{ scale: 0.96 }}
                      transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    >
                      <Button type="submit" size="lg" className="w-full">
                        Activar mi tarjeta {tenant.club.name}
                      </Button>
                    </motion.div>
                  </motion.form>
                ) : (
                  <motion.div
                    key="club-vip-card-view"
                    initial={{ opacity: 0, y: 12, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, transition: { duration: 0.14 } }}
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                    className="space-y-4"
                  >
                    {/* Tarjeta Digital VIP estilo Apple Wallet */}
                    <div
                      className="relative overflow-hidden rounded-2xl text-primary-foreground p-5 border border-accent/40 ring-1 ring-inset ring-white/20 shadow-xl"
                      style={{
                        background:
                          'linear-gradient(135deg, color-mix(in oklab, var(--brand-primary) 86%, black 14%) 0%, var(--brand-primary) 52%, color-mix(in oklab, var(--brand-primary) 84%, var(--brand-accent) 16%) 100%)',
                        boxShadow:
                          '0 20px 38px -14px color-mix(in oklab, var(--brand-primary) 52%, black 22%), inset 0 1px 0 rgba(255, 255, 255, 0.24)',
                      }}
                    >
                      {/* Profundidad radial y textura sutil de tarjeta física */}
                      <div
                        className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full opacity-25 blur-xl"
                        style={{ background: 'var(--brand-accent)' }}
                        aria-hidden="true"
                      />
                      <div
                        className="pointer-events-none absolute -left-12 -bottom-14 size-40 rounded-full opacity-20 blur-xl"
                        style={{ background: 'var(--brand-secondary)' }}
                        aria-hidden="true"
                      />
                      <div
                        className="pointer-events-none absolute inset-[1px] rounded-[15px] border border-white/12"
                        aria-hidden="true"
                      />

                      {/* Destello metálico diagonal continuo */}
                      {prefersReducedMotion ? (
                        <div
                          className="pointer-events-none absolute inset-0 opacity-20"
                          style={{
                            background:
                              'linear-gradient(120deg, transparent 20%, rgba(255,255,255,0.22) 50%, transparent 80%)',
                          }}
                          aria-hidden="true"
                        />
                      ) : (
                        <motion.div
                          aria-hidden="true"
                          initial={{ x: '-160%', skewX: -24 }}
                          animate={{ x: '260%', skewX: -24 }}
                          transition={{
                            duration: 1.7,
                            repeat: Infinity,
                            repeatDelay: 2.6,
                            ease: [0.25, 0.1, 0.25, 1],
                          }}
                          className="pointer-events-none absolute inset-y-0 left-0 w-1/2"
                          style={{
                            background:
                              'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.06) 30%, rgba(255,255,255,0.26) 50%, rgba(255,255,255,0.06) 70%, transparent 100%)',
                          }}
                        />
                      )}

                      <div className="relative z-10 space-y-5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TenantLogo
                              tenant={tenant}
                              size="sm"
                              className="border-white/35 shadow-xs"
                            />
                            <div className="min-w-0">
                              <p className="font-editorial text-base font-semibold leading-tight truncate">
                                {tenant.club.name}
                              </p>
                              <p className="text-[11px] opacity-80 flex items-center gap-1.5">
                                <span
                                  className="size-1.5 rounded-full bg-accent inline-block shrink-0"
                                  aria-hidden="true"
                                />
                                Tarjeta digital de socia/o
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-accent text-accent-foreground px-3 py-1 text-xs font-bold tabular-nums shadow-xs ring-1 ring-white/25">
                            {currentPts} pts
                          </span>
                        </div>

                        <div className="flex items-end justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[11px] opacity-75">Titular</p>
                            <p className="font-editorial text-xl font-semibold tracking-tight truncate">
                              {member.name}
                            </p>
                            <p className="text-xs opacity-80 tabular-nums">{member.whatsapp}</p>
                          </div>
                          <span className="shrink-0 rounded-md border border-white/20 bg-white/10 backdrop-blur-xs px-2 py-0.5 text-[11px] font-medium text-primary-foreground/90">
                            Pase VIP
                          </span>
                        </div>

                        <div className="space-y-2.5 pt-1 border-t border-white/15">
                          <div className="flex items-center justify-between text-xs">
                            <span className="opacity-85">Progreso hacia tu premio</span>
                            <span className="font-semibold tabular-nums">
                              {currentPts} / {required} pts
                            </span>
                          </div>

                          <div className="grid grid-cols-5 gap-2">
                            {Array.from({ length: totalStamps }).map((_, idx) => {
                              const active = idx < filledStamps
                              return (
                                <motion.div
                                  key={idx}
                                  initial={{ opacity: 0, scale: 0.72 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  transition={{
                                    type: 'spring',
                                    stiffness: 460,
                                    damping: 24,
                                    delay: 0.1 + idx * 0.06,
                                  }}
                                  className={`h-9 rounded-lg flex items-center justify-center border transition-colors ${
                                    active
                                      ? 'bg-accent text-accent-foreground border-accent shadow-xs'
                                      : 'bg-white/10 text-primary-foreground/45 border-white/20'
                                  }`}
                                >
                                  <Coffee className="size-4" />
                                </motion.div>
                              )
                            })}
                          </div>

                          <div className="h-2 w-full rounded-full bg-black/20 ring-1 ring-inset ring-white/12 overflow-hidden">
                            <motion.div
                              className="h-full rounded-full bg-accent"
                              initial={{ width: '0%' }}
                              animate={{ width: `${progressPct}%` }}
                              transition={{
                                duration: 0.7,
                                delay: 0.18,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                            />
                          </div>

                          <p className="text-xs opacity-90">
                            {remainingPts === 0
                              ? `¡Listo! Ya podés canjear tu ${tenant.club.rewardTitle}.`
                              : `Te faltan ${remainingPts} pts para tu ${tenant.club.rewardTitle}.`}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Cupón de bienvenida */}
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.12, duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-xl border border-dashed border-secondary/60 bg-background p-4 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-primary flex items-center gap-1">
                          <Sparkles className="size-3.5 shrink-0" />
                          Cupón de bienvenida activo
                        </p>
                        <p className="text-sm font-bold text-foreground tracking-wide">
                          {tenant.club.welcomeCouponCode}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {tenant.club.welcomeCouponBenefit}
                        </p>
                      </div>
                      <motion.div
                        whileTap={{ scale: 0.96 }}
                        transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                        className="shrink-0"
                      >
                        <Button variant="outline" size="sm" onClick={handleCopyCoupon}>
                          {copied ? (
                            <>
                              <Check className="size-3.5 text-status-free" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="size-3.5" />
                              Copiar
                            </>
                          )}
                        </Button>
                      </motion.div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
