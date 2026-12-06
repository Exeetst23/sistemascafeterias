import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageCircle,
  Pencil,
  Power,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { TenantConfig, WaiterProfile } from '@/types/domain'

interface WaitersManagerPanelProps {
  tenant: TenantConfig
}

const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: 'short',
    })
  } catch {
    return ''
  }
}

export function WaitersManagerPanel({ tenant }: WaitersManagerPanelProps) {
  const [waiters, setWaiters] = useState<WaiterProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)

  const [busyWaiterId, setBusyWaiterId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  const [editingWaiterId, setEditingWaiterId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editPin, setEditPin] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [listFeedback, setListFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const waiterUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/${tenant.id}/mozo`
      : `/${tenant.id}/mozo`

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Hola! Te paso el acceso de salón para mozos de ${tenant.name}: ${waiterUrl}`
  )}`

  const fetchWaiters = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    const res = await realtimeStore.listWaiters(tenant.id)
    if (res.ok) {
      setWaiters(res.waiters)
    } else {
      setLoadError(res.error || 'No se pudo cargar el equipo.')
    }
    setLoading(false)
  }, [tenant.id])

  useEffect(() => {
    setEditingWaiterId(null)
    setEditName('')
    setEditPin('')
    setEditError(null)
    setConfirmDeleteId(null)
    setListFeedback(null)
    void fetchWaiters()
  }, [fetchWaiters])

  const handleCopyWaiterLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(waiterUrl).catch(() => {})
    }
    setCopiedLink(true)
    window.setTimeout(() => setCopiedLink(false), 2200)
  }

  const handleCreateWaiter = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setFormSuccess(null)

    const cleanName = name.trim()
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4)

    if (cleanName.length < 2) {
      setFormError('Ingresá el nombre del mozo (mínimo 2 caracteres).')
      return
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setFormError('El PIN debe tener exactamente 4 dígitos numéricos.')
      return
    }

    setSubmitting(true)
    try {
      const res = await realtimeStore.createWaiter(tenant.id, {
        name: cleanName,
        pin: cleanPin,
      })
      if (!res.ok) {
        setFormError(res.error || 'No se pudo registrar el mozo.')
        return
      }
      if (res.waiters) {
        setWaiters(res.waiters)
      } else {
        await fetchWaiters()
      }
      setName('')
      setPin('')
      setFormSuccess(`¡Listo! ${cleanName} ya puede ingresar al salón con su PIN personal.`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleStartEdit = (waiter: WaiterProfile) => {
    if (savingEdit) return
    if (editingWaiterId === waiter.id) {
      setEditingWaiterId(null)
      setEditName('')
      setEditPin('')
      setEditError(null)
      return
    }
    setConfirmDeleteId(null)
    setListFeedback(null)
    setEditingWaiterId(waiter.id)
    setEditName(waiter.name)
    setEditPin('')
    setEditError(null)
  }

  const handleCancelEdit = () => {
    if (savingEdit) return
    setEditingWaiterId(null)
    setEditName('')
    setEditPin('')
    setEditError(null)
  }

  const handleSaveEdit = async (e: React.FormEvent, waiter: WaiterProfile) => {
    e.preventDefault()
    if (savingEdit) return
    setEditError(null)
    setListFeedback(null)

    const cleanName = editName.trim()
    const cleanPin = editPin.replace(/\D/g, '').slice(0, 4)

    if (cleanName.length < 2) {
      setEditError('Ingresá el nombre del mozo (mínimo 2 caracteres).')
      return
    }
    if (editPin.trim().length > 0 && !/^\d{4}$/.test(cleanPin)) {
      setEditError('El nuevo PIN debe tener exactamente 4 dígitos numéricos.')
      return
    }

    setSavingEdit(true)
    setBusyWaiterId(waiter.id)
    try {
      const res = await realtimeStore.updateWaiter(tenant.id, waiter.id, {
        name: cleanName,
        ...(cleanPin ? { pin: cleanPin } : {}),
      })
      if (!res.ok) {
        setEditError(res.error || 'No se pudieron guardar los cambios del mozo.')
        return
      }
      if (res.waiters) {
        setWaiters(res.waiters)
      } else {
        await fetchWaiters()
      }
      setEditingWaiterId(null)
      setEditName('')
      setEditPin('')
      setEditError(null)
      setListFeedback({
        ok: true,
        text: cleanPin
          ? `Datos y PIN actualizados para ${cleanName}.`
          : `Nombre actualizado a ${cleanName}.`,
      })
    } catch {
      setEditError('Sin conexión con el servidor al actualizar el mozo.')
    } finally {
      setSavingEdit(false)
      setBusyWaiterId(null)
    }
  }

  const handleToggleActive = async (waiter: WaiterProfile) => {
    setBusyWaiterId(waiter.id)
    setFormError(null)
    setFormSuccess(null)
    setListFeedback(null)
    try {
      const res = await realtimeStore.toggleWaiterActive(
        tenant.id,
        waiter.id,
        !waiter.active
      )
      if (!res.ok) {
        setListFeedback({
          ok: false,
          text: res.error || 'No se pudo cambiar el estado del mozo.',
        })
        return
      }
      if (res.waiters) {
        setWaiters(res.waiters)
      } else {
        await fetchWaiters()
      }
      setListFeedback({
        ok: true,
        text: !waiter.active
          ? `Acceso reactivado para ${waiter.name}.`
          : `Acceso desactivado al instante para ${waiter.name}.`,
      })
    } finally {
      setBusyWaiterId(null)
    }
  }

  const handleDeleteWaiter = async (waiter: WaiterProfile) => {
    setBusyWaiterId(waiter.id)
    setFormError(null)
    setFormSuccess(null)
    setListFeedback(null)
    try {
      const res = await realtimeStore.deleteWaiter(tenant.id, waiter.id)
      if (!res.ok) {
        setListFeedback({
          ok: false,
          text: res.error || 'No se pudo revocar el acceso del mozo.',
        })
        return
      }
      setConfirmDeleteId(null)
      if (editingWaiterId === waiter.id) {
        setEditingWaiterId(null)
        setEditName('')
        setEditPin('')
        setEditError(null)
      }
      if (res.waiters) {
        setWaiters(res.waiters)
      } else {
        await fetchWaiters()
      }
      setListFeedback({
        ok: true,
        text: `Se revocó y eliminó el acceso de ${waiter.name}.`,
      })
    } finally {
      setBusyWaiterId(null)
    }
  }

  const activeCount = waiters.filter((w) => w.active).length
  const totalDeliveriesToday = waiters.reduce((sum, w) => sum + w.deliveredToday, 0)

  return (
    <div className="space-y-6" data-testid="waiters-manager-panel">
      {/* Cabecera y link de acceso móvil para mozos */}
      <Card className="p-5 border-primary/25 bg-primary-soft/35">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <span className="size-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <Smartphone className="size-4" />
              </span>
              <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-foreground">
                Vista Móvil de Salón para Mozos
              </h2>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
              Compartí este enlace por WhatsApp con tu equipo. Cada mozo ingresa con su PIN
              personal de 4 dígitos y recibe alertas sonoras y vibración solo de llamados, cuentas
              y comandas listas — sin acceso a Caja, CRM ni configuración.
            </p>
            <div className="pt-1">
              <code className="inline-block max-w-full truncate rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground">
                {waiterUrl}
              </code>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
              <Button
                type="button"
                data-testid="copy-waiter-link-btn"
                onClick={handleCopyWaiterLink}
                className="min-h-11"
              >
                {copiedLink ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copiedLink ? '¡Link copiado!' : 'Copiar link de salón'}
              </Button>
            </motion.div>

            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-subtle transition-colors"
            >
              <MessageCircle className="size-4 text-status-free" />
              Enviar por WhatsApp
            </a>

            <a
              href={`/${tenant.id}/mozo`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-subtle transition-colors"
            >
              <ExternalLink className="size-4 text-primary" />
              Abrir vista mozo
            </a>
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-[380px_1fr] gap-6 items-start">
        {/* Formulario rápido de alta */}
        <Card className="p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="font-editorial text-xl font-semibold text-foreground flex items-center gap-2">
              <UserPlus className="size-5 text-primary" />
              Registrar Mozo
            </h3>
            <p className="text-xs text-muted-foreground">
              El PIN se guarda encriptado (SHA-256) y es único dentro de {tenant.name}.
            </p>
          </div>

          <form onSubmit={(e) => void handleCreateWaiter(e)} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="waiter-name-input"
                className="text-xs font-semibold text-foreground"
              >
                Nombre del mozo
              </label>
              <Input
                id="waiter-name-input"
                data-testid="waiter-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: Lucas, Valentina..."
                maxLength={60}
                autoComplete="off"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="waiter-pin-input"
                className="text-xs font-semibold text-foreground flex items-center gap-1.5"
              >
                <KeyRound className="size-3.5 text-secondary" />
                PIN personal de 4 dígitos
              </label>
              <Input
                id="waiter-pin-input"
                data-testid="waiter-pin-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Ej: 4821"
                autoComplete="off"
                className="font-mono tracking-[0.28em] text-base font-semibold"
              />
              <p className="text-[11px] text-muted-foreground">
                Debe ser distinto a la contraseña de gestión y no repetirse con otro mozo.
              </p>
            </div>

            <AnimatePresence initial={false}>
              {formError && (
                <motion.div
                  key="waiter-form-error"
                  role="alert"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="rounded-xl border border-status-bill/40 bg-bill-soft px-3 py-2.5 text-xs font-medium text-status-bill flex items-start gap-2"
                >
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </motion.div>
              )}

              {formSuccess && (
                <motion.div
                  key="waiter-form-success"
                  role="status"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="rounded-xl border border-status-free/35 bg-free-soft px-3 py-2.5 text-xs font-medium text-foreground flex items-start gap-2"
                >
                  <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                  <span>{formSuccess}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div whileTap={submitting ? undefined : { scale: 0.97 }} transition={TAP_SPRING}>
              <Button
                type="submit"
                data-testid="register-waiter-btn"
                disabled={submitting}
                className="w-full min-h-11"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Registrando…
                  </>
                ) : (
                  <>
                    <UserPlus className="size-4" />
                    Registrar Mozo
                  </>
                )}
              </Button>
            </motion.div>
          </form>

          <div className="pt-2 border-t border-border/70 flex items-start gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
            <span>
              Los mozos nunca ven datos del CRM, facturación ni pueden cancelar pedidos o cambiar
              precios.
            </span>
          </div>
        </Card>

        {/* Lista de mozos registrados */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-editorial text-2xl font-semibold text-foreground">
                Equipo Registrado ({waiters.length})
              </h3>
              <p className="text-xs text-muted-foreground">
                {activeCount} {activeCount === 1 ? 'activo' : 'activos'} · {totalDeliveriesToday}{' '}
                {totalDeliveriesToday === 1 ? 'entrega hoy' : 'entregas hoy'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void fetchWaiters()}
              disabled={loading}
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
              Actualizar
            </Button>
          </div>

          <AnimatePresence initial={false}>
            {listFeedback && (
              <motion.div
                key={`list-feedback-${listFeedback.text}`}
                data-testid="waiter-action-feedback"
                role={listFeedback.ok ? 'status' : 'alert'}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className={cn(
                  'rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-start gap-2',
                  listFeedback.ok
                    ? 'border-status-free/35 bg-free-soft text-foreground'
                    : 'border-status-bill/40 bg-bill-soft text-status-bill'
                )}
              >
                {listFeedback.ok ? (
                  <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                )}
                <span>{listFeedback.text}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {loadError && (
            <Card className="p-4 border-status-bill/40 bg-bill-soft text-xs font-medium text-status-bill flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{loadError}</span>
            </Card>
          )}

          {loading ? (
            <Card className="p-8 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="size-4 animate-spin text-primary" />
              Cargando equipo de salón…
            </Card>
          ) : waiters.length === 0 ? (
            <Card className="p-8 text-center space-y-2">
              <Users className="size-8 mx-auto text-muted-foreground/55" />
              <p className="text-sm font-semibold text-foreground">
                Todavía no hay mozos registrados
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Creá el primer mozo con un PIN de 4 dígitos para habilitar la vista móvil de salón
                en <code className="font-mono">/{tenant.id}/mozo</code>.
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {waiters.map((waiter) => {
                const isBusy = busyWaiterId === waiter.id
                const isEditing = editingWaiterId === waiter.id
                const isConfirmingDelete = confirmDeleteId === waiter.id
                const initials = waiter.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()

                return (
                  <Card
                    key={waiter.id}
                    data-testid={`waiter-row-${waiter.id}`}
                    className={cn(
                      'p-4 space-y-3.5 transition-opacity',
                      !waiter.active && 'opacity-75 bg-subtle/40'
                    )}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            'size-11 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
                            waiter.active
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-subtle text-muted-foreground border border-border'
                          )}
                        >
                          {initials || 'MZ'}
                        </div>

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-foreground truncate">
                              {waiter.name}
                            </p>
                            <Badge variant={waiter.active ? 'free' : 'outline'}>
                              {waiter.active ? 'Activo' : 'Inactivo'}
                            </Badge>
                          </div>

                          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span className="font-semibold text-foreground tabular-nums">
                              {waiter.deliveredToday}{' '}
                              {waiter.deliveredToday === 1 ? 'entrega hoy' : 'entregas hoy'}
                            </span>
                            {waiter.deliveredTotal > waiter.deliveredToday && (
                              <span className="tabular-nums">
                                · {waiter.deliveredTotal} totales
                              </span>
                            )}
                            {waiter.alertsHandled > 0 && (
                              <span className="tabular-nums">
                                · {waiter.alertsHandled}{' '}
                                {waiter.alertsHandled === 1 ? 'llamado' : 'llamados'}
                              </span>
                            )}
                            <span>· Alta {formatShortDate(waiter.createdAt)}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant={isEditing ? 'secondary' : 'outline'}
                          data-testid={`waiter-edit-${waiter.id}`}
                          disabled={isBusy}
                          onClick={() => handleStartEdit(waiter)}
                          className="min-h-11"
                        >
                          <Pencil className="size-3.5" />
                          Editar / Resetear PIN
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant={waiter.active ? 'outline' : 'default'}
                          data-testid={`toggle-waiter-${waiter.id}`}
                          disabled={isBusy}
                          onClick={() => void handleToggleActive(waiter)}
                          className="min-h-11"
                        >
                          {isBusy && !savingEdit ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Power className="size-3.5" />
                          )}
                          {waiter.active ? 'Desactivar' : 'Activar'}
                        </Button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              data-testid={`confirm-delete-waiter-${waiter.id}`}
                              disabled={isBusy}
                              onClick={() => void handleDeleteWaiter(waiter)}
                              className="min-h-11"
                            >
                              Confirmar baja
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-11"
                            >
                              Cancelar
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            data-testid={`delete-waiter-${waiter.id}`}
                            disabled={isBusy}
                            onClick={() => {
                              if (isEditing) {
                                handleCancelEdit()
                              }
                              setConfirmDeleteId(waiter.id)
                            }}
                            aria-label={`Eliminar acceso de ${waiter.name}`}
                            className="min-h-11 text-muted-foreground hover:text-status-bill"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {isEditing && (
                        <motion.div
                          key={`edit-panel-${waiter.id}`}
                          data-testid="waiter-edit-panel"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{
                            opacity: 0,
                            y: -4,
                            transition: { duration: 0.14, ease: 'easeIn' },
                          }}
                          className="border-t border-border pt-3.5"
                        >
                          <form
                            onSubmit={(e) => void handleSaveEdit(e, waiter)}
                            className="rounded-xl border border-primary/25 bg-subtle/45 p-4 space-y-3.5"
                            noValidate
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                <Pencil className="size-3.5 text-primary" />
                                Editando a {waiter.name}
                              </p>
                              <span className="text-[11px] text-muted-foreground">
                                El nuevo PIN reemplaza al actual al instante
                              </span>
                            </div>

                            <div className="grid sm:grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <label
                                  htmlFor={`waiter-edit-name-${waiter.id}`}
                                  className="text-xs font-semibold text-foreground"
                                >
                                  Nombre
                                </label>
                                <Input
                                  id={`waiter-edit-name-${waiter.id}`}
                                  data-testid="waiter-edit-name"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  placeholder="Nombre del mozo"
                                  maxLength={60}
                                  autoComplete="off"
                                  disabled={savingEdit}
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label
                                  htmlFor={`waiter-edit-pin-${waiter.id}`}
                                  className="text-xs font-semibold text-foreground flex items-center gap-1.5"
                                >
                                  <KeyRound className="size-3.5 text-secondary" />
                                  Nuevo PIN de 4 dígitos (opcional)
                                </label>
                                <Input
                                  id={`waiter-edit-pin-${waiter.id}`}
                                  data-testid="waiter-edit-pin"
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  maxLength={4}
                                  value={editPin}
                                  onChange={(e) =>
                                    setEditPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                                  }
                                  placeholder="Dejá vacío para mantener el actual"
                                  autoComplete="off"
                                  disabled={savingEdit}
                                  className={cn(
                                    editPin
                                      ? 'font-mono tracking-[0.28em] text-base font-semibold'
                                      : 'text-xs'
                                  )}
                                />
                              </div>
                            </div>

                            {editError && (
                              <div
                                role="alert"
                                data-testid="waiter-edit-error"
                                className="rounded-xl border border-status-bill/40 bg-bill-soft px-3 py-2 text-xs font-medium text-status-bill flex items-start gap-2"
                              >
                                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                                <span>{editError}</span>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                data-testid="waiter-edit-cancel"
                                disabled={savingEdit}
                                onClick={handleCancelEdit}
                                className="min-h-11"
                              >
                                Cancelar
                              </Button>
                              <Button
                                type="submit"
                                size="sm"
                                data-testid="waiter-edit-save"
                                disabled={savingEdit}
                                className="min-h-11"
                              >
                                {savingEdit ? (
                                  <>
                                    <Loader2 className="size-3.5 animate-spin" />
                                    Guardando…
                                  </>
                                ) : (
                                  <>
                                    <Check className="size-3.5" />
                                    Guardar cambios
                                  </>
                                )}
                              </Button>
                            </div>
                          </form>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Card>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
