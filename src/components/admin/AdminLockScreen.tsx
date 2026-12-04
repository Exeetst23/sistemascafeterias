import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Delete, Loader2, Lock, ShieldAlert } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { TenantLogo } from '@/components/TenantLogo'
import { cn } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { TenantConfig } from '@/types/domain'

interface AdminLockScreenProps {
  tenant: TenantConfig
  onUnlocked: (pin: string) => void
}

const PIN_LENGTH = 4
const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

const DOT_SPRING = { type: 'spring' as const, stiffness: 560, damping: 24 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 28, mass: 0.65 }

function formatLockCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function AdminLockScreen({ tenant, onUnlocked }: AdminLockScreenProps) {
  const prefersReducedMotion = useReducedMotion()
  const [pin, setPin] = useState('')
  const [isVerifying, setIsVerifying] = useState(false)
  const [isShaking, setIsShaking] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [lockoutSeconds, setLockoutSeconds] = useState(0)
  const [pressedKey, setPressedKey] = useState<string | null>(null)

  const pinRef = useRef('')
  const verifyingRef = useRef(false)
  const resetTimerRef = useRef<number | null>(null)
  const keyFlashTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current)
      }
      if (keyFlashTimerRef.current !== null) {
        window.clearTimeout(keyFlashTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
    pinRef.current = ''
    verifyingRef.current = false
    setPin('')
    setIsVerifying(false)
    setIsShaking(false)
    setErrorMessage(null)
    setLockoutSeconds(0)
  }, [tenant.id])

  useEffect(() => {
    if (lockoutSeconds <= 0) return
    const timer = window.setInterval(() => {
      setLockoutSeconds((sec) => {
        if (sec <= 1) {
          setErrorMessage(null)
          return 0
        }
        return sec - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockoutSeconds])

  const isLockedOut = lockoutSeconds > 0

  const triggerErrorReset = useCallback(
    (message: string, retryAfterSeconds?: number) => {
      setErrorMessage(message)
      setIsShaking(true)
      if (retryAfterSeconds && retryAfterSeconds > 0) {
        setLockoutSeconds(retryAfterSeconds)
      }

      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current)
      }

      resetTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return
        pinRef.current = ''
        verifyingRef.current = false
        setPin('')
        setIsShaking(false)
        setIsVerifying(false)
        resetTimerRef.current = null
      }, 450)
    },
    []
  )

  const submitPin = useCallback(
    async (candidate: string) => {
      if (verifyingRef.current || lockoutSeconds > 0) return
      verifyingRef.current = true
      setIsVerifying(true)
      setErrorMessage(null)

      try {
        const result = await realtimeStore.verifyAdminPin(tenant.id, candidate)
        if (!mountedRef.current) return

        if (result.ok) {
          onUnlocked(candidate)
          return
        }

        triggerErrorReset(
          result.error || 'PIN incorrecto. Probá de nuevo.',
          result.retryAfterSeconds
        )
      } catch {
        if (!mountedRef.current) return
        triggerErrorReset('Sin conexión con el servidor. Verificá tu señal e intentá de nuevo.')
      }
    },
    [tenant.id, onUnlocked, triggerErrorReset, lockoutSeconds]
  )

  const appendDigit = useCallback(
    (digit: string) => {
      if (verifyingRef.current || lockoutSeconds > 0) return
      if (pinRef.current.length >= PIN_LENGTH) return

      setErrorMessage(null)
      const next = `${pinRef.current}${digit}`.slice(0, PIN_LENGTH)
      pinRef.current = next
      setPin(next)

      if (next.length === PIN_LENGTH) {
        void submitPin(next)
      }
    },
    [submitPin, lockoutSeconds]
  )

  const handleBackspace = useCallback(() => {
    if (verifyingRef.current || lockoutSeconds > 0) return
    if (pinRef.current.length === 0) return
    const next = pinRef.current.slice(0, -1)
    pinRef.current = next
    setPin(next)
    setErrorMessage(null)
  }, [lockoutSeconds])

  const handleClear = useCallback(() => {
    if (verifyingRef.current || lockoutSeconds > 0) return
    pinRef.current = ''
    setPin('')
    setErrorMessage(null)
  }, [lockoutSeconds])

  const flashKey = useCallback((key: string) => {
    setPressedKey(key)
    if (keyFlashTimerRef.current !== null) {
      window.clearTimeout(keyFlashTimerRef.current)
    }
    keyFlashTimerRef.current = window.setTimeout(() => {
      setPressedKey(null)
      keyFlashTimerRef.current = null
    }, 120)
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }

      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault()
        flashKey(event.key)
        appendDigit(event.key)
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        flashKey('backspace')
        handleBackspace()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        flashKey('clear')
        handleClear()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [appendDigit, flashKey, handleBackspace, handleClear])

  const inputDisabled = isVerifying || isLockedOut
  const keyBaseClass =
    'h-14 rounded-2xl border border-border bg-background/85 text-foreground transition-[background-color,border-color,color,box-shadow] duration-150 cursor-pointer select-none flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-45 disabled:pointer-events-none'

  return (
    <div
      data-testid="admin-lock-screen"
      className="min-h-dvh bg-background paper-grain text-foreground flex flex-col items-center justify-center px-4 py-8"
    >
      <motion.main
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[392px] rounded-2xl border border-border bg-card/95 backdrop-blur-xs shadow-sm px-6 py-7 sm:px-8 sm:py-8 space-y-6"
      >
        {/* Cabecera editorial de marca */}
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
              Panel de Caja y Salón · Ingresá el PIN de 4 dígitos
            </p>
          </div>
        </header>

        {/* Indicadores de PIN con animación spring y shake al fallar */}
        <div className="space-y-2.5">
          <motion.div
            data-testid="pin-dots"
            role="status"
            aria-live="polite"
            aria-label={`${pin.length} de ${PIN_LENGTH} dígitos ingresados`}
            animate={
              isShaking && !prefersReducedMotion
                ? { x: [0, -10, 10, -8, 8, -4, 4, 0] }
                : { x: 0 }
            }
            transition={{ duration: 0.4, ease: 'easeInOut' }}
            className="flex items-center justify-center gap-4 py-2"
          >
            {Array.from({ length: PIN_LENGTH }, (_, idx) => {
              const filled = idx < pin.length
              return (
                <div
                  key={idx}
                  className={cn(
                    'relative size-11 rounded-2xl border flex items-center justify-center transition-colors duration-150',
                    isShaking || isLockedOut
                      ? 'border-status-bill bg-bill-soft/75'
                      : filled
                        ? 'border-primary/55 bg-primary-soft/70'
                        : 'border-border bg-subtle/45'
                  )}
                >
                  <span
                    className={cn(
                      'size-2 rounded-full bg-border transition-opacity duration-150',
                      filled ? 'opacity-0' : 'opacity-100'
                    )}
                    aria-hidden="true"
                  />
                  <AnimatePresence initial={false}>
                    {filled && (
                      <motion.span
                        key={`dot-filled-${idx}`}
                        initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { scale: 0, opacity: 0 }}
                        transition={DOT_SPRING}
                        className={cn(
                          'absolute size-3.5 rounded-full',
                          isShaking ? 'bg-status-bill' : 'bg-primary'
                        )}
                      />
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </motion.div>

          {/* Slot fijo de estado / bloqueo / error */}
          <div className="min-h-8 flex items-center justify-center text-center">
            <AnimatePresence mode="wait" initial={false}>
              {isLockedOut ? (
                <motion.p
                  key="pin-locked"
                  data-testid="pin-lockout-alert"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-status-bill"
                >
                  <ShieldAlert className="size-4 shrink-0" />
                  <span>
                    Acceso bloqueado por seguridad · Reintentá en {formatLockCountdown(lockoutSeconds)}
                  </span>
                </motion.p>
              ) : errorMessage ? (
                <motion.p
                  key="pin-error"
                  data-testid="pin-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="text-xs font-semibold text-status-bill"
                >
                  {errorMessage}
                </motion.p>
              ) : isVerifying ? (
                <motion.p
                  key="pin-verifying"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
                >
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  Verificando acceso…
                </motion.p>
              ) : (
                <motion.p
                  key="pin-hint"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="text-xs text-muted-foreground/80"
                >
                  Podés tocar el teclado o escribir con tu teclado físico
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Teclado numérico táctil 3x4 */}
        <div
          className="grid grid-cols-3 gap-2.5"
          role="group"
          aria-label="Teclado numérico para ingresar PIN"
        >
          {KEYPAD_DIGITS.map((digit) => (
            <motion.button
              key={digit}
              type="button"
              data-testid={`pin-key-${digit}`}
              disabled={inputDisabled}
              whileTap={inputDisabled ? undefined : { scale: 0.94 }}
              transition={TAP_SPRING}
              onClick={() => appendDigit(digit)}
              className={cn(
                keyBaseClass,
                'text-xl font-semibold tabular-nums hover:bg-subtle hover:border-secondary/45 active:bg-primary-soft',
                pressedKey === digit && 'bg-primary-soft border-primary/50 scale-[0.96]'
              )}
            >
              {digit}
            </motion.button>
          ))}

          <motion.button
            type="button"
            data-testid="pin-key-clear"
            disabled={inputDisabled || pin.length === 0}
            whileTap={inputDisabled || pin.length === 0 ? undefined : { scale: 0.94 }}
            transition={TAP_SPRING}
            onClick={handleClear}
            className={cn(
              keyBaseClass,
              'text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-subtle hover:border-secondary/40',
              pressedKey === 'clear' && 'bg-subtle border-secondary/50 scale-[0.96]'
            )}
          >
            Borrar
          </motion.button>

          <motion.button
            type="button"
            data-testid="pin-key-0"
            disabled={inputDisabled}
            whileTap={inputDisabled ? undefined : { scale: 0.94 }}
            transition={TAP_SPRING}
            onClick={() => appendDigit('0')}
            className={cn(
              keyBaseClass,
              'text-xl font-semibold tabular-nums hover:bg-subtle hover:border-secondary/45 active:bg-primary-soft',
              pressedKey === '0' && 'bg-primary-soft border-primary/50 scale-[0.96]'
            )}
          >
            0
          </motion.button>

          <motion.button
            type="button"
            data-testid="pin-key-backspace"
            aria-label="Borrar último dígito (⌫)"
            disabled={inputDisabled || pin.length === 0}
            whileTap={inputDisabled || pin.length === 0 ? undefined : { scale: 0.94 }}
            transition={TAP_SPRING}
            onClick={handleBackspace}
            className={cn(
              keyBaseClass,
              'text-muted-foreground hover:text-foreground hover:bg-subtle hover:border-secondary/40',
              pressedKey === 'backspace' && 'bg-subtle border-secondary/50 scale-[0.96]'
            )}
          >
            <Delete className="size-5" aria-hidden="true" />
          </motion.button>
        </div>

        {/* Retorno a la carta */}
        <div className="border-t border-border/80 pt-4 text-center">
          <Link
            to={`/${tenant.id}?mesa=4`}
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
