import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  Gift,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Send,
  Users,
} from 'lucide-react'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { getMaxRewardPoints } from '@/config/tenants'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type { ClubMember, TenantConfig } from '@/types/domain'

interface ClubCrmPanelProps {
  tenant: TenantConfig
  members: ClubMember[]
}

const PANEL_SPRING = { type: 'spring' as const, stiffness: 400, damping: 32 }
const PILL_SPRING = { type: 'spring' as const, stiffness: 460, damping: 34 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }
const QUICK_POINTS = [10, 25] as const

export function ClubCrmPanel({ tenant, members }: ClubCrmPanelProps) {
  const prefersReducedMotion = useReducedMotion()
  const [campaignOpen, setCampaignOpen] = useState(false)
  const [selectedDormantId, setSelectedDormantId] = useState<string | null>(null)
  const [campaignSent, setCampaignSent] = useState(false)
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)
  const [recentCredit, setRecentCredit] = useState<{
    memberId: string
    delta: number
  } | null>(null)
  const [pointsFeedback, setPointsFeedback] = useState<{
    id: number
    ok: boolean
    text: string
  } | null>(null)

  const feedbackTimerRef = useRef<number | null>(null)
  const creditTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
      if (creditTimerRef.current !== null) {
        window.clearTimeout(creditTimerRef.current)
      }
    }
  }, [])

  const dormantMembers = useMemo(
    () => members.filter((m) => m.daysSinceLastVisit >= 30),
    [members]
  )

  const verifiedCount = useMemo(
    () => members.filter((m) => Boolean(m.verified)).length,
    [members]
  )

  const previewMember =
    dormantMembers.find((m) => m.id === selectedDormantId) ??
    dormantMembers[0] ??
    members[0]

  const maxRewardPoints = getMaxRewardPoints(tenant)
  const entryRewardTitle =
    tenant.loyaltyConfig.rewards[0]?.title ?? 'un regalo de nuestra pastelería'

  const buildWhatsappMessage = (member: ClubMember) => {
    const firstName = member.name.split(' ')[0]
    const bonusPts = tenant.loyaltyConfig.welcomeBonusPoints
    return `Hola ${firstName} ☕ Hace ${member.daysSinceLastVisit} días que no te vemos por ${tenant.name} (${tenant.address}).\n\nTe guardamos ${entryRewardTitle} de cortesía para acompañar tu próximo ${member.favoriteItem}.\n\nMostrá este mensaje en caja hasta el domingo y sumás +${bonusPts} pts extra en ${tenant.club.name}. ¡Te esperamos!`
  }

  const handleAddPointsManual = async (member: ClubMember, delta: number) => {
    if (busyMemberId === member.id) return
    setBusyMemberId(member.id)

    try {
      const ok = await realtimeStore.addClubPointsManual(
        tenant.id,
        member.id,
        delta,
        'Pago en caja'
      )

      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
      if (creditTimerRef.current !== null) {
        window.clearTimeout(creditTimerRef.current)
      }

      if (ok) {
        setRecentCredit({ memberId: member.id, delta })
        setPointsFeedback({
          id: Date.now(),
          ok: true,
          text: `+${delta} pts acreditados a ${member.name} · Pago en caja`,
        })
        creditTimerRef.current = window.setTimeout(() => {
          setRecentCredit(null)
          creditTimerRef.current = null
        }, 2200)
      } else {
        setPointsFeedback({
          id: Date.now(),
          ok: false,
          text: `No se pudieron acreditar los puntos a ${member.name}. Verificá tu PIN de caja.`,
        })
      }

      feedbackTimerRef.current = window.setTimeout(() => {
        setPointsFeedback(null)
        feedbackTimerRef.current = null
      }, 3200)
    } finally {
      setBusyMemberId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-editorial text-2xl font-semibold text-foreground">
            {tenant.club.name} · Base de Clientes
          </h2>
          <p className="text-sm text-muted-foreground">
            {members.length} clientes fidelizados ({verifiedCount} verificados) ·{' '}
            {dormantMembers.length} sin visitar el local hace más de 30 días.
          </p>
        </div>

        <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING} className="w-full md:w-auto">
          <Button
            size="lg"
            className="w-full md:w-auto whitespace-normal text-center h-auto min-h-12 py-2.5"
            onClick={() => {
              setCampaignOpen(true)
              setCampaignSent(false)
            }}
          >
            <MessageCircle className="size-4 shrink-0" />
            <span>Simular campaña de recuperación (+30 días sin visita)</span>
          </Button>
        </motion.div>
      </div>

      {/* Simulador de campaña de recuperación por WhatsApp */}
      <AnimatePresence initial={false}>
        {campaignOpen && previewMember && (
          <motion.div
            key="recovery-campaign-panel"
            initial={{ opacity: 0, y: -12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: -10,
              scale: 0.985,
              transition: { duration: 0.16, ease: 'easeIn' },
            }}
            transition={PANEL_SPRING}
          >
            <Card className="border-primary/35 bg-card overflow-hidden">
              <CardHeader className="border-b border-border flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Gift className="size-5 text-primary" />
                    Campaña automática de recuperación ({dormantMembers.length} destinatarios)
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    Segmento detectado: socios con más de 30 días sin registrar consumo.
                  </p>
                </div>
                <Badge variant="accent">Regalo personalizado</Badge>
              </CardHeader>

              <CardContent className="pt-5 grid lg:grid-cols-[260px_1fr] gap-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Elegí un cliente para ver su mensaje
                  </p>
                  <LayoutGroup id="crm-dormant-selector">
                    <div className="space-y-1.5">
                      {dormantMembers.map((member) => {
                        const active = member.id === previewMember.id
                        return (
                          <motion.button
                            key={member.id}
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            transition={TAP_SPRING}
                            onClick={() => setSelectedDormantId(member.id)}
                            className={cn(
                              'relative w-full rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer overflow-hidden',
                              active
                                ? 'border-primary'
                                : 'border-border bg-background hover:bg-subtle/60'
                            )}
                          >
                            {active && (
                              <motion.div
                                layoutId="activeDormantMember"
                                transition={PILL_SPRING}
                                className="absolute inset-0 bg-primary-soft"
                                aria-hidden="true"
                              />
                            )}
                            <div className="relative z-10">
                              <p className="text-sm font-semibold text-foreground">{member.name}</p>
                              <p className="text-xs text-muted-foreground">
                                Hace {member.daysSinceLastVisit} días · {member.favoriteItem}
                              </p>
                            </div>
                          </motion.button>
                        )
                      })}
                    </div>
                  </LayoutGroup>
                </div>

                <div className="space-y-4">
                  {/* Vista previa realista de burbuja de WhatsApp */}
                  <div className="rounded-2xl border border-border bg-subtle/60 p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-border pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="size-8 rounded-full bg-status-free text-white text-xs font-bold flex items-center justify-center">
                          WA
                        </span>
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.div
                            key={`wa-header-${previewMember.id}`}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                          >
                            <p className="text-sm font-semibold text-foreground">
                              {previewMember.name}
                            </p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {previewMember.whatsapp?.trim() || 'Sin WhatsApp'}
                            </p>
                          </motion.div>
                        </AnimatePresence>
                      </div>
                      <Badge variant="free">WhatsApp Business</Badge>
                    </div>

                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={previewMember.id}
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{
                          opacity: 0,
                          y: -6,
                          scale: 0.98,
                          transition: { duration: 0.12, ease: 'easeIn' },
                        }}
                        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                        className="max-w-lg rounded-2xl rounded-tl-sm bg-card border border-border p-4 text-sm leading-relaxed text-foreground whitespace-pre-line shadow-xs"
                      >
                        {buildWhatsappMessage(previewMember)}
                        <div className="mt-2 text-right text-[11px] text-muted-foreground tabular-nums">
                          Enviado automáticamente · {tenant.name}
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <AnimatePresence mode="wait" initial={false}>
                      {campaignSent ? (
                        <motion.p
                          key="campaign-sent"
                          initial={{ opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -6 }}
                          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                          className="text-sm font-semibold text-status-free flex items-center gap-2"
                        >
                          <CheckCircle2 className="size-4" />
                          Campaña simulada enviada a {dormantMembers.length} socios inactivos.
                        </motion.p>
                      ) : (
                        <motion.p
                          key="campaign-hint"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="text-xs text-muted-foreground"
                        >
                          Cada cliente recibe su nombre y su producto favorito del historial.
                        </motion.p>
                      )}
                    </AnimatePresence>

                    <div className="flex items-center gap-2">
                      <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                        <Button variant="outline" size="sm" onClick={() => setCampaignOpen(false)}>
                          Cerrar vista previa
                        </Button>
                      </motion.div>
                      <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                        <Button
                          size="sm"
                          onClick={() => setCampaignSent(true)}
                          disabled={campaignSent}
                        >
                          <Send className="size-3.5" />
                          {campaignSent
                            ? 'Enviada'
                            : `Disparar a ${dormantMembers.length} socios`}
                        </Button>
                      </motion.div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirmación breve al acreditar puntos desde caja */}
      <AnimatePresence mode="wait" initial={false}>
        {pointsFeedback && (
          <motion.div
            key={pointsFeedback.id}
            data-testid="club-points-toast"
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.14 } }}
            transition={PANEL_SPRING}
            className={cn(
              'rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2.5 shadow-2xs',
              pointsFeedback.ok
                ? 'border-status-free/40 bg-free-soft text-status-free'
                : 'border-status-bill/40 bg-bill-soft text-status-bill'
            )}
          >
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{pointsFeedback.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tabla de clientes registrados */}
      <Card>
        <CardHeader className="border-b border-border flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="size-5 text-secondary" />
              Clientes registrados
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Acreditá puntos al instante por compras en caja (1 pt cada{' '}
              {formatARS(tenant.loyaltyConfig.arsPerPoint)}) · Meta máxima:{' '}
              <span className="font-semibold text-foreground tabular-nums">
                {maxRewardPoints} pts
              </span>
            </p>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {members.length} en total · {verifiedCount} verificados
          </span>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-subtle/50 text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-5">Cliente</th>
                <th className="py-3 px-4">Contacto</th>
                <th className="py-3 px-4">Favorito</th>
                <th className="py-3 px-4">Puntos</th>
                <th className="py-3 px-4">Última visita</th>
                <th className="py-3 px-5 text-right">Sumar en caja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {members.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-5 text-center text-sm text-muted-foreground">
                    Todavía no hay socios registrados en {tenant.club.name}.
                  </td>
                </tr>
              ) : (
                members.map((member, idx) => {
                  const dormant = member.daysSinceLastVisit >= 30
                  const pct = Math.min(
                    100,
                    Math.round((member.points / Math.max(1, maxRewardPoints)) * 100)
                  )
                  const emailText = member.email?.trim()
                  const whatsappText = member.whatsapp?.trim()
                  const isBusy = busyMemberId === member.id
                  const justCredited =
                    recentCredit && recentCredit.memberId === member.id
                      ? recentCredit.delta
                      : null

                  return (
                    <tr
                      key={member.id}
                      data-testid={`club-member-row-${member.id}`}
                      className="hover:bg-subtle/35 transition-colors"
                    >
                      <td className="py-3.5 px-5 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {member.name}
                          </span>
                          {member.verified && (
                            <Badge
                              variant="free"
                              className="px-2 py-0.5 text-[11px] font-semibold"
                            >
                              <BadgeCheck className="size-3" />
                              Verificado
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                          {member.visits} {member.visits === 1 ? 'visita' : 'visitas'}
                        </p>
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        <div className="space-y-1 text-xs">
                          {emailText && (
                            <p className="text-foreground flex items-center gap-1.5 break-all">
                              <Mail className="size-3.5 text-muted-foreground shrink-0" />
                              <span>{emailText}</span>
                            </p>
                          )}
                          <p className="flex items-center gap-1.5">
                            <Phone className="size-3.5 text-muted-foreground/75 shrink-0" />
                            {whatsappText ? (
                              <span className="text-muted-foreground tabular-nums">
                                {whatsappText}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/70 italic">
                                Sin WhatsApp
                              </span>
                            )}
                          </p>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-middle text-foreground max-w-[210px]">
                        <span className="line-clamp-2 text-xs font-medium leading-snug">
                          {member.favoriteItem}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        <div className="space-y-1.5 min-w-[128px]">
                          <div className="flex items-baseline justify-between gap-2">
                            <motion.span
                              key={member.points}
                              initial={
                                prefersReducedMotion
                                  ? false
                                  : { scale: 1.18, opacity: 0.7 }
                              }
                              animate={{ scale: 1, opacity: 1 }}
                              transition={TAP_SPRING}
                              className="text-xs font-bold tabular-nums text-foreground"
                            >
                              {member.points} pts
                            </motion.span>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              / {maxRewardPoints}
                            </span>
                          </div>
                          <div className="w-28 h-2 rounded-full bg-subtle overflow-hidden">
                            <motion.div
                              className={cn(
                                'h-full w-full rounded-full origin-left',
                                member.points >= maxRewardPoints
                                  ? 'bg-status-free'
                                  : 'bg-primary'
                              )}
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: pct / 100 }}
                              transition={{
                                duration: prefersReducedMotion ? 0 : 0.36,
                                delay: Math.min(idx * 0.03, 0.2),
                                ease: [0.16, 1, 0.3, 1],
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        {dormant ? (
                          <Badge variant="bill">
                            Hace {member.daysSinceLastVisit} días
                          </Badge>
                        ) : member.daysSinceLastVisit === 0 ? (
                          <Badge variant="free">Hoy</Badge>
                        ) : (
                          <Badge variant="outline">
                            Hace {member.daysSinceLastVisit} días
                          </Badge>
                        )}
                      </td>

                      <td className="py-3.5 px-5 align-middle text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <AnimatePresence initial={false}>
                            {justCredited !== null && (
                              <motion.span
                                key={`credited-${member.id}-${justCredited}`}
                                initial={
                                  prefersReducedMotion
                                    ? false
                                    : { opacity: 0, scale: 0.85, x: 4 }
                                }
                                animate={{ opacity: 1, scale: 1, x: 0 }}
                                exit={{ opacity: 0, scale: 0.85 }}
                                transition={TAP_SPRING}
                                className="inline-flex items-center gap-0.5 rounded-full bg-free-soft text-status-free px-2 py-0.5 text-[11px] font-bold tabular-nums"
                              >
                                <Check className="size-3" />+{justCredited}
                              </motion.span>
                            )}
                          </AnimatePresence>

                          {QUICK_POINTS.map((delta) => (
                            <motion.button
                              key={delta}
                              type="button"
                              data-testid={`add-points-${delta}-${member.id}`}
                              disabled={isBusy}
                              whileTap={isBusy ? undefined : { scale: 0.94 }}
                              transition={TAP_SPRING}
                              onClick={() => void handleAddPointsManual(member, delta)}
                              title={`Sumar ${delta} puntos a ${member.name} (Pago en caja)`}
                              className="inline-flex items-center gap-0.5 min-h-11 px-3 rounded-lg border border-border bg-background hover:bg-primary-soft hover:border-primary/45 hover:text-primary text-xs font-semibold tabular-nums text-foreground transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none"
                            >
                              <Plus className="size-3" />
                              {delta} pts
                            </motion.button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
