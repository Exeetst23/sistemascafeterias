import { useState } from 'react'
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

export function ClubBohemiaModal({
  open,
  tenant,
  member,
  onClose,
  onJoin,
}: ClubBohemiaModalProps) {
  const [name, setName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  if (!open) return null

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
  }

  const handleCopyCoupon = () => {
    navigator.clipboard?.writeText(tenant.club.welcomeCouponCode).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const required = tenant.club.pointsRequired
  const currentPts = member?.points ?? 0
  const progressPct = Math.min(100, Math.round((currentPts / required) * 100))
  const remainingPts = Math.max(0, required - currentPts)
  const totalStamps = 5
  const filledStamps = Math.min(totalStamps, Math.floor((currentPts / required) * totalStamps))

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/45 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="club-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-xl animate-sheet-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 id="club-modal-title" className="font-editorial text-xl font-semibold">
              {tenant.club.name}
            </h2>
            <p className="text-xs text-muted-foreground">
              Sumá puntos en cada visita y canjeá café o pastelería
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar club"
            className="size-9 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5">
          {!member ? (
            <form onSubmit={handleSubmit} className="space-y-4">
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

              {error && (
                <p className="text-xs font-medium text-destructive" role="alert">
                  {error}
                </p>
              )}

              <Button type="submit" size="lg" className="w-full">
                Activar mi tarjeta {tenant.club.name}
              </Button>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Tarjeta Digital Premium con colores reales de Bohemia */}
              <div className="relative overflow-hidden rounded-2xl bg-primary text-primary-foreground p-5 shadow-lg">
                <div
                  className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full opacity-20"
                  style={{ background: 'var(--brand-accent)' }}
                />
                <div className="relative space-y-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <TenantLogo tenant={tenant} size="sm" className="border-primary-foreground/30" />
                      <div>
                        <p className="font-editorial text-base font-semibold leading-tight">
                          {tenant.club.name}
                        </p>
                        <p className="text-[11px] opacity-80">Tarjeta digital de socia/o</p>
                      </div>
                    </div>
                    <span className="rounded-full bg-accent text-accent-foreground px-2.5 py-1 text-xs font-bold tabular-nums">
                      {currentPts} pts
                    </span>
                  </div>

                  <div>
                    <p className="text-xs opacity-75">Titular</p>
                    <p className="font-editorial text-xl font-semibold">{member.name}</p>
                    <p className="text-xs opacity-75 tabular-nums">{member.whatsapp}</p>
                  </div>

                  <div className="space-y-2">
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
                          <div
                            key={idx}
                            className={`h-9 rounded-lg flex items-center justify-center border transition-colors ${
                              active
                                ? 'bg-accent text-accent-foreground border-accent'
                                : 'bg-primary-foreground/10 text-primary-foreground/45 border-primary-foreground/20'
                            }`}
                          >
                            <Coffee className="size-4" />
                          </div>
                        )
                      })}
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-primary-foreground/15 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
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
              <div className="rounded-xl border border-dashed border-secondary/60 bg-background p-4 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-primary flex items-center gap-1">
                    <Sparkles className="size-3.5" />
                    Cupón de bienvenida activo
                  </p>
                  <p className="text-sm font-bold text-foreground">
                    {tenant.club.welcomeCouponCode}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tenant.club.welcomeCouponBenefit}
                  </p>
                </div>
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
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
