import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { TenantConfig } from '@/types/domain'

interface ChangePasswordModalProps {
  tenant: TenantConfig
  open: boolean
  onClose: () => void
  onPasswordChanged?: () => void
}

const DIALOG_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }
const MIN_PASSWORD_LENGTH = 6

export function ChangePasswordModal({
  tenant,
  open,
  onClose,
  onPasswordChanged,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const closeTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowCurrent(false)
    setShowNew(false)
    setShowConfirm(false)
    setSubmitting(false)
    setError(null)
    setSuccess(null)
  }, [open, tenant.id])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, submitting, onClose])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setSuccess(null)

    const current = currentPassword.trim()
    const next = newPassword.trim()
    const confirm = confirmPassword.trim()

    if (!current) {
      setError('Ingresá tu contraseña actual.')
      return
    }
    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(`La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`)
      return
    }
    if (next !== confirm) {
      setError('La confirmación no coincide con la nueva contraseña.')
      return
    }
    if (next === current) {
      setError('La nueva contraseña debe ser distinta a la actual.')
      return
    }

    setSubmitting(true)
    try {
      const res = await realtimeStore.changeAdminPassword(tenant.id, current, next)
      if (!mountedRef.current) return

      if (!res.ok) {
        setError(res.error || 'No se pudo actualizar la contraseña. Revisá la actual.')
        return
      }

      setSuccess('Contraseña actualizada. Las demás sesiones abiertas se cerrarán por seguridad.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      onPasswordChanged?.()

      closeTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          onClose()
        }
      }, 950)
    } catch {
      if (!mountedRef.current) return
      setError('Sin conexión con el servidor. Intentá nuevamente en unos segundos.')
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="change-password-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-password-title"
          data-testid="change-password-modal"
          onClick={() => {
            if (!submitting) onClose()
          }}
        >
          <motion.div
            key="change-password-dialog"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.95,
              y: 8,
              transition: { duration: 0.15, ease: 'easeIn' },
            }}
            transition={DIALOG_SPRING}
            className="w-full max-w-md rounded-2xl border border-border bg-card shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="size-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <KeyRound className="size-4" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="change-password-title"
                    className="font-editorial text-xl font-semibold leading-tight text-foreground truncate"
                  >
                    Contraseña de Gestión
                  </h2>
                  <p className="text-xs text-muted-foreground truncate">
                    {tenant.name} · Acceso exclusivo del dueño
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Cerrar cambio de contraseña"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                transition={TAP_SPRING}
                className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4" noValidate>
              {/* Contraseña actual */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-current"
                  className="text-xs font-semibold text-foreground"
                >
                  Contraseña actual
                </label>
                <div className="relative">
                  <input
                    id="cp-current"
                    type={showCurrent ? 'text' : 'password'}
                    data-testid="change-password-current"
                    autoComplete="current-password"
                    autoFocus
                    disabled={submitting || Boolean(success)}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                    className="flex h-11 w-full rounded-lg border border-border bg-background pl-3.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    aria-label={showCurrent ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 size-9 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle flex items-center justify-center cursor-pointer"
                  >
                    {showCurrent ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {/* Nueva contraseña */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-new"
                  className="text-xs font-semibold text-foreground"
                >
                  Nueva contraseña
                </label>
                <div className="relative">
                  <input
                    id="cp-new"
                    type={showNew ? 'text' : 'password'}
                    data-testid="change-password-new"
                    autoComplete="new-password"
                    disabled={submitting || Boolean(success)}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="flex h-11 w-full rounded-lg border border-border bg-background pl-3.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label={showNew ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 size-9 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle flex items-center justify-center cursor-pointer"
                  >
                    {showNew ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p
                  className={cn(
                    'text-[11px]',
                    newPassword.trim().length >= MIN_PASSWORD_LENGTH
                      ? 'text-status-free font-medium'
                      : 'text-muted-foreground'
                  )}
                >
                  {newPassword.trim().length >= MIN_PASSWORD_LENGTH
                    ? 'Longitud válida (6+ caracteres).'
                    : 'Usá al menos 6 caracteres combinando letras o números.'}
                </p>
              </div>

              {/* Confirmar nueva contraseña */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-confirm"
                  className="text-xs font-semibold text-foreground"
                >
                  Confirmar nueva contraseña
                </label>
                <div className="relative">
                  <input
                    id="cp-confirm"
                    type={showConfirm ? 'text' : 'password'}
                    data-testid="change-password-confirm"
                    autoComplete="new-password"
                    disabled={submitting || Boolean(success)}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repetí la nueva contraseña"
                    className="flex h-11 w-full rounded-lg border border-border bg-background pl-3.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={
                      showConfirm
                        ? 'Ocultar confirmación de contraseña'
                        : 'Mostrar confirmación de contraseña'
                    }
                    className="absolute right-1 top-1/2 -translate-y-1/2 size-9 rounded-md text-muted-foreground hover:text-foreground hover:bg-subtle flex items-center justify-center cursor-pointer"
                  >
                    {showConfirm ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {error && (
                  <motion.div
                    key="cp-error"
                    data-testid="change-password-error"
                    role="alert"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="rounded-xl border border-status-bill/40 bg-bill-soft px-3.5 py-2.5 text-xs font-medium text-status-bill flex items-start gap-2"
                  >
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </motion.div>
                )}

                {success && (
                  <motion.div
                    key="cp-success"
                    data-testid="change-password-success"
                    role="status"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="rounded-xl border border-status-free/40 bg-free-soft px-3.5 py-2.5 text-xs font-medium text-foreground flex items-start gap-2"
                  >
                    <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                    <span>{success}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex items-start gap-2 rounded-xl bg-subtle/60 px-3 py-2.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
                <span>
                  La contraseña se guarda encriptada con PBKDF2 en la base de datos. Al cambiarla,
                  cualquier sesión abierta en otro dispositivo deberá iniciar sesión nuevamente.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={onClose}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  data-testid="change-password-submit"
                  disabled={
                    submitting ||
                    Boolean(success) ||
                    currentPassword.trim().length === 0 ||
                    newPassword.trim().length < MIN_PASSWORD_LENGTH
                  }
                >
                  {submitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Guardando…
                    </>
                  ) : (
                    'Actualizar contraseña'
                  )}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
