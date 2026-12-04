import { useMemo, useState } from 'react'
import { CheckCircle2, Gift, MessageCircle, Send, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ClubMember, TenantConfig } from '@/types/domain'

interface ClubCrmPanelProps {
  tenant: TenantConfig
  members: ClubMember[]
}

export function ClubCrmPanel({ tenant, members }: ClubCrmPanelProps) {
  const [campaignOpen, setCampaignOpen] = useState(false)
  const [selectedDormantId, setSelectedDormantId] = useState<string | null>(null)
  const [campaignSent, setCampaignSent] = useState(false)

  const dormantMembers = useMemo(
    () => members.filter((m) => m.daysSinceLastVisit >= 30),
    [members]
  )

  const previewMember =
    dormantMembers.find((m) => m.id === selectedDormantId) ??
    dormantMembers[0] ??
    members[0]

  const buildWhatsappMessage = (member: ClubMember) => {
    const firstName = member.name.split(' ')[0]
    return `Hola ${firstName} ☕ Hace ${member.daysSinceLastVisit} días que no te vemos por ${tenant.name} (${tenant.address}).\n\nTe guardamos una Cookie artesanal de Sucré Salé de regalo para acompañar tu próximo ${member.favoriteItem}.\n\nMostrá este mensaje en caja hasta el domingo y sumás +20 pts en ${tenant.club.name}. ¡Te esperamos!`
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1">
          <h2 className="font-editorial text-2xl font-semibold text-foreground">
            {tenant.club.name} · Base de Clientes
          </h2>
          <p className="text-sm text-muted-foreground">
            {members.length} clientes fidelizados · {dormantMembers.length} sin visitar el local hace más de 30 días.
          </p>
        </div>

        <Button
          size="lg"
          onClick={() => {
            setCampaignOpen(true)
            setCampaignSent(false)
          }}
        >
          <MessageCircle className="size-4" />
          Simular campaña de recuperación (+30 días sin visita)
        </Button>
      </div>

      {/* Simulador de campaña de recuperación por WhatsApp */}
      {campaignOpen && previewMember && (
        <Card className="border-primary/35 bg-card animate-pop-in">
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
              <div className="space-y-1.5">
                {dormantMembers.map((member) => {
                  const active = member.id === previewMember.id
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => setSelectedDormantId(member.id)}
                      className={cn(
                        'w-full rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer',
                        active
                          ? 'border-primary bg-primary-soft'
                          : 'border-border bg-background hover:bg-subtle/60'
                      )}
                    >
                      <p className="text-sm font-semibold text-foreground">{member.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Hace {member.daysSinceLastVisit} días · {member.favoriteItem}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-4">
              {/* Vista previa realista de burbuja de WhatsApp */}
              <div className="rounded-2xl border border-border bg-subtle/60 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="size-8 rounded-full bg-status-free text-white text-xs font-bold flex items-center justify-center">
                      WA
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {previewMember.name}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {previewMember.whatsapp}
                      </p>
                    </div>
                  </div>
                  <Badge variant="free">WhatsApp Business</Badge>
                </div>

                <div className="max-w-lg rounded-2xl rounded-tl-sm bg-card border border-border p-4 text-sm leading-relaxed text-foreground whitespace-pre-line shadow-xs">
                  {buildWhatsappMessage(previewMember)}
                  <div className="mt-2 text-right text-[11px] text-muted-foreground tabular-nums">
                    Enviado automáticamente · {tenant.name}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {campaignSent ? (
                  <p className="text-sm font-semibold text-status-free flex items-center gap-2">
                    <CheckCircle2 className="size-4" />
                    Campaña simulada enviada a {dormantMembers.length} socios inactivos.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Cada cliente recibe su nombre y su producto favorito del historial.
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setCampaignOpen(false)}>
                    Cerrar vista previa
                  </Button>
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
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabla de clientes registrados */}
      <Card>
        <CardHeader className="border-b border-border flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Users className="size-5 text-secondary" />
            Clientes registrados
          </CardTitle>
          <span className="text-xs text-muted-foreground tabular-nums">
            {members.length} en total
          </span>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-subtle/50 text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-5">Cliente</th>
                <th className="py-3 px-4">WhatsApp</th>
                <th className="py-3 px-4">Favorito</th>
                <th className="py-3 px-4">Puntos</th>
                <th className="py-3 px-4">Visitas</th>
                <th className="py-3 px-5 text-right">Última visita</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {members.map((member) => {
                const dormant = member.daysSinceLastVisit >= 30
                const pct = Math.min(
                  100,
                  Math.round((member.points / tenant.club.pointsRequired) * 100)
                )
                return (
                  <tr key={member.id} className="hover:bg-subtle/35 transition-colors">
                    <td className="py-3.5 px-5 font-semibold text-foreground">
                      {member.name}
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground tabular-nums">
                      {member.whatsapp}
                    </td>
                    <td className="py-3.5 px-4 text-foreground">
                      {member.favoriteItem}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-2 rounded-full bg-subtle overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold tabular-nums text-foreground">
                          {member.points}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-muted-foreground">
                      {member.visits}
                    </td>
                    <td className="py-3.5 px-5 text-right">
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
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
