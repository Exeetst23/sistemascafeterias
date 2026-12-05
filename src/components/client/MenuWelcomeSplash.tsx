import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { TenantLogo } from '@/components/TenantLogo'
import { cn } from '@/lib/utils'
import type { TenantConfig } from '@/types/domain'

interface MenuWelcomeSplashProps {
  tenant: TenantConfig
  tableNumber?: number | null
  onComplete?: () => void
}

type SplashPhase = 'entering' | 'exiting' | 'done'

// Motion Identity: Velvet Editorial (zero overshoot, unhurried silky deceleration & smooth curtain lift)
const EASE_SILKY_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]
const EASE_CURTAIN_SILK: [number, number, number, number] = [0.65, 0, 0.2, 1]
const EASE_CONTENT_EXIT: [number, number, number, number] = [0.4, 0, 0.2, 1]

// 1.60s choreography budget (0.02-0.45s logo, 0.22-0.68s título, 0.38-0.82s línea/tagline, 0.52-0.92s badge, 0.92-1.12s hold, 1.12-1.60s cortina)
const AUTO_EXIT_DELAY_MS = 1120
const REDUCED_MOTION_EXIT_DELAY_MS = 550
const CURTAIN_EXIT_DURATION_S = 0.48
const SKIP_EXIT_DURATION_S = 0.28
const REDUCED_EXIT_DURATION_S = 0.2

function getStorageKey(tenantId: string): string {
  return `welcome_seen_${tenantId}`
}

function hasSeenWelcome(tenantId: string): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.sessionStorage.getItem(getStorageKey(tenantId)) === '1'
  } catch {
    return false
  }
}

function markWelcomeSeen(tenantId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(getStorageKey(tenantId), '1')
  } catch {
    // Ignorar si sessionStorage está restringido por privacidad del navegador
  }
}

export function MenuWelcomeSplash({
  tenant,
  tableNumber,
  onComplete,
}: MenuWelcomeSplashProps) {
  const prefersReducedMotion = useReducedMotion() ?? false

  const [phase, setPhase] = useState<SplashPhase>(() =>
    hasSeenWelcome(tenant.id) ? 'done' : 'entering'
  )
  const [wasSkipped, setWasSkipped] = useState(false)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const completedRef = useRef(false)

  const finishSplash = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    setPhase('done')
    onCompleteRef.current?.()
  }, [])

  const triggerExit = useCallback(
    (manualSkip: boolean) => {
      markWelcomeSeen(tenant.id)
      if (manualSkip) {
        setWasSkipped(true)
      }
      setPhase((current) => (current === 'entering' ? 'exiting' : current))
    },
    [tenant.id]
  )

  // Marcar sesión como vista tras un breve instante (seguro ante React StrictMode)
  // y disparar la salida automática al completar la coreografía editorial.
  useEffect(() => {
    if (phase !== 'entering') return

    const markTimer = window.setTimeout(() => {
      markWelcomeSeen(tenant.id)
    }, 150)

    const exitDelay = prefersReducedMotion
      ? REDUCED_MOTION_EXIT_DELAY_MS
      : AUTO_EXIT_DELAY_MS

    const exitTimer = window.setTimeout(() => {
      triggerExit(false)
    }, exitDelay)

    return () => {
      window.clearTimeout(markTimer)
      window.clearTimeout(exitTimer)
    }
  }, [phase, prefersReducedMotion, tenant.id, triggerExit])

  // Garantizar desmontaje limpio tras finalizar la animación de salida
  useEffect(() => {
    if (phase !== 'exiting') return

    const exitDurationMs = Math.round(
      (prefersReducedMotion
        ? REDUCED_EXIT_DURATION_S
        : wasSkipped
          ? SKIP_EXIT_DURATION_S
          : CURTAIN_EXIT_DURATION_S) * 1000
    )

    const safetyTimer = window.setTimeout(finishSplash, exitDurationMs + 80)
    return () => window.clearTimeout(safetyTimer)
  }, [phase, prefersReducedMotion, wasSkipped, finishSplash])

  // Permitir saltar con teclado (Escape / Enter / Espacio)
  useEffect(() => {
    if (phase !== 'entering') return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        triggerExit(true)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [phase, triggerExit])

  // Inyectar tokens OKLCH del comercio directamente en el contenedor raíz para evitar
  // cualquier parpadeo de paleta en el primer frame multi-tenant (/bohemia, /origen, etc.)
  const tenantCssVars = useMemo(
    () =>
      ({
        '--brand-primary': tenant.theme.brandPrimary,
        '--brand-primary-foreground': tenant.theme.brandPrimaryForeground,
        '--brand-secondary': tenant.theme.brandSecondary,
        '--brand-secondary-foreground': tenant.theme.brandSecondaryForeground,
        '--brand-accent': tenant.theme.brandAccent,
        '--brand-accent-foreground': tenant.theme.brandAccentForeground,
        '--surface-base': tenant.theme.surfaceBase,
        '--surface-card': tenant.theme.surfaceCard,
        '--surface-subtle': tenant.theme.surfaceSubtle,
        '--text-primary': tenant.theme.textPrimary,
        '--text-muted': tenant.theme.textMuted,
        '--border-subtle': tenant.theme.borderSubtle,
      }) as CSSProperties,
    [tenant.theme]
  )

  if (phase === 'done') return null

  const isExiting = phase === 'exiting'
  const hasTable = typeof tableNumber === 'number' && Number.isInteger(tableNumber)
  const badgeText = hasTable ? `Bienvenido · Mesa ${tableNumber}` : 'Carta Digital'

  const exitDuration = prefersReducedMotion
    ? REDUCED_EXIT_DURATION_S
    : wasSkipped
      ? SKIP_EXIT_DURATION_S
      : CURTAIN_EXIT_DURATION_S

  return (
    <motion.div
      data-testid="menu-welcome-splash"
      data-tenant={tenant.id}
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-label={`Bienvenida a ${tenant.name}`}
      style={tenantCssVars}
      initial={prefersReducedMotion ? { opacity: 0 } : { y: '0%', opacity: 1 }}
      animate={
        isExiting
          ? prefersReducedMotion
            ? { opacity: 0 }
            : { y: '-100%', opacity: 1 }
          : { y: '0%', opacity: 1 }
      }
      transition={
        isExiting
          ? {
              duration: exitDuration,
              ease: prefersReducedMotion ? 'easeOut' : EASE_CURTAIN_SILK,
            }
          : {
              duration: prefersReducedMotion ? 0.22 : 0,
              ease: 'easeOut',
            }
      }
      onAnimationComplete={() => {
        if (isExiting) {
          finishSplash()
        }
      }}
      onClick={() => triggerExit(true)}
      className={cn(
        'fixed inset-0 z-[80] flex h-dvh w-full flex-col items-center justify-center overflow-hidden select-none touch-none overscroll-none',
        'bg-background paper-grain text-foreground px-6 pt-safe pb-safe',
        'border-b border-border/80 will-change-transform',
        isExiting
          ? 'pointer-events-none shadow-[0_24px_56px_-14px_rgba(0,0,0,0.16)]'
          : 'cursor-pointer pointer-events-auto'
      )}
    >
      {/* Capa Ambiental: foto sutil del salón local (si es asset propio) + resplandor cálido OKLCH */}
      {tenant.heroImageUrl.startsWith('/images/') && (
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { opacity: 0.06 } : { opacity: 0, scale: 1.04 }}
          animate={
            isExiting
              ? { opacity: 0 }
              : prefersReducedMotion
                ? { opacity: 0.06 }
                : { opacity: 0.075, scale: 1 }
          }
          transition={
            isExiting
              ? { duration: Math.min(exitDuration, 0.26), ease: EASE_CONTENT_EXIT }
              : { duration: 0.78, ease: EASE_SILKY_OUT }
          }
          style={{
            WebkitMaskImage:
              'radial-gradient(ellipse 85% 75% at 50% 48%, black 15%, transparent 82%)',
            maskImage:
              'radial-gradient(ellipse 85% 75% at 50% 48%, black 15%, transparent 82%)',
          }}
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src={tenant.heroImageUrl}
            alt=""
            className="size-full object-cover saturate-75"
          />
        </motion.div>
      )}

      <motion.div
        aria-hidden="true"
        initial={prefersReducedMotion ? { opacity: 0.7 } : { opacity: 0, scale: 0.94 }}
        animate={
          isExiting
            ? { opacity: 0 }
            : prefersReducedMotion
              ? { opacity: 0.7 }
              : { opacity: 1, scale: 1.03 }
        }
        transition={
          isExiting
            ? { duration: Math.min(exitDuration, 0.3), ease: EASE_CONTENT_EXIT }
            : { duration: 0.86, ease: EASE_SILKY_OUT }
        }
        style={{
          backgroundImage: `
            radial-gradient(74% 52% at 50% 34%, color-mix(in oklab, var(--brand-primary) 5.5%, transparent) 0%, color-mix(in oklab, var(--brand-primary) 2.2%, transparent) 42%, transparent 78%),
            radial-gradient(68% 48% at 50% 74%, color-mix(in oklab, var(--brand-accent) 7.5%, transparent) 0%, color-mix(in oklab, var(--brand-accent) 2.8%, transparent) 44%, transparent 80%)
          `,
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Composición Editorial Central */}
      <motion.div
        animate={
          isExiting
            ? prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: -26 }
            : { opacity: 1, y: 0 }
        }
        transition={
          isExiting
            ? {
                duration: prefersReducedMotion ? 0.16 : wasSkipped ? 0.2 : 0.32,
                ease: EASE_CONTENT_EXIT,
              }
            : { duration: 0.24 }
        }
        className="relative z-10 flex w-full max-w-[330px] flex-col items-center text-center"
      >
        {/* 0.02s – 0.45s: Medallón del logo con escalado sedoso y halo concéntrico */}
        <div className="relative flex items-center justify-center mb-6">
          <motion.span
            aria-hidden="true"
            initial={prefersReducedMotion ? { opacity: 0.65 } : { opacity: 0, scale: 0.84 }}
            animate={{ opacity: 0.68, scale: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.18 : 0.44,
              delay: prefersReducedMotion ? 0 : 0.06,
              ease: EASE_SILKY_OUT,
            }}
            style={{
              borderColor: 'color-mix(in oklab, var(--brand-secondary) 32%, transparent)',
            }}
            className="pointer-events-none absolute -inset-2.5 rounded-full border"
          />

          <motion.div
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 8 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0.18 : 0.43,
              delay: prefersReducedMotion ? 0 : 0.02,
              ease: EASE_SILKY_OUT,
            }}
            style={{
              boxShadow:
                '0 14px 34px -16px color-mix(in oklab, var(--brand-primary) 34%, transparent)',
            }}
            className="rounded-full"
          >
            <TenantLogo
              tenant={tenant}
              size="xl"
              className="border-secondary/40 ring-4 ring-card/70"
            />
          </motion.div>
        </div>

        {/* 0.22s – 0.68s: Revelado tipográfico enmascarado (masked slide-up) del nombre del comercio */}
        <div className="w-full overflow-hidden py-1 -my-1">
          <motion.h2
            initial={prefersReducedMotion ? { opacity: 0 } : { y: '105%', opacity: 0.01 }}
            animate={{ y: '0%', opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.18 : 0.46,
              delay: prefersReducedMotion ? 0 : 0.22,
              ease: EASE_SILKY_OUT,
            }}
            className="font-editorial text-[32px] sm:text-[36px] font-semibold leading-[1.12] tracking-tight text-foreground text-balance"
          >
            {tenant.name}
          </motion.h2>
        </div>

        {/* 0.38s – 0.82s: Línea divisoria fina dibujada desde el centro + tagline */}
        <div
          aria-hidden="true"
          className="relative mt-4 mb-3.5 flex w-28 items-center justify-center"
        >
          <motion.span
            initial={prefersReducedMotion ? { opacity: 1 } : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.18 : 0.4,
              delay: prefersReducedMotion ? 0 : 0.38,
              ease: EASE_SILKY_OUT,
            }}
            style={{
              transformOrigin: 'center',
              backgroundImage:
                'linear-gradient(90deg, transparent 0%, color-mix(in oklab, var(--brand-secondary) 68%, transparent) 50%, transparent 100%)',
            }}
            className="block h-px w-full"
          />
          <motion.span
            initial={prefersReducedMotion ? { opacity: 1 } : { scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.16 : 0.28,
              delay: prefersReducedMotion ? 0 : 0.44,
              ease: EASE_SILKY_OUT,
            }}
            className="absolute size-1.5 rotate-45 rounded-[1px] bg-accent"
          />
        </div>

        {/* 0.44s – 0.82s: Tagline editorial multi-tenant */}
        {tenant.tagline && (
          <motion.p
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0.18 : 0.38,
              delay: prefersReducedMotion ? 0 : 0.44,
              ease: EASE_SILKY_OUT,
            }}
            className="max-w-[276px] text-[13px] leading-relaxed text-muted-foreground text-balance"
          >
            {tenant.tagline}
          </motion.p>
        )}

        {/* 0.52s – 0.92s: Badge sutil con mesa activa o Carta Digital */}
        <motion.div
          initial={
            prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{
            duration: prefersReducedMotion ? 0.18 : 0.4,
            delay: prefersReducedMotion ? 0 : 0.52,
            ease: EASE_SILKY_OUT,
          }}
          className="mt-5"
        >
          <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-border/90 bg-card/90 px-3.5 py-1.5 text-xs font-semibold tracking-[0.01em] text-foreground shadow-xs">
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                hasTable ? 'bg-accent' : 'bg-primary'
              )}
            />
            <span className="truncate">{badgeText}</span>
          </span>
        </motion.div>
      </motion.div>

      {/* Pista mínima inferior para saltar al instante */}
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={isExiting ? { opacity: 0 } : { opacity: 0.62 }}
        transition={{
          duration: isExiting ? 0.16 : 0.3,
          delay: isExiting ? 0 : prefersReducedMotion ? 0 : 0.66,
          ease: EASE_SILKY_OUT,
        }}
        className="pointer-events-none absolute bottom-safe left-1/2 -translate-x-1/2 pb-2 text-[11px] font-medium text-muted-foreground whitespace-nowrap"
      >
        Tocá para continuar
      </motion.span>
    </motion.div>
  )
}
