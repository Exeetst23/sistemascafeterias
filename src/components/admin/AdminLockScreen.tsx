import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { TenantLogo } from '@/components/TenantLogo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { TenantConfig } from '@/types/domain'

interface AdminLockScreenProps {
  tenant: TenantConfig
  onUnlocked: (token: string) => void
}

const MIN_PASSWORD_LENGTH = 6

function formatLockCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function AdminLockScreen({ tenant, onUnlocked }: AdminLockScreenProps) {
  const prefersReducedMotion = useReducedMotion()
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isShaking, setIsShaking] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(null)
  const [lockoutSeconds, setLockoutSeconds] = useState(0)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const shakeTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current)
      shakeTimerRef.current = null
    }
    setPassword('')
    setShowPassword(false)
    setIsSubmitting(false)
    setIsShaking(false)
    setErrorMessage(null)
    setAttemptsRemaining(null)
    setLockoutSeconds(0)
  }, [tenant.id])

  useEffect(() => {
    if (lockoutSeconds <= 0) return
    const timer = window.setInterval(() => {
      setLockoutSeconds((sec) => {
        if (sec <= 1) {
          setErrorMessage(null)
          setAttemptsRemaining(null)
          return 0
        }
        return sec - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockoutSeconds])

  const isLockedOut = lockoutSeconds > 0
  const trimmedPassword = password.trim()
  const canSubmit =
    trimmedPassword.length >= MIN_PASSWORD_LENGTH && !isSubmitting && !isLockedOut

  const triggerShake = useCallback(() => {
    setIsShaking(true)
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current)
    }
    shakeTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return
      setIsShaking(false)
      shakeTimerRef.current = null
    }, 420)
  }, [])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      const result = await realtimeStore.loginAdmin(tenant.id, trimmedPassword)
      if (!mountedRef.current) return

      if (result.ok && result.token) {
        setPassword('')
        onUnlocked(result.token)
        return
      }

      if (result.retryAfterSeconds && result.retryAfterSeconds > 0) {
        setLockoutSeconds(result.retryAfterSeconds)
        setAttemptsRemaining(0)
      } else if (typeof result.attemptsRemaining === 'number') {
        setAttemptsRemaining(result.attemptsRemaining)
      } else {
        setAttemptsRemaining(null)
      }

      setErrorMessage(result.error || 'Contraseña incorrecta. Probá de nuevo.')
      setPassword('')
      triggerShake()
      inputRef.current?.focus()
    } catch {
      if (!mountedRef.current) return
      setErrorMessage('Sin conexión con el servidor. Verificá tu señal e intentá de nuevo.')
      triggerShake()
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false)
      }
    }
  }

  return (
    <div
      data-testid="admin-lock-screen"
      className="min-h-dvh bg-background paper-grain text-foreground flex flex-col items-center justify-center px-4 py-8"
    >
      <motion.main
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[408px] rounded-2xl border border-border bg-card/95 backdrop-blur-xs shadow-sm px-6 py-7 sm:px-8 sm:py-8 space-y-6"
      >
        <header className="flex flex-col items-center text-center space-y-3">
          <div className="relative">
            <TenantLogo tenant={tenant} size="lg" className="shadow-xs" />
            <span
              className="absolute -bottom-1 -right-1 size-6 rounded-full bg-primary text-primary-foreground border-2 border-card flex items-center justify-center shadow-xs"
              aria-hidden="true"
            >
              <Lock className="size-3" />
            </span>
          </div>

          <div className="space-y-1">
            <h1 className="font-editorial text-2xl font-semibold tracking-tight text-foreground leading-tight">
              {tenant.name}
            </h1>
            <p className="text-sm text-muted-foreground leading-snug">
              Panel de Gestión · Ingresá tu contraseña
            </p>
          </div>
        </header>

        <motion.form
          onSubmit={(e) => void handleSubmit(e)}
          animate={
            isShaking && !prefersReducedMotion
              ? { x: [0, -9, 9, -7, 7, -3, 3, 0] }
              : { x: 0 }
          }
          transition={{ duration: 0.38, ease: 'easeInOut' }}
          className="space-y-4"
          noValidate
        >
          <div className="space-y-1.5">
            <label
              htmlFor="admin-password-input"
              className="text-xs font-semibold text-foreground flex items-center gap-1.5"
            >
              <KeyRound className="size-3.5 text-secondary" />
              Contraseña de gestión
            </label>

            <div className="relative">
              <input
                ref={inputRef}
                id="admin-password-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                data-testid="admin-password-input"
                autoComplete="current-password"
                autoFocus
                disabled={isSubmitting || isLockedOut}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (errorMessage) setErrorMessage(null)
                }}
                placeholder="••••••••"
                aria-invalid={Boolean(errorMessage || isLockedOut)}
                className={cn(
                  'flex h-12 w-full rounded-xl border bg-background/85 pl-3.5 pr-12 text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-50',
                  errorMessage || isLockedOut
                    ? 'border-status-bill focus-visible:ring-status-bill'
                    : 'border-border'
                )}
              />

              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={isSubmitting || isLockedOut}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-1 top-1/2 -translate-y-1/2 size-10 rounded-lg text-muted-foreground hover:text-foreground hover:bg-subtle/75 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <p className="text-[11px] text-muted-foreground">
              Mínimo {MIN_PASSWORD_LENGTH} caracteres · Sesión encriptada por 12 horas
            </p>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {isLockedOut ? (
              <motion.div
                key="admin-locked"
                data-testid="admin-lockout-alert"
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="rounded-xl border border-status-bill/45 bg-bill-soft px-3.5 py-3 text-xs font-semibold text-status-bill flex items-start gap-2.5"
              >
                <ShieldAlert className="size-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p>Acceso bloqueado temporalmente por seguridad.</p>
                  <p className="font-medium tabular-nums">
                    Volvé a intentarlo en {formatLockCountdown(lockoutSeconds)}.
                  </p>
                </div>
              </motion.div>
            ) : errorMessage ? (
              <motion.div
                key="admin-error"
                data-testid="admin-login-error"
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="rounded-xl border border-status-bill/40 bg-bill-soft px-3.5 py-2.5 text-xs text-status-bill space-y-1"
              >
                <p className="font-semibold">{errorMessage}</p>
                {attemptsRemaining !== null && attemptsRemaining > 0 && (
                  <p className="font-medium text-status-bill/90">
                    Te {attemptsRemaining === 1 ? 'queda 1 intento' : `quedan ${attemptsRemaining} intentos`} antes del bloqueo de 15 minutos.
                  </p>
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>

          <Button
            type="submit"
            size="lg"
            data-testid="admin-login-submit"
            disabled={!canSubmit}
            className="w-full"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Verificando acceso…
              </>
            ) : (
              <>
                <Lock className="size-4" />
                Ingresar a Gestión
              </>
            )}
          </Button>
        </motion.form>

        <div className="border-t border-border/80 pt-4 text-center">
          <Link
            to={`/${tenant.id}`}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            Volver a la carta digital
          </Link>
        </div>
      </motion.main>
    </div>
  )
}
