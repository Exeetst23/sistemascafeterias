import { resolveTenant } from '@/config/tenants'
import type {
  CartItem,
  ClubMember,
  ClubSession,
  LiveAlert,
  Order,
  OrderStatus,
  OrderSubmitResult,
  PaymentMethod,
  RedeemRewardResult,
  SendOtpResult,
  TableState,
  TenantRuntimeState,
  VerifyOtpResult,
} from '@/types/domain'

export type SyncMode = 'cloud' | 'local'

export interface SyncFromCloudOptions {
  adminPin?: string | null
}

/**
 * Motor en tiempo real multi-dispositivo respaldado por Cloudflare D1 (`/api/:tenantId/*`).
 * Mantiene caché optimista local + BroadcastChannel para 0 ms de latencia en el mismo navegador
 * y fallback transparente si el entorno corre sin backend Worker.
 */
export interface RealtimeRepository {
  getState(tenantId: string): TenantRuntimeState
  getSyncMode(): SyncMode
  syncFromCloud(
    tenantId: string,
    options?: SyncFromCloudOptions
  ): Promise<{ state: TenantRuntimeState; connected: boolean }>
  subscribe(
    tenantId: string,
    listener: (state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void
  ): () => void

  // Admin PIN
  verifyAdminPin(tenantId: string, pin: string): Promise<{ ok: boolean; error?: string }>
  getStoredAdminPin(tenantId: string): string | null
  clearAdminPin(tenantId: string): void

  // Club 2FA, sesiones y canje de premios
  sendClubOtp(
    tenantId: string,
    payload: { name: string; email: string; whatsapp?: string }
  ): Promise<SendOtpResult>
  verifyClubOtp(tenantId: string, email: string, code: string): Promise<VerifyOtpResult>
  restoreClubSession(tenantId: string): Promise<ClubSession | null>
  getStoredClubSession(tenantId: string): ClubSession | null
  logoutClubSession(tenantId: string): void
  redeemClubReward(
    tenantId: string,
    rewardId: string,
    tableNumber: number
  ): Promise<RedeemRewardResult>

  // Salón & Pedidos
  submitOrder(
    tenantId: string,
    tableNumber: number,
    items: CartItem[],
    customerName?: string
  ): Promise<OrderSubmitResult>
  callWaiter(tenantId: string, tableNumber: number): LiveAlert
  requestBill(tenantId: string, tableNumber: number, paymentMethod: PaymentMethod): LiveAlert

  // Operaciones administrativas (envían X-Admin-Pin automáticamente)
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): void
  markTableAttended(tenantId: string, tableNumber: number): void
  closeTable(tenantId: string, tableNumber: number): void
  addClubPointsManual(
    tenantId: string,
    memberId: string,
    pointsDelta: number,
    reason?: string
  ): Promise<boolean>
  acknowledgeAlerts(tenantId: string): void
  resetDemo(tenantId: string): TenantRuntimeState

  // Métodos legacy compatibles con versiones previas de UI
  registerClubMember(tenantId: string, name: string, whatsapp: string): ClubMember
  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void
}

const STORAGE_PREFIX = 'gastro_saas_v1_'
const CHANNEL_PREFIX = 'gastro_saas_rt_'
const ADMIN_PIN_PREFIX = 'admin_pin_'
const CLUB_SESSION_PREFIX = 'club_session_'
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

interface BroadcastPayload {
  tenantId: string
  state: TenantRuntimeState
  alert?: LiveAlert
  senderId: string
}

interface LocalPendingOtp {
  name: string
  email: string
  whatsapp: string
  code: string
  expiresAt: number
}

const TAB_SENDER_ID =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2)}`

function minutesAgoISO(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString()
}

function daysAgoISO(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

function generateClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function createInitialState(tenantId: string): TenantRuntimeState {
  const tenant = resolveTenant(tenantId)
  const tables: Record<number, TableState> = {}

  for (let i = 1; i <= tenant.tableCount; i++) {
    tables[i] = {
      tableNumber: i,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }
  }

  const firstCoffee = tenant.menu[0]
  const sweetItem = tenant.menu.find((m) => m.category === 'dulce') ?? tenant.menu[0]
  const freshItem = tenant.menu.find((m) => m.category === 'jugos') ?? tenant.menu[0]
  const brunchItem = tenant.menu.find((m) => m.category === 'salado') ?? tenant.menu[0]

  const seedOrders: Order[] = [
    {
      id: `ORD-${tenant.id.slice(0, 3).toUpperCase()}-101`,
      tenantId: tenant.id,
      tableNumber: 2,
      status: 'preparing',
      createdAt: minutesAgoISO(9),
      updatedAt: minutesAgoISO(6),
      items: [
        {
          cartKey: `${firstCoffee.id}::entera`,
          menuItemId: firstCoffee.id,
          name: firstCoffee.name,
          unitPrice: firstCoffee.price,
          quantity: 2,
          image: firstCoffee.image,
          options: [
            {
              groupId: 'milk',
              groupLabel: 'Tipo de leche',
              optionId: 'entera',
              optionLabel: 'Leche entera',
              priceDelta: 0,
            },
          ],
          notes: 'Bien calientes',
        },
        {
          cartKey: `${sweetItem.id}::base`,
          menuItemId: sweetItem.id,
          name: sweetItem.name,
          unitPrice: sweetItem.price,
          quantity: 1,
          image: sweetItem.image,
          options: [],
          notes: '',
        },
      ],
      total: firstCoffee.price * 2 + sweetItem.price,
    },
    {
      id: `ORD-${tenant.id.slice(0, 3).toUpperCase()}-102`,
      tenantId: tenant.id,
      tableNumber: 6,
      status: 'delivered',
      createdAt: minutesAgoISO(28),
      updatedAt: minutesAgoISO(19),
      items: [
        {
          cartKey: `${brunchItem.id}::campo`,
          menuItemId: brunchItem.id,
          name: brunchItem.name,
          unitPrice: brunchItem.price,
          quantity: 1,
          image: brunchItem.image,
          options: [],
          notes: '',
        },
        {
          cartKey: `${freshItem.id}::base`,
          menuItemId: freshItem.id,
          name: freshItem.name,
          unitPrice: freshItem.price,
          quantity: 1,
          image: freshItem.image,
          options: [],
          notes: 'Poco hielo',
        },
      ],
      total: brunchItem.price + freshItem.price,
    },
  ]

  tables[2] = {
    tableNumber: 2,
    status: 'occupied',
    currentTotal: seedOrders[0].total,
    activeOrderIds: [seedOrders[0].id],
    lastEventAt: seedOrders[0].createdAt,
  }

  tables[6] = {
    tableNumber: 6,
    status: 'occupied',
    currentTotal: seedOrders[1].total,
    activeOrderIds: [seedOrders[1].id],
    lastEventAt: seedOrders[1].createdAt,
  }

  const seedMembers: ClubMember[] = [
    {
      id: `${tenant.id}-mem-1`,
      tenantId: tenant.id,
      name: 'Camila Pereyra',
      whatsapp: '+54 9 3482 541290',
      email: 'camila.pereyra@gmail.com',
      verified: true,
      coupon: tenant.club.welcomeCouponCode,
      points: 80,
      visits: 7,
      joinedAt: daysAgoISO(95),
      lastVisitAt: daysAgoISO(3),
      daysSinceLastVisit: 3,
      favoriteItem: 'Flat White',
      welcomeCouponRedeemed: true,
    },
    {
      id: `${tenant.id}-mem-2`,
      tenantId: tenant.id,
      name: 'Luciano Benítez',
      whatsapp: '+54 9 3482 612044',
      email: 'luciano.benitez@gmail.com',
      verified: true,
      coupon: tenant.club.welcomeCouponCode,
      points: 60,
      visits: 5,
      joinedAt: daysAgoISO(120),
      lastVisitAt: daysAgoISO(36),
      daysSinceLastVisit: 36,
      favoriteItem: 'Tostón de Palta y Huevo Revuelto',
      welcomeCouponRedeemed: true,
    },
    {
      id: `${tenant.id}-mem-3`,
      tenantId: tenant.id,
      name: 'Sofía Nardelli',
      whatsapp: '+54 9 3482 409812',
      email: 'sofia.nardelli@gmail.com',
      verified: true,
      coupon: tenant.club.welcomeCouponCode,
      points: 40,
      visits: 3,
      joinedAt: daysAgoISO(88),
      lastVisitAt: daysAgoISO(42),
      daysSinceLastVisit: 42,
      favoriteItem: 'Bowl de Yogur Griego con Frutas y Granola',
      welcomeCouponRedeemed: false,
    },
    {
      id: `${tenant.id}-mem-4`,
      tenantId: tenant.id,
      name: 'Martín Sponton',
      whatsapp: '+54 9 3482 587321',
      email: 'martin.sponton@gmail.com',
      verified: true,
      coupon: tenant.club.welcomeCouponCode,
      points: 100,
      visits: 9,
      joinedAt: daysAgoISO(140),
      lastVisitAt: daysAgoISO(1),
      daysSinceLastVisit: 1,
      favoriteItem: 'Capuchino Bohemia',
      welcomeCouponRedeemed: true,
    },
    {
      id: `${tenant.id}-mem-5`,
      tenantId: tenant.id,
      name: 'Valentina Cian',
      whatsapp: '+54 9 3482 663109',
      email: 'valentina.cian@gmail.com',
      verified: true,
      coupon: tenant.club.welcomeCouponCode,
      points: 20,
      visits: 2,
      joinedAt: daysAgoISO(64),
      lastVisitAt: daysAgoISO(33),
      daysSinceLastVisit: 33,
      favoriteItem: 'Jugo Natural de Zanahoria y Naranja',
      welcomeCouponRedeemed: false,
    },
  ]

  return {
    tenantId: tenant.id,
    tables,
    orders: seedOrders,
    clubMembers: seedMembers,
    alerts: [],
    updatedAt: new Date().toISOString(),
  }
}

function storageKey(tenantId: string): string {
  return `${STORAGE_PREFIX}${tenantId}`
}

function adminPinKey(tenantId: string): string {
  return `${ADMIN_PIN_PREFIX}${tenantId}`
}

function clubSessionKey(tenantId: string): string {
  return `${CLUB_SESSION_PREFIX}${tenantId}`
}

function apiBase(tenantId: string): string {
  return `/api/${encodeURIComponent(tenantId)}`
}

function isValidState(value: unknown): value is TenantRuntimeState {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<TenantRuntimeState>
  return Boolean(
    candidate.tenantId &&
      candidate.tables &&
      typeof candidate.tables === 'object' &&
      Array.isArray(candidate.orders) &&
      Array.isArray(candidate.clubMembers)
  )
}

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').includes('application/json')
}

class CloudRealtimeStore implements RealtimeRepository {
  private channels = new Map<string, BroadcastChannel>()
  private listeners = new Map<
    string,
    Set<(state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void>
  >()
  private seenAlertIds = new Map<string, Set<string>>()
  private initializedCloudTenants = new Set<string>()
  private pendingMutations = new Map<string, number>()
  private adminPins = new Map<string, string>()
  private localOtps = new Map<string, LocalPendingOtp>()
  private syncMode: SyncMode = 'local'

  getSyncMode(): SyncMode {
    return this.syncMode
  }

  getStoredAdminPin(tenantId: string): string | null {
    const resolved = resolveTenant(tenantId).id
    const fromMem = this.adminPins.get(resolved)
    if (fromMem) return fromMem
    if (typeof window === 'undefined') return null
    try {
      const stored = window.sessionStorage.getItem(adminPinKey(resolved))
      if (stored && stored.trim().length > 0) {
        this.adminPins.set(resolved, stored.trim())
        return stored.trim()
      }
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
    return null
  }

  private saveAdminPin(tenantId: string, pin: string): void {
    const resolved = resolveTenant(tenantId).id
    const clean = pin.trim()
    this.adminPins.set(resolved, clean)
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem(adminPinKey(resolved), clean)
    } catch {
      // Ignorar
    }
  }

  clearAdminPin(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    this.adminPins.delete(resolved)
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.removeItem(adminPinKey(resolved))
    } catch {
      // Ignorar
    }
  }

  async verifyAdminPin(
    tenantId: string,
    pin: string
  ): Promise<{ ok: boolean; error?: string }> {
    const tenant = resolveTenant(tenantId)
    const cleanPin = pin.trim()
    if (!cleanPin) {
      return { ok: false, error: 'Ingresá el PIN de administrador.' }
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`${apiBase(tenant.id)}/admin/verify-pin`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Pin': cleanPin,
          },
          body: JSON.stringify({ pin: cleanPin }),
        })

        if (isJsonResponse(res)) {
          const data = (await res.json()) as { ok?: boolean; error?: string }
          if (res.ok && data.ok) {
            this.syncMode = 'cloud'
            this.saveAdminPin(tenant.id, cleanPin)
            return { ok: true }
          }
          return { ok: false, error: data.error || 'PIN incorrecto' }
        }
      } catch {
        // Fallback local si no hay Worker disponible
      }
    }

    if (cleanPin === tenant.adminPin) {
      this.saveAdminPin(tenant.id, cleanPin)
      return { ok: true }
    }
    return { ok: false, error: 'PIN incorrecto' }
  }

  getStoredClubSession(tenantId: string): ClubSession | null {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return null
    try {
      const raw = window.localStorage.getItem(clubSessionKey(resolved))
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<ClubSession>
      if (parsed && typeof parsed.sessionToken === 'string' && parsed.member?.id) {
        return {
          sessionToken: parsed.sessionToken,
          member: parsed.member,
        }
      }
    } catch {
      // Ignorar sesión corrupta
    }
    return null
  }

  private saveClubSession(tenantId: string, session: ClubSession): void {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(clubSessionKey(resolved), JSON.stringify(session))
    } catch {
      // Ignorar
    }
  }

  logoutClubSession(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return
    try {
      window.localStorage.removeItem(clubSessionKey(resolved))
    } catch {
      // Ignorar
    }
  }

  async sendClubOtp(
    tenantId: string,
    payload: { name: string; email: string; whatsapp?: string }
  ): Promise<SendOtpResult> {
    const resolved = resolveTenant(tenantId).id
    const cleanName = payload.name.trim()
    const normalizedEmail = payload.email.trim().toLowerCase()
    const cleanWhatsapp = (payload.whatsapp ?? '').trim()

    if (cleanName.length < 2) {
      return { ok: false, sent: false, error: 'Ingresá tu nombre (mínimo 2 caracteres).' }
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return { ok: false, sent: false, error: 'Ingresá un correo electrónico válido.' }
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`${apiBase(resolved)}/club/send-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            email: normalizedEmail,
            whatsapp: cleanWhatsapp || undefined,
          }),
        })

        if (isJsonResponse(res)) {
          const data = (await res.json()) as SendOtpResult
          if (res.ok && data.ok) {
            this.syncMode = 'cloud'
          }
          return data
        }
      } catch {
        // Fallback offline transparente
      }
    }

    const demoCode = '123456'
    this.localOtps.set(`${resolved}::${normalizedEmail}`, {
      name: cleanName,
      email: normalizedEmail,
      whatsapp: cleanWhatsapp,
      code: demoCode,
      expiresAt: Date.now() + 10 * 60_000,
    })

    return {
      ok: true,
      sent: false,
      demoCode,
      expiresInMinutes: 10,
      fallbackReason: 'offline_demo',
    }
  }

  async verifyClubOtp(
    tenantId: string,
    email: string,
    code: string
  ): Promise<VerifyOtpResult> {
    const tenant = resolveTenant(tenantId)
    const normalizedEmail = email.trim().toLowerCase()
    const cleanCode = code.replace(/\D/g, '').trim()

    if (!EMAIL_REGEX.test(normalizedEmail) || cleanCode.length !== 6) {
      return { ok: false, error: 'Ingresá tu email y el código de 6 dígitos.' }
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`${apiBase(tenant.id)}/club/verify-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: normalizedEmail, code: cleanCode }),
        })

        if (isJsonResponse(res)) {
          const data = (await res.json()) as VerifyOtpResult
          if (res.ok && data.ok && data.sessionToken && data.member) {
            this.saveClubSession(tenant.id, {
              sessionToken: data.sessionToken,
              member: data.member,
            })
            if (isValidState(data.state)) {
              this.applyCloudState(tenant.id, data.state, { suppressAlerts: true })
            }
            return data
          }
          return {
            ok: false,
            error: data.error || 'El código ingresado es incorrecto o venció.',
          }
        }
      } catch {
        // Fallback offline
      }
    }

    const pending = this.localOtps.get(`${tenant.id}::${normalizedEmail}`)
    const expectedCode = pending?.code ?? '123456'
    if (cleanCode !== expectedCode) {
      return { ok: false, error: 'El código ingresado es incorrecto.' }
    }
    if (pending && pending.expiresAt < Date.now()) {
      return { ok: false, error: 'El código venció. Pedí uno nuevo.' }
    }

    const state = this.getState(tenant.id)
    const now = new Date().toISOString()
    const existing = state.clubMembers.find(
      (m) => m.email?.toLowerCase() === normalizedEmail
    )

    const member: ClubMember = existing
      ? {
          ...existing,
          name: pending?.name || existing.name,
          whatsapp: pending?.whatsapp || existing.whatsapp,
          email: normalizedEmail,
          verified: true,
          coupon: existing.coupon ?? tenant.club.welcomeCouponCode,
          lastVisitAt: now,
          daysSinceLastVisit: 0,
        }
      : {
          id: generateClientId('mem'),
          tenantId: tenant.id,
          name: pending?.name || normalizedEmail.split('@')[0],
          whatsapp: pending?.whatsapp || '',
          email: normalizedEmail,
          verified: true,
          coupon: tenant.club.welcomeCouponCode,
          points: 20,
          visits: 1,
          joinedAt: now,
          lastVisitAt: now,
          daysSinceLastVisit: 0,
          favoriteItem: tenant.menu[0]?.name ?? 'Flat White',
          welcomeCouponRedeemed: false,
        }

    const sessionToken = generateClientId('sess')
    this.localOtps.delete(`${tenant.id}::${normalizedEmail}`)

    const nextMembers = existing
      ? state.clubMembers.map((m) => (m.id === existing.id ? member : m))
      : [member, ...state.clubMembers]

    const alert: LiveAlert = {
      id: generateClientId('alert'),
      tenantId: tenant.id,
      type: 'club',
      message: `${member.name} verificó su cuenta en ${tenant.club.name}`,
      createdAt: now,
      acknowledged: false,
    }

    const nextState = this.saveAndBroadcast(
      tenant.id,
      {
        ...state,
        clubMembers: nextMembers,
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    this.saveClubSession(tenant.id, { sessionToken, member })
    return { ok: true, sessionToken, member, state: nextState }
  }

  async restoreClubSession(tenantId: string): Promise<ClubSession | null> {
    const resolved = resolveTenant(tenantId).id
    const stored = this.getStoredClubSession(resolved)
    if (!stored) return null

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`${apiBase(resolved)}/club/me`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'X-Club-Session': stored.sessionToken,
          },
        })

        if (res.status === 401) {
          this.logoutClubSession(resolved)
          return null
        }

        if (res.ok && isJsonResponse(res)) {
          const data = (await res.json()) as { ok?: boolean; member?: ClubMember }
          if (data.ok && data.member) {
            const refreshed: ClubSession = {
              sessionToken: stored.sessionToken,
              member: data.member,
            }
            this.saveClubSession(resolved, refreshed)
            return refreshed
          }
        }
      } catch {
        // Fallback offline: mantener sesión local
      }
    }

    const localMatch = this.getState(resolved).clubMembers.find(
      (m) => m.id === stored.member.id
    )
    if (localMatch) {
      const reconciled: ClubSession = {
        sessionToken: stored.sessionToken,
        member: localMatch,
      }
      this.saveClubSession(resolved, reconciled)
      return reconciled
    }

    return stored
  }

  async redeemClubReward(
    tenantId: string,
    rewardId: string,
    tableNumber: number
  ): Promise<RedeemRewardResult> {
    const tenant = resolveTenant(tenantId)
    const session = this.getStoredClubSession(tenant.id)
    if (!session) {
      return { ok: false, error: 'Iniciá sesión en el Club para canjear premios.' }
    }

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`${apiBase(tenant.id)}/club/redeem`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Club-Session': session.sessionToken,
          },
          body: JSON.stringify({
            sessionToken: session.sessionToken,
            rewardId,
            tableNumber,
          }),
        })

        if (isJsonResponse(res)) {
          const data = (await res.json()) as RedeemRewardResult
          if (res.status === 401) {
            this.logoutClubSession(tenant.id)
            return { ok: false, error: data.error || 'Sesión expirada' }
          }
          if (res.ok && data.ok && data.member) {
            this.saveClubSession(tenant.id, {
              sessionToken: session.sessionToken,
              member: data.member,
            })
            if (isValidState(data.state)) {
              this.applyCloudState(tenant.id, data.state, { suppressAlerts: true })
            }
            return data
          }
          return {
            ok: false,
            error: data.error || 'No se pudo completar el canje.',
          }
        }
      } catch {
        // Fallback local si no hay Worker disponible
      }
    }

    const reward = tenant.club.rewards.find((r) => r.id === rewardId)
    if (!reward) {
      return { ok: false, error: 'Premio no encontrado.' }
    }

    const state = this.getState(tenant.id)
    const currentMember =
      state.clubMembers.find((m) => m.id === session.member.id) ?? session.member

    if (currentMember.points < reward.pointsCost) {
      return { ok: false, error: 'Te faltan puntos para canjear este premio' }
    }

    const now = new Date().toISOString()
    const updatedMember: ClubMember = {
      ...currentMember,
      points: currentMember.points - reward.pointsCost,
      lastVisitAt: now,
      daysSinceLastVisit: 0,
    }

    const orderId = `CANJE-${tenant.id.slice(0, 3).toUpperCase()}-${generateClientId('rw').slice(-6).toUpperCase()}`
    const contactInfo = updatedMember.email || updatedMember.whatsapp || 'Socio verificado'
    const rewardItem: CartItem = {
      cartKey: `reward::${reward.id}::${Date.now()}`,
      menuItemId: reward.id,
      name: `🎁 CANJE CLUB: ${reward.title} — Socio: ${updatedMember.name}`,
      unitPrice: 0,
      quantity: 1,
      image: tenant.logoUrl,
      options: [],
      notes: `Canje de ${reward.pointsCost} pts (${contactInfo})`,
    }

    const order: Order = {
      id: orderId,
      tenantId: tenant.id,
      tableNumber,
      items: [rewardItem],
      total: 0,
      status: 'new',
      createdAt: now,
      updatedAt: now,
      customerName: updatedMember.name,
      isRewardRedemption: true,
    }

    const prevTable = state.tables[tableNumber] ?? {
      tableNumber,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }
    const nextTable: TableState = {
      ...prevTable,
      status: prevTable.status === 'free' ? 'occupied' : prevTable.status,
      activeOrderIds: [order.id, ...prevTable.activeOrderIds],
      lastEventAt: now,
    }

    const alert: LiveAlert = {
      id: generateClientId('alert'),
      tenantId: tenant.id,
      type: 'order',
      tableNumber,
      message: `Mesa ${tableNumber} · 🎁 CANJE CLUB: ${reward.title} — ${updatedMember.name}`,
      createdAt: now,
      acknowledged: false,
    }

    const hasMemberInState = state.clubMembers.some((m) => m.id === updatedMember.id)
    const nextMembers = hasMemberInState
      ? state.clubMembers.map((m) => (m.id === updatedMember.id ? updatedMember : m))
      : [updatedMember, ...state.clubMembers]

    const nextState = this.saveAndBroadcast(
      tenant.id,
      {
        ...state,
        tables: { ...state.tables, [tableNumber]: nextTable },
        orders: [order, ...state.orders],
        clubMembers: nextMembers,
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    this.saveClubSession(tenant.id, {
      sessionToken: session.sessionToken,
      member: updatedMember,
    })

    return { ok: true, order, member: updatedMember, state: nextState }
  }

  private getSeenSet(tenantId: string): Set<string> {
    let set = this.seenAlertIds.get(tenantId)
    if (!set) {
      set = new Set<string>()
      this.seenAlertIds.set(tenantId, set)
    }
    return set
  }

  private getChannel(tenantId: string): BroadcastChannel | null {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null
    let ch = this.channels.get(tenantId)
    if (!ch) {
      ch = new BroadcastChannel(`${CHANNEL_PREFIX}${tenantId}`)
      ch.onmessage = (event: MessageEvent<BroadcastPayload>) => {
        const data = event.data
        if (!data || data.senderId === TAB_SENDER_ID) return
        if (data.alert) {
          this.getSeenSet(tenantId).add(data.alert.id)
        }
        this.emitLocal(tenantId, data.state, data.alert)
      }
      this.channels.set(tenantId, ch)
    }
    return ch
  }

  private emitLocal(tenantId: string, state: TenantRuntimeState, alert?: LiveAlert): void {
    const subs = this.listeners.get(tenantId)
    if (!subs) return
    subs.forEach((fn) => fn(state, alert, this.syncMode))
  }

  private persistCache(tenantId: string, state: TenantRuntimeState): void {
    try {
      localStorage.setItem(storageKey(tenantId), JSON.stringify(state))
    } catch {
      // Ignorar cuota llena en navegación privada
    }
  }

  private saveAndBroadcast(
    tenantId: string,
    state: TenantRuntimeState,
    alert?: LiveAlert
  ): TenantRuntimeState {
    const stamped: TenantRuntimeState = {
      ...state,
      updatedAt: new Date().toISOString(),
    }
    if (alert) {
      this.getSeenSet(tenantId).add(alert.id)
    }
    this.persistCache(tenantId, stamped)

    const payload: BroadcastPayload = {
      tenantId,
      state: stamped,
      alert,
      senderId: TAB_SENDER_ID,
    }
    this.getChannel(tenantId)?.postMessage(payload)
    this.emitLocal(tenantId, stamped, alert)
    return stamped
  }

  private applyCloudState(
    tenantId: string,
    remoteState: TenantRuntimeState,
    options?: { suppressAlerts?: boolean }
  ): TenantRuntimeState {
    this.syncMode = 'cloud'
    const seen = this.getSeenSet(tenantId)
    const isFirstCloudLoad = !this.initializedCloudTenants.has(tenantId)
    this.initializedCloudTenants.add(tenantId)

    let newlyArrivedAlert: LiveAlert | undefined

    if (isFirstCloudLoad || options?.suppressAlerts) {
      for (const alert of remoteState.alerts) {
        seen.add(alert.id)
      }
    } else {
      for (const alert of remoteState.alerts) {
        if (!seen.has(alert.id)) {
          seen.add(alert.id)
          if (!alert.acknowledged && !newlyArrivedAlert) {
            newlyArrivedAlert = alert
          }
        }
      }
    }

    this.persistCache(tenantId, remoteState)
    this.emitLocal(tenantId, remoteState, newlyArrivedAlert)
    return remoteState
  }

  private async runCloudMutation(
    tenantId: string,
    path: string,
    method: 'POST' | 'PATCH' | 'PUT',
    body: unknown,
    options?: { clearSeenAlerts?: boolean; requireAdmin?: boolean }
  ): Promise<{ ok: boolean; status: number }> {
    if (typeof fetch === 'undefined') return { ok: false, status: 0 }
    const currentPending = this.pendingMutations.get(tenantId) ?? 0
    this.pendingMutations.set(tenantId, currentPending + 1)

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (options?.requireAdmin) {
        const pin = this.getStoredAdminPin(tenantId)
        if (pin) {
          headers['X-Admin-Pin'] = pin
        }
      }

      const res = await fetch(`${apiBase(tenantId)}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      })

      if (!res.ok) return { ok: false, status: res.status }
      if (!isJsonResponse(res)) return { ok: false, status: res.status }

      const payload = (await res.json()) as { state?: TenantRuntimeState }
      if (options?.clearSeenAlerts) {
        this.getSeenSet(tenantId).clear()
      }
      if (isValidState(payload.state)) {
        // Las alertas originadas por esta misma pestaña no deben volver a sonar aquí.
        this.applyCloudState(tenantId, payload.state, { suppressAlerts: true })
      }
      return { ok: true, status: res.status }
    } catch {
      this.syncMode = 'local'
      return { ok: false, status: 0 }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(tenantId) ?? 1) - 1)
      this.pendingMutations.set(tenantId, remaining)
    }
  }

  async syncFromCloud(
    tenantId: string,
    options?: SyncFromCloudOptions
  ): Promise<{ state: TenantRuntimeState; connected: boolean }> {
    const resolved = resolveTenant(tenantId).id
    if (typeof fetch === 'undefined') {
      return { state: this.getState(resolved), connected: false }
    }

    // Evitar pisar un cambio optimista mientras la mutación todavía viaja a D1.
    if ((this.pendingMutations.get(resolved) ?? 0) > 0) {
      return { state: this.getState(resolved), connected: this.syncMode === 'cloud' }
    }

    try {
      const pinToUse =
        options && 'adminPin' in options
          ? options.adminPin ?? null
          : this.getStoredAdminPin(resolved)

      const headers: Record<string, string> = { Accept: 'application/json' }
      if (pinToUse) {
        headers['X-Admin-Pin'] = pinToUse
      }

      const res = await fetch(`${apiBase(resolved)}/state`, {
        method: 'GET',
        cache: 'no-store',
        headers,
      })

      if (!res.ok) {
        this.syncMode = 'local'
        return { state: this.getState(resolved), connected: false }
      }

      if (!isJsonResponse(res)) {
        this.syncMode = 'local'
        return { state: this.getState(resolved), connected: false }
      }

      const data: unknown = await res.json()
      if (!isValidState(data)) {
        this.syncMode = 'local'
        return { state: this.getState(resolved), connected: false }
      }

      const reconciled = this.applyCloudState(resolved, data)
      return { state: reconciled, connected: true }
    } catch {
      this.syncMode = 'local'
      return { state: this.getState(resolved), connected: false }
    }
  }

  getState(tenantId: string): TenantRuntimeState {
    const resolved = resolveTenant(tenantId).id
    try {
      const raw = localStorage.getItem(storageKey(resolved))
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (isValidState(parsed)) {
          return parsed
        }
      }
    } catch {
      // Si el JSON está corrupto regeneramos semilla
    }
    const fresh = createInitialState(resolved)
    this.persistCache(resolved, fresh)
    return fresh
  }

  subscribe(
    tenantId: string,
    listener: (state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void
  ): () => void {
    const resolved = resolveTenant(tenantId).id
    this.getChannel(resolved)

    let set = this.listeners.get(resolved)
    if (!set) {
      set = new Set()
      this.listeners.set(resolved, set)
    }
    set.add(listener)

    const onStorage = (e: StorageEvent) => {
      if (e.key !== storageKey(resolved) || !e.newValue) return
      try {
        const next: unknown = JSON.parse(e.newValue)
        if (!isValidState(next)) return
        const newestAlert = next.alerts[0]
        const unseen =
          newestAlert &&
          !newestAlert.acknowledged &&
          !this.getSeenSet(resolved).has(newestAlert.id)
        if (unseen && newestAlert) {
          this.getSeenSet(resolved).add(newestAlert.id)
          listener(next, newestAlert, this.syncMode)
        } else {
          listener(next, undefined, this.syncMode)
        }
      } catch {
        // Ignorar
      }
    }

    window.addEventListener('storage', onStorage)

    return () => {
      set?.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  }

  async submitOrder(
    tenantId: string,
    tableNumber: number,
    items: CartItem[],
    customerName?: string
  ): Promise<OrderSubmitResult> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const clubSession = this.getStoredClubSession(resolved)
    const now = new Date().toISOString()
    const total = items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0)
    const itemCount = items.reduce((s, i) => s + i.quantity, 0)

    const orderNumber = 101 + state.orders.length
    const suffix =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().slice(0, 4).toUpperCase()
        : Math.random().toString(36).slice(2, 6).toUpperCase()

    const resolvedCustomerName = customerName || clubSession?.member.name
    const order: Order = {
      id: `ORD-${resolved.slice(0, 3).toUpperCase()}-${orderNumber}-${suffix}`,
      tenantId: resolved,
      tableNumber,
      items,
      total,
      status: 'new',
      createdAt: now,
      updatedAt: now,
      customerName: resolvedCustomerName,
    }

    const prevTable = state.tables[tableNumber] ?? {
      tableNumber,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }

    const nextTable: TableState = {
      ...prevTable,
      status:
        prevTable.status === 'calling_waiter' || prevTable.status === 'requesting_bill'
          ? prevTable.status
          : 'occupied',
      currentTotal: prevTable.currentTotal + total,
      activeOrderIds: [order.id, ...prevTable.activeOrderIds],
      lastEventAt: now,
    }

    const alert: LiveAlert = {
      id: `alert_${Date.now()}_${suffix}`,
      tenantId: resolved,
      type: 'order',
      tableNumber,
      message: `Mesa ${tableNumber} envió un pedido (${itemCount} ${itemCount === 1 ? 'ítem' : 'ítems'})`,
      createdAt: now,
      acknowledged: false,
    }

    this.saveAndBroadcast(
      resolved,
      {
        ...state,
        tables: { ...state.tables, [tableNumber]: nextTable },
        orders: [order, ...state.orders],
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    if (typeof fetch !== 'undefined') {
      const currentPending = this.pendingMutations.get(resolved) ?? 0
      this.pendingMutations.set(resolved, currentPending + 1)
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (clubSession?.sessionToken) {
          headers['X-Club-Session'] = clubSession.sessionToken
        }

        const res = await fetch(`${apiBase(resolved)}/orders`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            id: order.id,
            tableNumber,
            items,
            customerName: resolvedCustomerName,
            ...(clubSession?.sessionToken
              ? { clubSessionToken: clubSession.sessionToken }
              : {}),
          }),
        })

        if (res.ok && isJsonResponse(res)) {
          const payload = (await res.json()) as {
            order?: Order
            pointsEarned?: number
            member?: ClubMember
            state?: TenantRuntimeState
          }
          if (payload.member && clubSession) {
            this.saveClubSession(resolved, {
              sessionToken: clubSession.sessionToken,
              member: payload.member,
            })
          }
          if (isValidState(payload.state)) {
            this.applyCloudState(resolved, payload.state, { suppressAlerts: true })
          }
          return {
            order: payload.order ?? order,
            pointsEarned: payload.pointsEarned,
            member: payload.member,
          }
        }
      } catch {
        this.syncMode = 'local'
      } finally {
        const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
        this.pendingMutations.set(resolved, remaining)
      }
    }

    // Fallback local: calcular puntos si existe sesión verificada activa
    if (clubSession) {
      const pointsEarned = total >= 1000 ? Math.floor(total / 1000) : 0
      const updatedMember: ClubMember = {
        ...clubSession.member,
        points: clubSession.member.points + pointsEarned,
        visits: clubSession.member.visits + 1,
        lastVisitAt: now,
        daysSinceLastVisit: 0,
      }
      this.saveClubSession(resolved, {
        sessionToken: clubSession.sessionToken,
        member: updatedMember,
      })

      const latest = this.getState(resolved)
      const existsInLocal = latest.clubMembers.some((m) => m.id === updatedMember.id)
      if (existsInLocal) {
        this.saveAndBroadcast(resolved, {
          ...latest,
          clubMembers: latest.clubMembers.map((m) =>
            m.id === updatedMember.id ? updatedMember : m
          ),
        })
      }

      return {
        order: { ...order, pointsEarned },
        pointsEarned,
        member: updatedMember,
      }
    }

    return { order }
  }

  callWaiter(tenantId: string, tableNumber: number): LiveAlert {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()
    const prevTable = state.tables[tableNumber] ?? {
      tableNumber,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }

    const alert: LiveAlert = {
      id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: resolved,
      type: 'waiter',
      tableNumber,
      message: `Mesa ${tableNumber} está llamando al mozo`,
      createdAt: now,
      acknowledged: false,
    }

    this.saveAndBroadcast(
      resolved,
      {
        ...state,
        tables: {
          ...state.tables,
          [tableNumber]: {
            ...prevTable,
            status: 'calling_waiter',
            waiterCalledAt: now,
            lastEventAt: now,
          },
        },
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    void this.runCloudMutation(resolved, `/salon/${tableNumber}/call-waiter`, 'POST', {})

    return alert
  }

  requestBill(tenantId: string, tableNumber: number, paymentMethod: PaymentMethod): LiveAlert {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()
    const prevTable = state.tables[tableNumber] ?? {
      tableNumber,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }

    const paymentLabels: Record<PaymentMethod, string> = {
      efectivo: 'Efectivo',
      transferencia: 'Transferencia / QR',
      tarjeta: 'Tarjeta Débito/Crédito',
    }

    const alert: LiveAlert = {
      id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: resolved,
      type: 'bill',
      tableNumber,
      message: `Mesa ${tableNumber} pidió la cuenta (${paymentLabels[paymentMethod]})`,
      createdAt: now,
      acknowledged: false,
    }

    this.saveAndBroadcast(
      resolved,
      {
        ...state,
        tables: {
          ...state.tables,
          [tableNumber]: {
            ...prevTable,
            status: 'requesting_bill',
            billRequestedAt: now,
            paymentMethod,
            lastEventAt: now,
          },
        },
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    void this.runCloudMutation(resolved, `/salon/${tableNumber}/request-bill`, 'POST', {
      paymentMethod,
    })

    return alert
  }

  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()

    const nextOrders = state.orders.map((ord) =>
      ord.id === orderId ? { ...ord, status, updatedAt: now } : ord
    )

    this.saveAndBroadcast(resolved, {
      ...state,
      orders: nextOrders,
    })

    void this.runCloudMutation(
      resolved,
      `/orders/${encodeURIComponent(orderId)}/status`,
      'PATCH',
      { status },
      { requireAdmin: true }
    )
  }

  markTableAttended(tenantId: string, tableNumber: number): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return

    const nextStatus =
      table.currentTotal > 0 || table.activeOrderIds.length > 0 ? 'occupied' : 'free'

    this.saveAndBroadcast(resolved, {
      ...state,
      tables: {
        ...state.tables,
        [tableNumber]: {
          ...table,
          status: nextStatus,
          waiterCalledAt: undefined,
          lastEventAt: new Date().toISOString(),
        },
      },
      alerts: state.alerts.map((a) =>
        a.tableNumber === tableNumber ? { ...a, acknowledged: true } : a
      ),
    })

    void this.runCloudMutation(
      resolved,
      `/tables/${tableNumber}`,
      'PATCH',
      {
        action: 'mark_attended',
        status: nextStatus,
      },
      { requireAdmin: true }
    )
  }

  closeTable(tenantId: string, tableNumber: number): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return

    const now = new Date().toISOString()
    const nextOrders = state.orders.map((ord) =>
      ord.tableNumber === tableNumber && ord.status !== 'delivered'
        ? { ...ord, status: 'delivered' as OrderStatus, updatedAt: now }
        : ord
    )

    this.saveAndBroadcast(resolved, {
      ...state,
      tables: {
        ...state.tables,
        [tableNumber]: {
          tableNumber,
          status: 'free',
          currentTotal: 0,
          activeOrderIds: [],
          lastEventAt: now,
        },
      },
      orders: nextOrders,
      alerts: state.alerts.map((a) =>
        a.tableNumber === tableNumber ? { ...a, acknowledged: true } : a
      ),
    })

    void this.runCloudMutation(
      resolved,
      `/tables/${tableNumber}`,
      'PATCH',
      {
        action: 'close_table',
        status: 'free',
      },
      { requireAdmin: true }
    )
  }

  async addClubPointsManual(
    tenantId: string,
    memberId: string,
    pointsDelta: number,
    reason?: string
  ): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()

    this.saveAndBroadcast(resolved, {
      ...state,
      clubMembers: state.clubMembers.map((m) =>
        m.id === memberId
          ? {
              ...m,
              points: Math.max(0, m.points + pointsDelta),
              visits: pointsDelta > 0 ? m.visits + 1 : m.visits,
              lastVisitAt: now,
              daysSinceLastVisit: 0,
            }
          : m
      ),
    })

    const res = await this.runCloudMutation(
      resolved,
      `/club/members/${encodeURIComponent(memberId)}/points`,
      'POST',
      { pointsDelta, ...(reason ? { reason } : {}) },
      { requireAdmin: true }
    )

    if (res.status === 401 || res.status === 400 || res.status === 404) {
      return false
    }
    return true
  }

  registerClubMember(tenantId: string, name: string, whatsapp: string): ClubMember {
    const tenant = resolveTenant(tenantId)
    const state = this.getState(tenant.id)
    const now = new Date().toISOString()

    const cleanWa = whatsapp.trim()
    const existing = state.clubMembers.find(
      (m) => m.whatsapp.replace(/\D/g, '') === cleanWa.replace(/\D/g, '')
    )

    if (existing) {
      return existing
    }

    const id = generateClientId('mem')
    const member: ClubMember = {
      id,
      tenantId: tenant.id,
      name: name.trim(),
      whatsapp: cleanWa,
      coupon: tenant.club.welcomeCouponCode,
      verified: false,
      points: tenant.club.pointsPerOrder,
      visits: 1,
      joinedAt: now,
      lastVisitAt: now,
      daysSinceLastVisit: 0,
      favoriteItem: tenant.menu[0]?.name ?? 'Flat White',
      welcomeCouponRedeemed: false,
    }

    const alert: LiveAlert = {
      id: `alert_${Date.now()}`,
      tenantId: tenant.id,
      type: 'club',
      message: `${member.name} se sumó a ${tenant.club.name}`,
      createdAt: now,
      acknowledged: false,
    }

    this.saveAndBroadcast(
      tenant.id,
      {
        ...state,
        clubMembers: [member, ...state.clubMembers],
        alerts: [alert, ...state.alerts].slice(0, 20),
      },
      alert
    )

    void this.runCloudMutation(tenant.id, '/club', 'POST', {
      action: 'register',
      id: member.id,
      name: member.name,
      whatsapp: member.whatsapp,
    })

    return member
  }

  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void {
    void this.addClubPointsManual(tenantId, memberId, pointsDelta)
  }

  acknowledgeAlerts(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    this.saveAndBroadcast(resolved, {
      ...state,
      alerts: state.alerts.map((a) => ({ ...a, acknowledged: true })),
    })

    void this.runCloudMutation(resolved, '/alerts/ack', 'POST', {}, { requireAdmin: true })
  }

  resetDemo(tenantId: string): TenantRuntimeState {
    const resolved = resolveTenant(tenantId).id
    this.getSeenSet(resolved).clear()
    const fresh = createInitialState(resolved)
    const result = this.saveAndBroadcast(resolved, fresh)

    void this.runCloudMutation(
      resolved,
      '/reset',
      'POST',
      {},
      { clearSeenAlerts: true, requireAdmin: true }
    )

    return result
  }
}

export const realtimeStore: RealtimeRepository = new CloudRealtimeStore()
