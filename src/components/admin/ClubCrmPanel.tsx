import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Gift,
  Loader2,
  Mail,
  Phone,
  Plus,
  Save,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { getMaxRewardPoints } from '@/config/tenants'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  ClubCampaignEmailResult,
  ClubMember,
  ClubReward,
  LoyaltyConfig,
  TenantConfig,
} from '@/types/domain'

interface ClubCrmPanelProps {
  tenant: TenantConfig
  members: ClubMember[]
}

interface EditableReward {
  id: string
  title: string
  pointsCost: string
  description: string
}

const PANEL_SPRING = { type: 'spring' as const, stiffness: 400, damping: 32 }
const DIALOG_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }
const QUICK_POINTS = [10, 25] as const
const MAX_REWARDS = 20

function toEditableRewards(rewards: ClubReward[]): EditableReward[] {
  return rewards.map((r) => ({
    id: r.id,
    title: r.title,
    pointsCost: String(r.pointsCost),
    description: r.description,
  }))
}

function buildDefaultCampaignSubject(tenantName: string): string {
  return `Te extrañamos en ${tenantName} · Tenés puntos esperando para tu próximo café`
}

function buildDefaultCampaignMessage(): string {
  return [
    'Hola {{nombre}} ☕',
    '',
    'Hace más de 30 días que no te vemos por {{local}} y te extrañamos. Tenés {{puntos}} puntos acumulados listos para acercarte a tu próximo premio del Club.',
    '',
    'Pasá cuando quieras a disfrutar un café de especialidad y algo rico de nuestra pastelería. ¡Te esperamos!',
  ].join('\n')
}

function renderCampaignTemplate(
  template: string,
  member: ClubMember,
  tenantName: string
): string {
  const firstName = member.name.trim().split(/\s+/)[0] || member.name.trim() || 'socio'
  return template
    .replace(/\{\{\s*nombre\s*\}\}/gi, firstName)
    .replace(/\{\{\s*puntos\s*\}\}/gi, String(member.points))
    .replace(/\{\{\s*local\s*\}\}/gi, tenantName)
}

export function ClubCrmPanel({ tenant, members }: ClubCrmPanelProps) {
  const prefersReducedMotion = useReducedMotion()

  // Estado del modal de campaña real por Email
  const [campaignOpen, setCampaignOpen] = useState(false)
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const [campaignSubject, setCampaignSubject] = useState(() =>
    buildDefaultCampaignSubject(tenant.name)
  )
  const [campaignMessage, setCampaignMessage] = useState(() => buildDefaultCampaignMessage())
  const [sendingCampaign, setSendingCampaign] = useState(false)
  const [campaignValidationError, setCampaignValidationError] = useState<string | null>(null)
  const [campaignResult, setCampaignResult] = useState<ClubCampaignEmailResult | null>(null)

  // Estado del editor de Premios y Puntos del Club
  const serverLoyaltyKey = useMemo(
    () => JSON.stringify(tenant.loyaltyConfig),
    [tenant.loyaltyConfig]
  )
  const [arsPerPointInput, setArsPerPointInput] = useState(() =>
    String(tenant.loyaltyConfig.arsPerPoint)
  )
  const [welcomeBonusInput, setWelcomeBonusInput] = useState(() =>
    String(tenant.loyaltyConfig.welcomeBonusPoints)
  )
  const [draftRewards, setDraftRewards] = useState<EditableReward[]>(() =>
    toEditableRewards(tenant.loyaltyConfig.rewards)
  )
  const [isLoyaltyDirty, setIsLoyaltyDirty] = useState(false)
  const [savingLoyalty, setSavingLoyalty] = useState(false)
  const [loyaltyFeedback, setLoyaltyFeedback] = useState<{
    id: number
    ok: boolean
    text: string
  } | null>(null)

  // Estado de acreditación manual en caja y eliminación de socio
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)
  const [memberToDelete, setMemberToDelete] = useState<ClubMember | null>(null)
  const [deletingMember, setDeletingMember] = useState(false)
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
  const prevTenantIdRef = useRef(tenant.id)
  const lastSyncedLoyaltyKeyRef = useRef(serverLoyaltyKey)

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

  // Sincroniza el borrador con tenant.loyaltyConfig sin pisar cambios sin guardar durante el polling
  useEffect(() => {
    if (prevTenantIdRef.current !== tenant.id) {
      prevTenantIdRef.current = tenant.id
      lastSyncedLoyaltyKeyRef.current = serverLoyaltyKey
      setArsPerPointInput(String(tenant.loyaltyConfig.arsPerPoint))
      setWelcomeBonusInput(String(tenant.loyaltyConfig.welcomeBonusPoints))
      setDraftRewards(toEditableRewards(tenant.loyaltyConfig.rewards))
      setIsLoyaltyDirty(false)
      setLoyaltyFeedback(null)
      setCampaignOpen(false)
      setCampaignResult(null)
      setCampaignValidationError(null)
      return
    }

    if (serverLoyaltyKey !== lastSyncedLoyaltyKeyRef.current) {
      lastSyncedLoyaltyKeyRef.current = serverLoyaltyKey
      if (!isLoyaltyDirty) {
        setArsPerPointInput(String(tenant.loyaltyConfig.arsPerPoint))
        setWelcomeBonusInput(String(tenant.loyaltyConfig.welcomeBonusPoints))
        setDraftRewards(toEditableRewards(tenant.loyaltyConfig.rewards))
      }
    }
  }, [tenant.id, serverLoyaltyKey, tenant.loyaltyConfig, isLoyaltyDirty])

  useEffect(() => {
    if (!campaignOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sendingCampaign) {
        setCampaignOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [campaignOpen, sendingCampaign])

  const dormantMembers = useMemo(
    () => members.filter((m) => m.daysSinceLastVisit >= 30),
    [members]
  )

  const eligibleCampaignMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.daysSinceLastVisit >= 30 &&
          Boolean(m.verified) &&
          Boolean(m.email && m.email.trim().includes('@'))
      ),
    [members]
  )

  const ineligibleDormantCount = Math.max(
    0,
    dormantMembers.length - eligibleCampaignMembers.length
  )

  const selectedEligibleIds = useMemo(
    () =>
      eligibleCampaignMembers
        .filter((m) => selectedMemberIds.includes(m.id))
        .map((m) => m.id),
    [eligibleCampaignMembers, selectedMemberIds]
  )

  const previewRecipient = useMemo(
    () =>
      eligibleCampaignMembers.find((m) => selectedMemberIds.includes(m.id)) ??
      eligibleCampaignMembers[0] ??
      null,
    [eligibleCampaignMembers, selectedMemberIds]
  )

  const verifiedCount = useMemo(
    () => members.filter((m) => Boolean(m.verified)).length,
    [members]
  )

  const maxRewardPoints = getMaxRewardPoints(tenant)

  const parsedArsPreview = Number(arsPerPointInput.trim())
  const parsedWelcomePreview = Number(welcomeBonusInput.trim())

  const handleOpenCampaign = () => {
    setSelectedMemberIds(eligibleCampaignMembers.map((m) => m.id))
    setCampaignSubject(buildDefaultCampaignSubject(tenant.name))
    setCampaignMessage(buildDefaultCampaignMessage())
    setCampaignValidationError(null)
    setCampaignResult(null)
    setCampaignOpen(true)
  }

  const handleToggleRecipient = (memberId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    )
  }

  const handleToggleAllRecipients = () => {
    if (selectedEligibleIds.length === eligibleCampaignMembers.length) {
      setSelectedMemberIds([])
    } else {
      setSelectedMemberIds(eligibleCampaignMembers.map((m) => m.id))
    }
  }

  const handleSendCampaign = async () => {
    if (sendingCampaign || selectedEligibleIds.length === 0) return
    setCampaignValidationError(null)
    setCampaignResult(null)

    const cleanSubject = campaignSubject.trim()
    const cleanMessage = campaignMessage.trim()

    if (cleanSubject.length < 3 || cleanSubject.length > 140) {
      setCampaignValidationError('El asunto debe tener entre 3 y 140 caracteres.')
      return
    }
    if (cleanMessage.length < 10 || cleanMessage.length > 3000) {
      setCampaignValidationError('El mensaje debe tener entre 10 y 3.000 caracteres.')
      return
    }

    setSendingCampaign(true)
    try {
      const res = await realtimeStore.sendClubCampaignEmail(tenant.id, {
        subject: cleanSubject,
        message: cleanMessage,
        memberIds: selectedEligibleIds,
      })
      setCampaignResult(res)
    } catch {
      setCampaignResult({
        ok: false,
        sentCount: 0,
        failedCount: selectedEligibleIds.length,
        skippedCount: ineligibleDormantCount,
        totalEligible: selectedEligibleIds.length,
        provider: 'none',
        error: 'No se pudo conectar con el servidor para enviar la campaña por email.',
      })
    } finally {
      setSendingCampaign(false)
    }
  }

  const handleRewardFieldChange = (
    index: number,
    field: keyof Omit<EditableReward, 'id'>,
    value: string
  ) => {
    setDraftRewards((prev) =>
      prev.map((reward, idx) => (idx === index ? { ...reward, [field]: value } : reward))
    )
    setIsLoyaltyDirty(true)
    setLoyaltyFeedback(null)
  }

  const handleAddReward = () => {
    if (draftRewards.length >= MAX_REWARDS) return
    const baseId = `rew_${Date.now()}`
    const uniqueId = draftRewards.some((r) => r.id === baseId)
      ? `${baseId}_${draftRewards.length}`
      : baseId
    setDraftRewards((prev) => [
      ...prev,
      {
        id: uniqueId,
        title: '',
        pointsCost: '50',
        description: '',
      },
    ])
    setIsLoyaltyDirty(true)
    setLoyaltyFeedback(null)
  }

  const handleRemoveReward = (index: number) => {
    setDraftRewards((prev) => prev.filter((_, idx) => idx !== index))
    setIsLoyaltyDirty(true)
    setLoyaltyFeedback(null)
  }

  const handleResetLoyaltyDraft = () => {
    setArsPerPointInput(String(tenant.loyaltyConfig.arsPerPoint))
    setWelcomeBonusInput(String(tenant.loyaltyConfig.welcomeBonusPoints))
    setDraftRewards(toEditableRewards(tenant.loyaltyConfig.rewards))
    lastSyncedLoyaltyKeyRef.current = serverLoyaltyKey
    setIsLoyaltyDirty(false)
    setLoyaltyFeedback(null)
  }

  const handleSaveLoyalty = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingLoyalty) return
    setLoyaltyFeedback(null)

    const parsedArs = Number(arsPerPointInput.trim())
    if (
      arsPerPointInput.trim() === '' ||
      !Number.isFinite(parsedArs) ||
      !Number.isInteger(parsedArs) ||
      parsedArs < 100 ||
      parsedArs > 100000
    ) {
      setLoyaltyFeedback({
        id: Date.now(),
        ok: false,
        text: 'Los pesos ARS por 1 punto deben ser un número entero entre 100 y 100.000.',
      })
      return
    }

    const parsedWelcome = Number(welcomeBonusInput.trim())
    if (
      welcomeBonusInput.trim() === '' ||
      !Number.isFinite(parsedWelcome) ||
      !Number.isInteger(parsedWelcome) ||
      parsedWelcome < 0 ||
      parsedWelcome > 1000
    ) {
      setLoyaltyFeedback({
        id: Date.now(),
        ok: false,
        text: 'Los puntos de bienvenida deben ser un número entero entre 0 y 1.000.',
      })
      return
    }

    const sanitizedRewards: ClubReward[] = []
    for (let i = 0; i < draftRewards.length; i += 1) {
      const row = draftRewards[i]
      const cleanTitle = row.title.trim()
      const parsedCost = Number(row.pointsCost.trim())
      const cleanDesc = row.description.trim()

      if (cleanTitle.length < 2) {
        setLoyaltyFeedback({
          id: Date.now(),
          ok: false,
          text: `El premio #${i + 1} debe tener un título de al menos 2 caracteres.`,
        })
        return
      }
      if (
        row.pointsCost.trim() === '' ||
        !Number.isFinite(parsedCost) ||
        !Number.isInteger(parsedCost) ||
        parsedCost < 1 ||
        parsedCost > 100000
      ) {
        setLoyaltyFeedback({
          id: Date.now(),
          ok: false,
          text: `El premio #${i + 1} ("${cleanTitle}") debe tener un costo entero de al menos 1 punto.`,
        })
        return
      }

      sanitizedRewards.push({
        id: row.id.trim() || `rew_${Date.now()}_${i}`,
        title: cleanTitle.slice(0, 80),
        pointsCost: parsedCost,
        description: cleanDesc.slice(0, 200),
      })
    }

    const nextLoyaltyConfig: LoyaltyConfig = {
      arsPerPoint: parsedArs,
      welcomeBonusPoints: parsedWelcome,
      rewards: sanitizedRewards,
    }

    setSavingLoyalty(true)
    try {
      const res = await realtimeStore.updateTenantSettings(tenant.id, {
        loyaltyConfig: nextLoyaltyConfig,
      })

      if (!res.ok) {
        setLoyaltyFeedback({
          id: Date.now(),
          ok: false,
          text:
            res.error ||
            'No se pudo guardar la configuración del Club. Verificá tu sesión de gestión.',
        })
        return
      }

      const persisted = res.settings?.loyaltyConfig ?? nextLoyaltyConfig
      lastSyncedLoyaltyKeyRef.current = JSON.stringify(persisted)
      setArsPerPointInput(String(persisted.arsPerPoint))
      setWelcomeBonusInput(String(persisted.welcomeBonusPoints))
      setDraftRewards(toEditableRewards(persisted.rewards))
      setIsLoyaltyDirty(false)
      setLoyaltyFeedback({
        id: Date.now(),
        ok: true,
        text: 'Configuración del Club guardada y publicada en vivo en la carta QR.',
      })
    } catch {
      setLoyaltyFeedback({
        id: Date.now(),
        ok: false,
        text: 'Sin conexión con el servidor al guardar la configuración del Club.',
      })
    } finally {
      setSavingLoyalty(false)
    }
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
          text: `No se pudieron acreditar los puntos a ${member.name}. Verificá tu sesión de gestión.`,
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

  const handleConfirmDeleteMember = async () => {
    if (!memberToDelete || deletingMember) return
    const target = memberToDelete
    setDeletingMember(true)
    try {
      const res = await realtimeStore.deleteClubMember(tenant.id, target.id)
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
      if (res.ok) {
        setMemberToDelete(null)
        setPointsFeedback({
          id: Date.now(),
          ok: true,
          text: `${target.name} fue eliminado de ${tenant.club.name}.`,
        })
      } else {
        setPointsFeedback({
          id: Date.now(),
          ok: false,
          text: res.error || `No se pudo eliminar a ${target.name}.`,
        })
      }
      feedbackTimerRef.current = window.setTimeout(() => {
        setPointsFeedback(null)
        feedbackTimerRef.current = null
      }, 3600)
    } finally {
      setDeletingMember(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabecera de Club y disparador de campaña por Email */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1 min-w-0">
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
            data-testid="club-campaign-open"
            className="w-full md:w-auto whitespace-normal text-center h-auto min-h-12 py-2.5"
            onClick={handleOpenCampaign}
          >
            <Mail className="size-4 shrink-0" />
            <span>Enviar campaña por Email (+30 días sin visita)</span>
          </Button>
        </motion.div>
      </div>

      {/* Confirmación breve al acreditar puntos desde caja */}
      <AnimatePresence mode="wait" initial={false}>
        {pointsFeedback && (
          <motion.div
            key={pointsFeedback.id}
            data-testid="club-points-toast"
            role={pointsFeedback.ok ? 'status' : 'alert'}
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
            {pointsFeedback.ok ? (
              <CheckCircle2 className="size-4 shrink-0" />
            ) : (
              <AlertCircle className="size-4 shrink-0" />
            )}
            <span>{pointsFeedback.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Editor en vivo de Premios y Reglas de Puntos */}
      <Card data-testid="club-loyalty-editor">
        <CardHeader className="border-b border-border flex-row flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Gift className="size-5 text-primary shrink-0" />
              Configurar Premios y Puntos
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Ajustá las reglas de acumulación y el catálogo canjeable de {tenant.club.name} en
              tiempo real.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="default" className="tabular-nums">
              {draftRewards.length} {draftRewards.length === 1 ? 'premio' : 'premios'}
            </Badge>
            {isLoyaltyDirty && <Badge variant="waiter">Sin guardar</Badge>}
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <form onSubmit={(e) => void handleSaveLoyalty(e)} className="space-y-6" noValidate>
            {/* Reglas de acumulación */}
            <div className="grid sm:grid-cols-2 gap-4 rounded-xl border border-border bg-subtle/40 p-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="loyalty-ars-per-point"
                  className="text-xs font-semibold text-foreground"
                >
                  Pesos ARS por 1 punto
                </label>
                <Input
                  id="loyalty-ars-per-point"
                  data-testid="loyalty-ars-per-point"
                  type="number"
                  min={100}
                  max={100000}
                  step={1}
                  inputMode="numeric"
                  value={arsPerPointInput}
                  disabled={savingLoyalty}
                  onChange={(e) => {
                    setArsPerPointInput(e.target.value)
                    setIsLoyaltyDirty(true)
                    setLoyaltyFeedback(null)
                  }}
                  placeholder="1000"
                  className="tabular-nums font-semibold"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {Number.isFinite(parsedArsPreview) && parsedArsPreview >= 100
                    ? `${formatARS(Math.round(parsedArsPreview))} = 1 punto`
                    : 'Ingresá un valor desde $100 ARS por punto.'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="loyalty-welcome-bonus"
                  className="text-xs font-semibold text-foreground"
                >
                  Puntos de bienvenida
                </label>
                <Input
                  id="loyalty-welcome-bonus"
                  data-testid="loyalty-welcome-bonus"
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  inputMode="numeric"
                  value={welcomeBonusInput}
                  disabled={savingLoyalty}
                  onChange={(e) => {
                    setWelcomeBonusInput(e.target.value)
                    setIsLoyaltyDirty(true)
                    setLoyaltyFeedback(null)
                  }}
                  placeholder="15"
                  className="tabular-nums font-semibold"
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {Number.isFinite(parsedWelcomePreview) && parsedWelcomePreview >= 0
                    ? `Cada socio nuevo suma +${Math.round(parsedWelcomePreview)} pts al verificar su cuenta.`
                    : 'Ingresá 0 o más puntos de regalo inicial.'}
                </p>
              </div>
            </div>

            {/* Catálogo editable de premios */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Catálogo de premios canjeables
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Ordenados para tus socios dentro de la carta QR ({draftRewards.length}/
                    {MAX_REWARDS}).
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="loyalty-reward-add"
                  disabled={savingLoyalty || draftRewards.length >= MAX_REWARDS}
                  onClick={handleAddReward}
                  className="min-h-11"
                >
                  <Plus className="size-4" />
                  Agregar premio
                </Button>
              </div>

              {draftRewards.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-subtle/30 px-4 py-6 text-center text-xs text-muted-foreground">
                  No hay premios configurados todavía. Tocá «Agregar premio» para crear el primero.
                </div>
              ) : (
                <div className="space-y-3">
                  {draftRewards.map((reward, idx) => (
                    <div
                      key={reward.id}
                      className="rounded-xl border border-border bg-background p-3.5 sm:p-4 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-3 items-end">
                        <div className="space-y-1.5 min-w-0">
                          <label
                            htmlFor={`loyalty-reward-title-${idx}`}
                            className="text-xs font-semibold text-foreground"
                          >
                            Premio #{idx + 1} · Título
                          </label>
                          <Input
                            id={`loyalty-reward-title-${idx}`}
                            data-testid={`loyalty-reward-title-${idx}`}
                            value={reward.title}
                            maxLength={80}
                            disabled={savingLoyalty}
                            onChange={(e) =>
                              handleRewardFieldChange(idx, 'title', e.target.value)
                            }
                            placeholder="Ej: Flat White de Especialidad"
                          />
                        </div>

                        <div className="grid grid-cols-[1fr_auto] sm:contents gap-2 items-end">
                          <div className="space-y-1.5 min-w-0">
                            <label
                              htmlFor={`loyalty-reward-cost-${idx}`}
                              className="text-xs font-semibold text-foreground"
                            >
                              Costo (pts)
                            </label>
                            <Input
                              id={`loyalty-reward-cost-${idx}`}
                              data-testid={`loyalty-reward-cost-${idx}`}
                              type="number"
                              min={1}
                              max={100000}
                              step={1}
                              inputMode="numeric"
                              value={reward.pointsCost}
                              disabled={savingLoyalty}
                              onChange={(e) =>
                                handleRewardFieldChange(idx, 'pointsCost', e.target.value)
                              }
                              placeholder="50"
                              className="tabular-nums font-semibold"
                            />
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-testid={`loyalty-reward-delete-${idx}`}
                            disabled={savingLoyalty}
                            onClick={() => handleRemoveReward(idx)}
                            aria-label={`Eliminar premio ${reward.title || idx + 1}`}
                            className="text-muted-foreground hover:text-status-bill shrink-0"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor={`loyalty-reward-desc-${idx}`}
                          className="text-xs font-semibold text-foreground"
                        >
                          Descripción
                        </label>
                        <Input
                          id={`loyalty-reward-desc-${idx}`}
                          data-testid={`loyalty-reward-desc-${idx}`}
                          value={reward.description}
                          maxLength={200}
                          disabled={savingLoyalty}
                          onChange={(e) =>
                            handleRewardFieldChange(idx, 'description', e.target.value)
                          }
                          placeholder="Detalle breve visible para tus clientes en el Club"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {loyaltyFeedback && (
                <motion.div
                  key={loyaltyFeedback.id}
                  data-testid="loyalty-save-feedback"
                  role={loyaltyFeedback.ok ? 'status' : 'alert'}
                  aria-live="polite"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className={cn(
                    'rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2',
                    loyaltyFeedback.ok
                      ? 'border-status-free/40 bg-free-soft text-foreground'
                      : 'border-status-bill/40 bg-bill-soft text-status-bill'
                  )}
                >
                  {loyaltyFeedback.ok ? (
                    <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  )}
                  <span>{loyaltyFeedback.text}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-muted-foreground">
                Los cambios se aplican en vivo para nuevos pedidos y canjes de {tenant.name}.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {isLoyaltyDirty && !savingLoyalty && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetLoyaltyDraft}
                    className="min-h-11"
                  >
                    Descartar cambios
                  </Button>
                )}

                <Button
                  type="submit"
                  data-testid="loyalty-save-button"
                  disabled={savingLoyalty}
                  className="min-h-11"
                >
                  {savingLoyalty ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Guardando…
                    </>
                  ) : (
                    <>
                      <Save className="size-4" />
                      Guardar configuración del Club
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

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
                <th className="py-3 px-5 text-right">Acciones</th>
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
                  const phoneText = member.whatsapp?.trim()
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
                          <span className="font-semibold text-foreground">{member.name}</span>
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
                            {phoneText ? (
                              <span className="text-muted-foreground tabular-nums">
                                {phoneText}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/70 italic">Sin teléfono</span>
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
                          <Badge variant="bill">Hace {member.daysSinceLastVisit} días</Badge>
                        ) : member.daysSinceLastVisit === 0 ? (
                          <Badge variant="free">Hoy</Badge>
                        ) : (
                          <Badge variant="outline">Hace {member.daysSinceLastVisit} días</Badge>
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

                          <motion.button
                            type="button"
                            data-testid={`delete-member-${member.id}`}
                            disabled={isBusy || deletingMember}
                            whileTap={isBusy ? undefined : { scale: 0.94 }}
                            transition={TAP_SPRING}
                            onClick={() => setMemberToDelete(member)}
                            title={`Eliminar a ${member.name} de ${tenant.club.name}`}
                            aria-label={`Eliminar socio ${member.name}`}
                            className="inline-flex items-center justify-center min-h-11 min-w-11 px-2.5 rounded-lg border border-border bg-background text-muted-foreground hover:bg-bill-soft hover:border-status-bill/45 hover:text-status-bill transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none"
                          >
                            <Trash2 className="size-4" />
                          </motion.button>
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

      {/* Modal de campaña real por Email (+30 días sin visita) */}
      <AnimatePresence>
        {campaignOpen && (
          <motion.div
            key="club-campaign-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-md p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="club-campaign-title"
            data-testid="club-campaign-modal"
            onClick={() => {
              if (!sendingCampaign) setCampaignOpen(false)
            }}
          >
            <motion.div
              key="club-campaign-dialog"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{
                opacity: 0,
                scale: 0.96,
                y: 8,
                transition: { duration: 0.15, ease: 'easeIn' },
              }}
              transition={DIALOG_SPRING}
              className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-border bg-card shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Encabezado modal */}
              <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="size-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                    <Mail className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h3
                      id="club-campaign-title"
                      className="font-editorial text-xl font-semibold leading-tight text-foreground truncate"
                    >
                      Campaña de recuperación por Email
                    </h3>
                    <p className="text-xs text-muted-foreground truncate">
                      {tenant.club.name} · Socios con +30 días sin visita y correo verificado
                    </p>
                  </div>
                </div>

                <motion.button
                  type="button"
                  data-testid="club-campaign-close"
                  onClick={() => setCampaignOpen(false)}
                  disabled={sendingCampaign}
                  aria-label="Cerrar campaña por email"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  transition={TAP_SPRING}
                  className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  <X className="size-4" />
                </motion.button>
              </div>

              {/* Cuerpo scrollable */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Destinatarios elegibles */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">
                      Destinatarios elegibles ({selectedEligibleIds.length} de{' '}
                      {eligibleCampaignMembers.length} seleccionados)
                    </p>
                    {eligibleCampaignMembers.length > 1 && (
                      <button
                        type="button"
                        disabled={sendingCampaign}
                        onClick={handleToggleAllRecipients}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {selectedEligibleIds.length === eligibleCampaignMembers.length
                          ? 'Deseleccionar todos'
                          : 'Seleccionar todos'}
                      </button>
                    )}
                  </div>

                  {ineligibleDormantCount > 0 && (
                    <div className="rounded-xl border border-border bg-subtle/60 px-3.5 py-2.5 text-xs text-muted-foreground flex items-start gap-2">
                      <AlertCircle className="size-4 text-secondary shrink-0 mt-0.5" />
                      <span>
                        Hay {ineligibleDormantCount}{' '}
                        {ineligibleDormantCount === 1
                          ? 'socio inactivo (+30 días)'
                          : 'socios inactivos (+30 días)'}{' '}
                        sin email verificado que se omiten automáticamente del envío.
                      </span>
                    </div>
                  )}

                  {eligibleCampaignMembers.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-subtle/35 p-5 text-center space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        No hay destinatarios elegibles en este momento
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Solo se incluyen socios verificados con email válido y al menos 30 días sin
                        registrar visita.
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                      {eligibleCampaignMembers.map((member) => {
                        const checked = selectedMemberIds.includes(member.id)
                        return (
                          <label
                            key={member.id}
                            className={cn(
                              'flex items-start gap-3 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors',
                              checked
                                ? 'border-primary/45 bg-primary-soft/45'
                                : 'border-border bg-background hover:bg-subtle/50'
                            )}
                          >
                            <input
                              type="checkbox"
                              data-testid={`club-campaign-recipient-${member.id}`}
                              checked={checked}
                              disabled={sendingCampaign}
                              onChange={() => handleToggleRecipient(member.id)}
                              className="mt-0.5 size-4 rounded accent-primary cursor-pointer shrink-0"
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-foreground truncate">
                                  {member.name}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="bill" className="tabular-nums">
                                    Hace {member.daysSinceLastVisit} días
                                  </Badge>
                                  <Badge variant="default" className="tabular-nums">
                                    {member.points} pts
                                  </Badge>
                                </div>
                              </div>
                              <p className="text-xs text-muted-foreground break-all">
                                {member.email}
                              </p>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Asunto y mensaje editables */}
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="club-campaign-subject"
                      className="text-xs font-semibold text-foreground"
                    >
                      Asunto del correo
                    </label>
                    <Input
                      id="club-campaign-subject"
                      data-testid="club-campaign-subject"
                      value={campaignSubject}
                      maxLength={140}
                      disabled={sendingCampaign}
                      onChange={(e) => {
                        setCampaignSubject(e.target.value)
                        setCampaignValidationError(null)
                      }}
                      placeholder={`Te extrañamos en ${tenant.name}...`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="club-campaign-message"
                      className="text-xs font-semibold text-foreground"
                    >
                      Mensaje
                    </label>
                    <textarea
                      id="club-campaign-message"
                      data-testid="club-campaign-message"
                      rows={5}
                      maxLength={3000}
                      value={campaignMessage}
                      disabled={sendingCampaign}
                      onChange={(e) => {
                        setCampaignMessage(e.target.value)
                        setCampaignValidationError(null)
                      }}
                      placeholder="Escribí un mensaje cálido para invitar a volver..."
                      className="flex w-full min-h-[120px] rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-ring-offset disabled:cursor-not-allowed disabled:opacity-50 resize-y"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Tip: podés usar <code className="font-mono font-semibold">{'{{nombre}}'}</code>
                      , <code className="font-mono font-semibold">{'{{puntos}}'}</code> y{' '}
                      <code className="font-mono font-semibold">{'{{local}}'}</code> para
                      personalizar cada correo automáticamente.
                    </p>
                  </div>
                </div>

                {/* Vista previa del correo en vivo */}
                {previewRecipient && (
                  <div
                    data-testid="club-campaign-preview"
                    className="rounded-xl border border-border bg-subtle/45 overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-border bg-card/80 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          Vista previa del correo
                        </span>
                        <Badge variant="outline">
                          Ejemplo para {previewRecipient.name.split(' ')[0]}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground break-all">
                        <span className="font-semibold text-foreground">Para:</span>{' '}
                        {previewRecipient.name} &lt;{previewRecipient.email}&gt;
                      </p>
                      <p className="text-foreground break-words">
                        <span className="font-semibold">Asunto:</span>{' '}
                        {renderCampaignTemplate(campaignSubject, previewRecipient, tenant.name)}
                      </p>
                    </div>
                    <div className="px-4 py-3.5 text-sm leading-relaxed text-foreground whitespace-pre-line break-words bg-card/40">
                      {renderCampaignTemplate(campaignMessage, previewRecipient, tenant.name)}
                    </div>
                  </div>
                )}
              </div>

              {/* Pie modal fijo con feedback visible al instante */}
              <div className="shrink-0 space-y-3 px-5 py-4 border-t border-border bg-card">
                {campaignValidationError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-status-bill/40 bg-bill-soft px-3.5 py-2.5 text-xs font-medium text-status-bill flex items-start gap-2"
                  >
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <span>{campaignValidationError}</span>
                  </div>
                )}

                {/* Resultado real del envío */}
                <AnimatePresence mode="wait" initial={false}>
                  {campaignResult && (
                    <motion.div
                      key={campaignResult.ok ? 'campaign-ok' : 'campaign-err'}
                      data-testid="club-campaign-result"
                      role={campaignResult.ok ? 'status' : 'alert'}
                      aria-live="polite"
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      className={cn(
                        'max-h-36 overflow-y-auto rounded-xl border p-3.5 space-y-1.5 text-xs',
                        campaignResult.ok
                          ? 'border-status-free/40 bg-free-soft text-foreground'
                          : 'border-status-bill/40 bg-bill-soft text-status-bill'
                      )}
                    >
                      <div className="flex items-start gap-2 font-semibold">
                        {campaignResult.ok ? (
                          <CheckCircle2 className="size-4 text-status-free shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="size-4 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-1 min-w-0">
                          {campaignResult.ok ? (
                            <p>
                              {campaignResult.sentCount > 0
                                ? `Campaña enviada: ${campaignResult.sentCount} ${
                                    campaignResult.sentCount === 1
                                      ? 'correo enviado'
                                      : 'correos enviados'
                                  }${
                                    campaignResult.failedCount > 0
                                      ? ` · ${campaignResult.failedCount} con error`
                                      : ''
                                  }.`
                                : campaignResult.error ||
                                  'No se encontraron destinatarios elegibles para el envío.'}
                            </p>
                          ) : (
                            <>
                              <p>No se pudo enviar la campaña por Email</p>
                              <p className="font-normal break-words">
                                {campaignResult.error ||
                                  'El servicio de correo no respondió correctamente.'}
                              </p>
                            </>
                          )}

                          {campaignResult.ok &&
                            campaignResult.provider &&
                            campaignResult.provider !== 'none' && (
                              <p className="font-normal text-muted-foreground">
                                Canal de envío:{' '}
                                {campaignResult.provider === 'apps_script'
                                  ? 'Google Apps Script'
                                  : 'Resend'}
                                {campaignResult.skippedCount > 0
                                  ? ` · ${campaignResult.skippedCount} omitidos sin email verificado`
                                  : ''}
                              </p>
                            )}

                          {campaignResult.results &&
                            campaignResult.results.some((r) => r.status === 'failed') && (
                              <ul className="pt-1 space-y-0.5 font-normal text-status-bill">
                                {campaignResult.results
                                  .filter((r) => r.status === 'failed')
                                  .map((item) => (
                                    <li key={item.memberId} className="break-all">
                                      • {item.name} ({item.email}):{' '}
                                      {item.error || 'Error de envío'}
                                    </li>
                                  ))}
                              </ul>
                            )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={sendingCampaign}
                    onClick={() => setCampaignOpen(false)}
                    className="min-h-11"
                  >
                    Cerrar
                  </Button>
                  <Button
                    type="button"
                    data-testid="club-campaign-send"
                    disabled={selectedEligibleIds.length === 0 || sendingCampaign}
                    onClick={() => void handleSendCampaign()}
                    className="min-h-11"
                  >
                    {sendingCampaign ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Enviando correos…
                      </>
                    ) : (
                      <>
                        <Send className="size-4" />
                        Enviar campaña por Email ({selectedEligibleIds.length})
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal de confirmación para eliminar socio del Club */}
      <AnimatePresence>
        {memberToDelete && (
          <motion.div
            key="club-delete-member-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-md p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="club-delete-member-title"
            data-testid="club-delete-member-modal"
            onClick={() => {
              if (!deletingMember) setMemberToDelete(null)
            }}
          >
            <motion.div
              key="club-delete-member-dialog"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.14 } }}
              transition={DIALOG_SPRING}
              className="w-full max-w-md rounded-2xl border border-border bg-card shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <span className="size-10 rounded-xl bg-bill-soft text-status-bill flex items-center justify-center shrink-0">
                    <Trash2 className="size-5" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h3
                      id="club-delete-member-title"
                      className="font-editorial text-xl font-semibold text-foreground leading-tight"
                    >
                      ¿Eliminar socio del Club?
                    </h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Vas a eliminar permanentemente a{' '}
                      <strong className="text-foreground">{memberToDelete.name}</strong> de{' '}
                      {tenant.club.name}. Se borrarán sus{' '}
                      <strong className="text-foreground tabular-nums">
                        {memberToDelete.points} pts
                      </strong>{' '}
                      ({memberToDelete.visits}{' '}
                      {memberToDelete.visits === 1 ? 'visita' : 'visitas'}) y se cerrará cualquier
                      sesión VIP activa. Esta acción no se puede deshacer.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="club-delete-member-cancel"
                    disabled={deletingMember}
                    onClick={() => setMemberToDelete(null)}
                    className="min-h-11"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    data-testid="club-delete-member-confirm"
                    disabled={deletingMember}
                    onClick={() => void handleConfirmDeleteMember()}
                    className="min-h-11 bg-status-bill text-white hover:bg-status-bill/90"
                  >
                    {deletingMember ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Eliminando…
                      </>
                    ) : (
                      <>
                        <Trash2 className="size-4" />
                        Sí, eliminar socio
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
