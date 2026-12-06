import { useEffect, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  Coffee,
  Copy,
  Gift,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { TenantLogo } from '@/components/TenantLogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { getMaxRewardPoints } from '@/config/tenants'
import { formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { ClubMember, ClubReward, ClubSession, TenantConfig } from '@/types/domain'

interface ClubBohemiaModalProps {
  open: boolean
  tenant: TenantConfig
  tableNumber: number
  member: ClubMember | null
  onClose: () => void
  onAuthenticated: (session: ClubSession) => void
  onMemberUpdated: (member: ClubMember) => void
  onLogout: () => void
  onRewardRedeemed?: (rewardTitle: string) => void
}

const BOHEMIA_CONFETTI_COLORS = ['#1C4A3B', '#C8922A', '#9A7B5C', '#FAF7F2']
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function launchBohemiaConfetti(particleCount = 54) {
  if (typeof window === 'undefined') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  try {
    void confetti({
      particleCount,
      spread: particleCount >= 45 ? 68 : 54,
      startVelocity: particleCount >= 45 ? 32 : 26,
      gravity: 0.95,
      scalar: particleCount >= 45 ? 0.9 : 0.82,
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
  tableNumber,
  member,
  onClose,
  onAuthenticated,
  onMemberUpdated,
  onLogout,
  onRewardRedeemed,
}: ClubBohemiaModalProps) {
  const prefersReducedMotion = useReducedMotion()

  // Estado del flujo 2FA (Step 1: request -> Step 2: verify)
  const [step, setStep] = useState<'request' | 'verify'>('request')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [demoCode, setDemoCode] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [resending, setResending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState('')
  const [infoMessage, setInfoMessage] = useState('')

  // Estado de vista VIP (cupón y canje de premios)
  const [copied, setCopied] = useState(false)
  const [redeemingRewardId, setRedeemingRewardId] = useState<string | null>(null)
  const [redeemSuccess, setRedeemSuccess] = useState<{
    rewardTitle: string
    pointsCost: number
  } | null>(null)
  const [redeemError, setRedeemError] = useState('')

  const otpInputRef = useRef<HTMLInputElement>(null)
  const prevMemberRef = useRef<ClubMember | null>(member)
  const redeemingLockRef = useRef(false)

  // Cerrar con Escape
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  // Si el usuario cierra sesión, reiniciar estado del flujo 2FA
  useEffect(() => {
    if (prevMemberRef.current && !member) {
      setStep('request')
      setOtpCode('')
      setDemoCode(null)
      setError('')
      setInfoMessage('')
      setRedeemSuccess(null)
      setRedeemError('')
    }
    prevMemberRef.current = member
  }, [member])

  // Limpiar avisos transitorios al cerrar el modal
  useEffect(() => {
    if (!open) {
      setRedeemSuccess(null)
      setRedeemError('')
      setInfoMessage('')
    }
  }, [open])

  // Enfocar el campo de código al pasar al paso 2
  useEffect(() => {
    if (open && !member && step === 'verify') {
      const timer = window.setTimeout(() => {
        otpInputRef.current?.focus()
      }, 120)
      return () => window.clearTimeout(timer)
    }
  }, [open, member, step])

  const normalizedEmail = email.trim().toLowerCase()

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return

    const cleanName = name.trim()
    if (cleanName.length < 2) {
      setError('Escribí tu nombre para activar la tarjeta.')
      return
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setError('Ingresá un correo electrónico válido.')
      return
    }

    setError('')
    setInfoMessage('')
    setSending(true)

    try {
      const result = await realtimeStore.sendClubOtp(tenant.id, {
        name: cleanName,
        email: normalizedEmail,
        whatsapp: whatsapp.trim() || undefined,
      })

      if (!result.ok) {
        setError(result.error || 'No pudimos enviar el código. Intentá nuevamente.')
        return
      }

      setDemoCode(!result.sent && result.demoCode ? result.demoCode : null)
      setOtpCode('')
      setStep('verify')
    } catch {
      setError('Error de conexión al enviar el código. Intentá de nuevo.')
    } finally {
      setSending(false)
    }
  }

  const handleResendOtp = async () => {
    if (resending || verifying) return
    setError('')
    setInfoMessage('')
    setResending(true)

    try {
      const result = await realtimeStore.sendClubOtp(tenant.id, {
        name: name.trim(),
        email: normalizedEmail,
        whatsapp: whatsapp.trim() || undefined,
      })

      if (!result.ok) {
        setError(result.error || 'No pudimos reenviar el código.')
        return
      }

      setDemoCode(!result.sent && result.demoCode ? result.demoCode : null)
      setOtpCode('')
      setInfoMessage('Enviamos un código nuevo a tu correo.')
    } catch {
      setError('Error de conexión al reenviar el código.')
    } finally {
      setResending(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (verifying) return

    const cleanCode = otpCode.replace(/\D/g, '')
    if (cleanCode.length !== 6) {
      setError('Ingresá el código completo de 6 dígitos.')
      return
    }

    setError('')
    setInfoMessage('')
    setVerifying(true)

    try {
      const result = await realtimeStore.verifyClubOtp(tenant.id, normalizedEmail, cleanCode)

      if (!result.ok || !result.member || !result.sessionToken) {
        setError(result.error || 'El código ingresado es incorrecto o venció.')
        return
      }

      launchBohemiaConfetti(54)
      onAuthenticated({
        member: result.member,
        sessionToken: result.sessionToken,
      })
    } catch {
      setError('No pudimos verificar el código. Intentá nuevamente.')
    } finally {
      setVerifying(false)
    }
  }

  const handleCopyCoupon = () => {
    const codeToCopy = member?.coupon || tenant.club.welcomeCouponCode
    navigator.clipboard?.writeText(codeToCopy).catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const handleRedeemReward = async (reward: ClubReward) => {
    if (!member || redeemingLockRef.current || redeemingRewardId) return
    if (member.points < reward.pointsCost) return

    redeemingLockRef.current = true
    setRedeemError('')
    setRedeemSuccess(null)
    setRedeemingRewardId(reward.id)

    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? `rdm_${crypto.randomUUID().slice(0, 14)}`
        : `rdm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

    try {
      const res = await realtimeStore.redeemClubReward(
        tenant.id,
        reward.id,
        tableNumber,
        idempotencyKey
      )
      if (!res.ok || !res.member) {
        setRedeemError(res.error || 'No se pudo completar el canje. Intentá de nuevo.')
        return
      }

      onMemberUpdated(res.member)
      launchBohemiaConfetti(34)
      setRedeemSuccess({
        rewardTitle: reward.title,
        pointsCost: reward.pointsCost,
      })
      onRewardRedeemed?.(reward.title)
    } catch {
      setRedeemError('Error de conexión al procesar el canje. Tus puntos siguen intactos.')
    } finally {
      redeemingLockRef.current = false
      setRedeemingRewardId(null)
    }
  }

  const loyalty = tenant.loyaltyConfig
  const rewards = Array.isArray(loyalty?.rewards) ? loyalty.rewards : []
  const sortedRewards = [...rewards].sort((a, b) => a.pointsCost - b.pointsCost)
  const required = Math.max(1, getMaxRewardPoints(tenant))
  const currentPts = member?.points ?? 0
  const nextReward = sortedRewards.find((r) => r.pointsCost > currentPts) ?? null
  const hasRewards = sortedRewards.length > 0
  const activeGoal = Math.max(1, nextReward ? nextReward.pointsCost : required)
  const progressPct = hasRewards
    ? Math.min(100, Math.max(0, Math.round((currentPts / activeGoal) * 100)))
    : Math.min(100, Math.max(0, Math.round((currentPts / required) * 100)))
  const remainingPts = Math.max(0, activeGoal - currentPts)
  const totalStamps = 5
  const filledStamps = Math.min(
    totalStamps,
    Math.max(0, Math.floor((currentPts / activeGoal) * totalStamps))
  )
  const arsPerPointLabel = formatARS(Math.max(1, loyalty?.arsPerPoint ?? 1000))
  const welcomeBonusPoints = Math.max(0, loyalty?.welcomeBonusPoints ?? 0)
  const couponCode = member?.coupon || tenant.club.welcomeCouponCode
  const viewKey = member ? 'vip' : step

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
            className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle móvil */}
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            {/* Encabezado fijo del sheet */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border shrink-0">
              <div className="min-w-0">
                <h2
                  id="club-modal-title"
                  className="font-editorial text-xl font-semibold leading-tight truncate"
                >
                  {tenant.club.name}
                </h2>
                <p className="text-xs text-muted-foreground truncate">
                  {member
                    ? `Sumás 1 pt cada ${arsPerPointLabel} y canjeás directo a tu mesa`
                    : 'Verificá tu email para sumar puntos y canjear premios'}
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                onClick={onClose}
                aria-label="Cerrar club"
                className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer hover:bg-border/70 transition-colors"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            {/* Cuerpo scrollable */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-5 pb-safe">
              <AnimatePresence mode="wait" initial={false}>
                {viewKey === 'request' && (
                  <motion.form
                    key="club-step-request"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10, transition: { duration: 0.14 } }}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    onSubmit={handleRequestOtp}
                    noValidate
                    className="space-y-4"
                  >
                    <div className="rounded-xl bg-primary-soft border border-primary/15 p-4 space-y-1.5">
                      <p className="text-sm font-semibold text-primary flex items-center gap-1.5">
                        <Gift className="size-4 shrink-0" />
                        Regalo inmediato y puntos automáticos
                      </p>
                      <p className="text-xs text-foreground leading-relaxed">
                        Activás tus primeros{' '}
                        <strong>{welcomeBonusPoints} puntos de bienvenida</strong>, un cupón
                        de <strong>{tenant.club.welcomeCouponBenefit}</strong> y sumás{' '}
                        <strong>1 punto cada {arsPerPointLabel}</strong> en cada pedido.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="club-name" className="text-xs font-semibold text-foreground">
                        Nombre
                      </label>
                      <Input
                        id="club-name"
                        required
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value)
                          if (error) setError('')
                        }}
                        placeholder="Ej: Martina Gómez"
                        autoComplete="name"
                        disabled={sending}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="club-email" className="text-xs font-semibold text-foreground">
                        Email
                      </label>
                      <Input
                        id="club-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value)
                          if (error) setError('')
                        }}
                        placeholder="Ej: martina@gmail.com"
                        autoComplete="email"
                        disabled={sending}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="club-wa" className="text-xs font-semibold text-foreground">
                        WhatsApp{' '}
                        <span className="font-normal text-muted-foreground">(opcional)</span>
                      </label>
                      <Input
                        id="club-wa"
                        type="tel"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        placeholder="Ej: 3482 554120"
                        autoComplete="tel"
                        disabled={sending}
                      />
                    </div>

                    <AnimatePresence>
                      {error && (
                        <motion.p
                          key="club-request-error"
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

                    <Button type="submit" size="lg" className="w-full" disabled={sending}>
                      {sending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Enviando código...
                        </>
                      ) : (
                        <>
                          <Mail className="size-4" />
                          Enviar código por email
                        </>
                      )}
                    </Button>

                    {hasRewards && (
                      <section
                        data-testid="club-rewards-preview"
                        aria-label="Premios canjeables del Club"
                        className="rounded-xl border border-border bg-subtle/40 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-editorial text-sm font-semibold text-foreground">
                            Premios disponibles
                          </h3>
                          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                            1 pt = {arsPerPointLabel}
                          </span>
                        </div>
                        <ul className="space-y-2">
                          {sortedRewards.map((reward) => (
                            <li
                              key={reward.id}
                              className="flex items-start justify-between gap-2.5 rounded-lg border border-border/70 bg-card px-3 py-2"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-xs font-semibold text-foreground leading-snug">
                                  {reward.title}
                                </p>
                                {reward.description && (
                                  <p className="text-[11px] text-muted-foreground leading-snug">
                                    {reward.description}
                                  </p>
                                )}
                              </div>
                              <span className="shrink-0 rounded-full bg-accent-soft text-foreground border border-accent/40 px-2 py-0.5 text-[11px] font-bold tabular-nums">
                                {reward.pointsCost} pts
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </motion.form>
                )}

                {viewKey === 'verify' && (
                  <motion.form
                    key="club-step-verify"
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18, transition: { duration: 0.14 } }}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    onSubmit={handleVerifyOtp}
                    noValidate
                    className="space-y-4"
                  >
                    <div className="rounded-xl bg-primary-soft border border-primary/15 p-4 flex items-start gap-3">
                      <span className="size-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                        <ShieldCheck className="size-4" />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Verificación en 2 pasos
                        </p>
                        <p className="text-xs text-muted-foreground leading-relaxed break-words">
                          Enviamos un código de 6 dígitos a{' '}
                          <strong className="text-foreground font-semibold break-all">
                            {normalizedEmail}
                          </strong>
                        </p>
                      </div>
                    </div>

                    {demoCode && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-xl border border-accent/60 bg-accent-soft px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <p className="text-xs text-foreground leading-snug">
                          Modo Demo sin SMTP: tu código es{' '}
                          <strong className="font-bold tabular-nums tracking-wider">
                            {demoCode}
                          </strong>
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setOtpCode(demoCode)
                            setError('')
                            otpInputRef.current?.focus()
                          }}
                          className="min-h-11 bg-card/90 border-accent/50 text-xs shrink-0"
                        >
                          Completar código
                        </Button>
                      </motion.div>
                    )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="club-otp"
                        className="text-xs font-semibold text-foreground block text-center"
                      >
                        Código de verificación (6 dígitos)
                      </label>
                      <Input
                        ref={otpInputRef}
                        id="club-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
                          setOtpCode(digits)
                          if (error) setError('')
                        }}
                        placeholder="000000"
                        disabled={verifying}
                        className="h-13 text-center text-2xl font-bold tracking-[0.35em] tabular-nums pl-[calc(0.875rem+0.35em)]"
                      />
                    </div>

                    <AnimatePresence>
                      {infoMessage && !error && (
                        <motion.p
                          key="club-verify-info"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          className="text-xs font-medium text-primary text-center"
                          role="status"
                        >
                          {infoMessage}
                        </motion.p>
                      )}
                      {error && (
                        <motion.p
                          key="club-verify-error"
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          className="text-xs font-medium text-destructive text-center"
                          role="alert"
                        >
                          {error}
                        </motion.p>
                      )}
                    </AnimatePresence>

                    <Button
                      type="submit"
                      size="lg"
                      className="w-full"
                      disabled={verifying || otpCode.length !== 6}
                    >
                      {verifying ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Verificando...
                        </>
                      ) : (
                        'Verificar código'
                      )}
                    </Button>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStep('request')
                          setOtpCode('')
                          setDemoCode(null)
                          setError('')
                          setInfoMessage('')
                        }}
                        disabled={verifying || resending}
                        className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <ArrowLeft className="size-3.5" />
                        Cambiar email
                      </button>

                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={verifying || resending}
                        className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs font-semibold text-primary hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`size-3.5 ${resending ? 'animate-spin' : ''}`} />
                        {resending ? 'Reenviando...' : 'Reenviar código'}
                      </button>
                    </div>
                  </motion.form>
                )}

                {viewKey === 'vip' && member && (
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
                              <p className="text-[11px] opacity-85 flex items-center gap-1.5">
                                <span
                                  className="size-1.5 rounded-full bg-accent inline-block shrink-0"
                                  aria-hidden="true"
                                />
                                {member.verified
                                  ? 'Cuenta verificada · Socia/o'
                                  : 'Tarjeta digital de socia/o'}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-accent text-accent-foreground px-3 py-1 text-xs font-bold tabular-nums shadow-xs ring-1 ring-white/25">
                            {currentPts} pts
                          </span>
                        </div>

                        <div className="flex items-end justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[11px] opacity-75">Titular</p>
                            <p className="font-editorial text-xl font-semibold tracking-tight truncate">
                              {member.name}
                            </p>
                            {member.email && (
                              <p className="text-xs opacity-90 flex items-center gap-1 min-w-0">
                                {member.verified && (
                                  <BadgeCheck className="size-3.5 text-accent shrink-0" />
                                )}
                                <span className="truncate">{member.email}</span>
                              </p>
                            )}
                            {member.whatsapp && (
                              <p className="text-[11px] opacity-75 tabular-nums truncate">
                                {member.whatsapp}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 rounded-md border border-white/20 bg-white/10 backdrop-blur-xs px-2 py-0.5 text-[11px] font-medium text-primary-foreground/90">
                            Pase VIP
                          </span>
                        </div>

                        <div className="space-y-2.5 pt-1 border-t border-white/15">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="opacity-85 truncate">
                              {!hasRewards
                                ? 'Sumá puntos con cada compra'
                                : nextReward
                                  ? `Próximo premio (${nextReward.pointsCost} pts)`
                                  : 'Nivel máximo desbloqueado'}
                            </span>
                            <span className="font-semibold tabular-nums shrink-0">
                              {currentPts} / {activeGoal} pts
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
                            {!hasRewards
                              ? `Sumás 1 pt cada ${arsPerPointLabel} para futuros premios.`
                              : remainingPts === 0
                                ? `¡Alcanzaste los ${required} pts! Podés canjear cualquier premio abajo.`
                                : `Te faltan ${remainingPts} pts para desbloquear ${nextReward ? nextReward.title : `los ${required} pts`}.`}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Cupón de bienvenida */}
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1, duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-xl border border-dashed border-secondary/60 bg-background p-4 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-primary flex items-center gap-1">
                          <Sparkles className="size-3.5 shrink-0" />
                          Cupón de bienvenida activo
                        </p>
                        <p className="text-sm font-bold text-foreground tracking-wide">
                          {couponCode}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {tenant.club.welcomeCouponBenefit}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleCopyCoupon}
                        className="min-h-11 shrink-0"
                      >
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

                    {/* Premios canjeables */}
                    {hasRewards ? (
                      <motion.section
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.16, duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                        aria-label="Premios canjeables"
                        className="space-y-2.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="font-editorial text-base font-semibold text-foreground">
                            Premios canjeables
                          </h3>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            Entrega en Mesa {tableNumber}
                          </span>
                        </div>

                        <AnimatePresence>
                          {redeemSuccess && (
                            <motion.div
                              key="redeem-success-notice"
                              initial={{ opacity: 0, y: -6, scale: 0.98 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: -6 }}
                              role="status"
                              className="rounded-xl border border-status-free/35 bg-free-soft p-3 flex items-start gap-2.5"
                            >
                              <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-xs font-semibold text-foreground">
                                  ¡Canje enviado a barra para la Mesa {tableNumber}!
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  {redeemSuccess.rewardTitle} (−{redeemSuccess.pointsCost} pts)
                                </p>
                              </div>
                            </motion.div>
                          )}

                          {redeemError && (
                            <motion.p
                              key="redeem-error-notice"
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              role="alert"
                              className="rounded-xl border border-destructive/30 bg-bill-soft px-3 py-2 text-xs font-medium text-destructive"
                            >
                              {redeemError}
                            </motion.p>
                          )}
                        </AnimatePresence>

                        <div className="space-y-2.5">
                          {sortedRewards.map((reward) => {
                            const canRedeem = currentPts >= reward.pointsCost
                            const missingPts = Math.max(0, reward.pointsCost - currentPts)
                            const isRedeeming = redeemingRewardId === reward.id

                            return (
                              <div
                                key={reward.id}
                                className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                                  canRedeem
                                    ? 'border-primary/25 bg-background'
                                    : 'border-border bg-subtle/40'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="text-sm font-semibold text-foreground leading-snug">
                                      {reward.title}
                                    </p>
                                    {reward.description && (
                                      <p className="text-xs text-muted-foreground leading-relaxed">
                                        {reward.description}
                                      </p>
                                    )}
                                  </div>
                                  <span
                                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                                      canRedeem
                                        ? 'bg-accent text-accent-foreground'
                                        : 'bg-subtle text-muted-foreground border border-border'
                                    }`}
                                  >
                                    {reward.pointsCost} pts
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  <span className="text-[11px] text-muted-foreground tabular-nums">
                                    {canRedeem
                                      ? 'Disponible para canjear'
                                      : `${currentPts} / ${reward.pointsCost} pts`}
                                  </span>

                                  <Button
                                    type="button"
                                    size="sm"
                                    data-testid={`redeem-reward-${reward.id}`}
                                    variant={canRedeem ? 'default' : 'subtle'}
                                    disabled={!canRedeem || redeemingRewardId !== null}
                                    onClick={() => handleRedeemReward(reward)}
                                    className="min-h-11 px-3.5 text-xs shrink-0"
                                  >
                                    {isRedeeming ? (
                                      <>
                                        <Loader2 className="size-3.5 animate-spin" />
                                        Canjeando...
                                      </>
                                    ) : canRedeem ? (
                                      <>
                                        <Gift className="size-3.5" />
                                        Canjear
                                      </>
                                    ) : (
                                      `Te faltan ${missingPts} pts`
                                    )}
                                  </Button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </motion.section>
                    ) : (
                      <div className="rounded-xl border border-border bg-subtle/40 px-4 py-3 text-center text-xs text-muted-foreground">
                        Todavía no hay premios publicados. Seguí sumando puntos en cada visita.
                      </div>
                    )}

                    {/* Cerrar sesión discreto */}
                    <div className="pt-2 border-t border-border/70 flex justify-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onLogout}
                        className="min-h-11 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-bill-soft/60"
                      >
                        <LogOut className="size-3.5" />
                        Cerrar sesión
                      </Button>
                    </div>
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
