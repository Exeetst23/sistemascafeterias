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
  VerifyAdminPinResult,
  VerifyOtpResult,
  WaiterAuthResult,
  WaiterProfile,
  WaiterSession,
} from '@/types/domain'

export type SyncMode = 'cloud' | 'local'

export interface SyncFromCloudOptions {
  adminPin?: string | null
  waiterPin?: string | null
}

export interface SalonActionResult {
  ok: boolean
  alert?: LiveAlert
  error?: string
}

/**
 * Motor en tiempo real multi-dispositivo respaldado por Cloudflare D1 (`/api/:tenantId/*`).
 * Mantiene caché local + BroadcastChannel para respuesta inmediata entre pestañas,
 * timeouts defensivos y manejo limpio de cortes de red sin pérdida de carrito.
 */
export interface RealtimeRepository {
  getState(tenantId: string): TenantRuntimeState
  getSyncMode(): SyncMode
  syncFromCloud(
    tenantId: string,
    options?: SyncFromCloudOptions
  ): Promise<{ state: TenantRuntimeState; connected: boolean; unauthorized?: boolean }>
  subscribe(
    tenantId: string,
    listener: (state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void
  ): () => void

  // Admin PIN (100% validado en el servidor Worker)
  verifyAdminPin(tenantId: string, pin: string): Promise<VerifyAdminPinResult>
  getStoredAdminPin(tenantId: string): string | null
  clearAdminPin(tenantId: string): void

  // Gestión de Mozos (Admin) y Operaciones de Salón (Mozo con X-Waiter-Pin)
  authenticateWaiterPin(tenantId: string, pin: string): Promise<WaiterAuthResult>
  getStoredWaiterSession(tenantId: string): WaiterSession | null
  clearWaiterSession(tenantId: string): void
  listWaiters(
    tenantId: string
  ): Promise<{ ok: boolean; waiters: WaiterProfile[]; error?: string }>
  createWaiter(
    tenantId: string,
    payload: { name: string; pin: string }
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }>
  toggleWaiterActive(
    tenantId: string,
    waiterId: string,
    active: boolean
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }>
  deleteWaiter(
    tenantId: string,
    waiterId: string
  ): Promise<{ ok: boolean; waiters?: WaiterProfile[]; error?: string }>
  waiterAckTableAlert(
    tenantId: string,
    waiterPin: string,
    tableNumber: number
  ): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }>
  waiterDeliverOrder(
    tenantId: string,
    waiterPin: string,
    orderId: string
  ): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }>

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
    tableNumber: number,
    idempotencyKey?: string
  ): Promise<RedeemRewardResult>

  // Salón & Pedidos
  submitOrder(
    tenantId: string,
    tableNumber: number,
    items: CartItem[],
    customerName?: string,
    idempotencyKey?: string
  ): Promise<OrderSubmitResult>
  callWaiter(tenantId: string, tableNumber: number): Promise<SalonActionResult>
  requestBill(
    tenantId: string,
    tableNumber: number,
    paymentMethod: PaymentMethod
  ): Promise<SalonActionResult>

  // Operaciones administrativas (envían X-Admin-Pin automáticamente)
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): Promise<boolean>
  markTableAttended(tenantId: string, tableNumber: number): Promise<boolean>
  closeTable(tenantId: string, tableNumber: number): Promise<boolean>
  addClubPointsManual(
    tenantId: string,
    memberId: string,
    pointsDelta: number,
    reason?: string
  ): Promise<boolean>
  acknowledgeAlerts(tenantId: string): Promise<boolean>
  resetDemo(tenantId: string): Promise<TenantRuntimeState>

  // Métodos legacy compatibles con versiones previas de UI
  registerClubMember(tenantId: string, name: string, whatsapp: string): ClubMember
  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void
}

const STORAGE_PREFIX = 'gastro_saas_v1_'
const CHANNEL_PREFIX = 'gastro_saas_rt_'
const ADMIN_PIN_PREFIX = 'admin_pin_'
const WAITER_SESSION_PREFIX = 'waiter_session_'
const CLUB_SESSION_PREFIX = 'club_session_'
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const DEFAULT_FETCH_TIMEOUT_MS = 8500

interface BroadcastPayload {
  tenantId: string
  state: TenantRuntimeState
  alert?: LiveAlert
  senderId: string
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

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    globalThis.clearTimeout(timer)
  }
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
      points: 75,
      visits: 9,
      joinedAt: daysAgoISO(95),
      lastVisitAt: daysAgoISO(3),
      daysSinceLastVisit: 3,
      favoriteItem: firstCoffee.name,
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
      points: 52,
      visits: 6,
      joinedAt: daysAgoISO(120),
      lastVisitAt: daysAgoISO(36),
      daysSinceLastVisit: 36,
      favoriteItem: brunchItem.name,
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
      points: 38,
      visits: 4,
      joinedAt: daysAgoISO(88),
      lastVisitAt: daysAgoISO(42),
      daysSinceLastVisit: 42,
      favoriteItem: freshItem.name,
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
      points: 125,
      visits: 15,
      joinedAt: daysAgoISO(140),
      lastVisitAt: daysAgoISO(1),
      daysSinceLastVisit: 1,
      favoriteItem: firstCoffee.name,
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
      points: 18,
      visits: 2,
      joinedAt: daysAgoISO(64),
      lastVisitAt: daysAgoISO(33),
      daysSinceLastVisit: 33,
      favoriteItem: sweetItem.name,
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

  async verifyAdminPin(tenantId: string, pin: string): Promise<VerifyAdminPinResult> {
    const tenant = resolveTenant(tenantId)
    const cleanPin = pin.trim()
    if (!cleanPin) {
      return { ok: false, error: 'Ingresá el PIN de administrador.' }
    }

    if (typeof fetch === 'undefined') {
      return { ok: false, error: 'No hay conexión disponible para validar el acceso.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(tenant.id)}/admin/verify-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Pin': cleanPin,
        },
        body: JSON.stringify({ pin: cleanPin }),
      })

      if (isJsonResponse(res)) {
        const data = (await res.json()) as VerifyAdminPinResult
        if (res.ok && data.ok) {
          this.syncMode = 'cloud'
          this.saveAdminPin(tenant.id, cleanPin)
          return { ok: true }
        }
        return {
          ok: false,
          error: data.error || 'PIN incorrecto.',
          retryAfterSeconds: data.retryAfterSeconds,
          attemptsRemaining: data.attemptsRemaining,
        }
      }

      return {
        ok: false,
        error: 'El servidor no respondió correctamente. Intentá nuevamente.',
      }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión con el servidor. Verificá tu señal e intentá de nuevo.',
      }
    }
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

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/club/send-code`, {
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

      return {
        ok: false,
        sent: false,
        error: 'No pudimos contactar al servidor. Intentá nuevamente en unos segundos.',
      }
    } catch {
      return {
        ok: false,
        sent: false,
        error: 'Sin conexión a internet. Revisá tu señal y volvé a pedir el código.',
      }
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

    try {
      const res = await fetchWithTimeout(`${apiBase(tenant.id)}/club/verify-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, code: cleanCode }),
      })

      if (isJsonResponse(res)) {
        const data = (await res.json()) as VerifyOtpResult
        if (res.ok && data.ok && data.sessionToken && data.member) {
          this.syncMode = 'cloud'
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
          attemptsRemaining: data.attemptsRemaining,
          error: data.error || 'El código ingresado es incorrecto o venció.',
        }
      }

      return {
        ok: false,
        error: 'No pudimos validar el código en este momento. Intentá de nuevo.',
      }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión a internet. Revisá tu señal y volvé a verificar el código.',
      }
    }
  }

  async restoreClubSession(tenantId: string): Promise<ClubSession | null> {
    const resolved = resolveTenant(tenantId).id
    const stored = this.getStoredClubSession(resolved)
    if (!stored) return null

    if (typeof fetch !== 'undefined') {
      try {
        const res = await fetchWithTimeout(`${apiBase(resolved)}/club/me`, {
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
        // Mantener sesión en caché local ante corte transitorio de señal
      }
    }

    return stored
  }

  async redeemClubReward(
    tenantId: string,
    rewardId: string,
    tableNumber: number,
    idempotencyKey?: string
  ): Promise<RedeemRewardResult> {
    const tenant = resolveTenant(tenantId)
    const session = this.getStoredClubSession(tenant.id)
    if (!session) {
      return { ok: false, error: 'Iniciá sesión en el Club para canjear premios.' }
    }

    const reqKey = idempotencyKey || generateClientId('redeem')

    try {
      const res = await fetchWithTimeout(`${apiBase(tenant.id)}/club/redeem`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Club-Session': session.sessionToken,
          'X-Idempotency-Key': reqKey,
        },
        body: JSON.stringify({
          sessionToken: session.sessionToken,
          rewardId,
          tableNumber,
          idempotencyKey: reqKey,
        }),
      })

      if (isJsonResponse(res)) {
        const data = (await res.json()) as RedeemRewardResult
        if (res.status === 401) {
          this.logoutClubSession(tenant.id)
          return { ok: false, error: data.error || 'Tu sesión venció. Volvé a ingresar.' }
        }
        if (res.ok && data.ok && data.member) {
          this.syncMode = 'cloud'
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
          duplicate: data.duplicate,
          error: data.error || 'No se pudo completar el canje.',
        }
      }

      return {
        ok: false,
        error: 'El servidor no respondió al canje. Tus puntos siguen intactos.',
      }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión con la barra. Tus puntos siguen intactos: intentá de nuevo en unos segundos.',
      }
    }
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
        const current = this.getState(tenantId)
        const mergedState: TenantRuntimeState =
          data.state.clubMembers.length === 0 && current.clubMembers.length > 0
            ? { ...data.state, clubMembers: current.clubMembers }
            : data.state
        this.persistCache(tenantId, mergedState)
        this.emitLocal(tenantId, mergedState, data.alert)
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
    options?: {
      suppressAlerts?: boolean
      broadcast?: boolean
      broadcastAlert?: LiveAlert
    }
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
    if (options?.broadcast) {
      const payload: BroadcastPayload = {
        tenantId,
        state: remoteState,
        alert: options.broadcastAlert,
        senderId: TAB_SENDER_ID,
      }
      this.getChannel(tenantId)?.postMessage(payload)
    }
    this.emitLocal(tenantId, remoteState, newlyArrivedAlert)
    return remoteState
  }

  private async runCloudMutation(
    tenantId: string,
    path: string,
    method: 'POST' | 'PATCH' | 'PUT',
    body: unknown,
    options?: { clearSeenAlerts?: boolean; requireAdmin?: boolean }
  ): Promise<{ ok: boolean; status: number; error?: string; alert?: LiveAlert }> {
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

      const res = await fetchWithTimeout(`${apiBase(tenantId)}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      })

      if (!isJsonResponse(res)) {
        return {
          ok: false,
          status: res.status,
          error: 'El servidor no respondió correctamente.',
        }
      }

      const payload = (await res.json()) as {
        ok?: boolean
        error?: string
        alert?: LiveAlert
        state?: TenantRuntimeState
      }

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: payload.error || 'No se pudo completar la operación.',
        }
      }

      if (options?.clearSeenAlerts) {
        this.getSeenSet(tenantId).clear()
      }
      if (isValidState(payload.state)) {
        this.applyCloudState(tenantId, payload.state, {
          suppressAlerts: true,
          broadcast: true,
          broadcastAlert: payload.alert,
        })
      }
      return { ok: true, status: res.status, alert: payload.alert }
    } catch {
      this.syncMode = 'local'
      return {
        ok: false,
        status: 0,
        error: 'Sin conexión con el local. Verificá tu señal e intentá nuevamente.',
      }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(tenantId) ?? 1) - 1)
      this.pendingMutations.set(tenantId, remaining)
    }
  }

  async syncFromCloud(
    tenantId: string,
    options?: SyncFromCloudOptions
  ): Promise<{ state: TenantRuntimeState; connected: boolean; unauthorized?: boolean }> {
    const resolved = resolveTenant(tenantId).id
    if (typeof fetch === 'undefined') {
      return { state: this.getState(resolved), connected: false }
    }

    if ((this.pendingMutations.get(resolved) ?? 0) > 0) {
      return { state: this.getState(resolved), connected: this.syncMode === 'cloud' }
    }

    try {
      const pinToUse =
        options && 'adminPin' in options
          ? options.adminPin ?? null
          : this.getStoredAdminPin(resolved)
      const waiterPinToUse = options?.waiterPin ?? null

      const headers: Record<string, string> = { Accept: 'application/json' }
      if (pinToUse) {
        headers['X-Admin-Pin'] = pinToUse
      } else if (waiterPinToUse) {
        headers['X-Waiter-Pin'] = waiterPinToUse
      }

      const res = await fetchWithTimeout(`${apiBase(resolved)}/state`, {
        method: 'GET',
        cache: 'no-store',
        headers,
      })

      if (res.status === 401 && waiterPinToUse) {
        this.clearWaiterSession(resolved)
        return { state: this.getState(resolved), connected: false, unauthorized: true }
      }

      if (!res.ok || !isJsonResponse(res)) {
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
      // Regenerar semilla local si el caché está corrupto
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
    customerName?: string,
    idempotencyKey?: string
  ): Promise<OrderSubmitResult> {
    const resolved = resolveTenant(tenantId).id
    const clubSession = this.getStoredClubSession(resolved)
    const resolvedCustomerName = customerName?.trim() || clubSession?.member.name
    const reqKey = idempotencyKey || generateClientId('ord')

    if (typeof fetch === 'undefined') {
      return {
        ok: false,
        error: 'Sin conexión con el servidor. Tu carrito sigue guardado.',
      }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': reqKey,
      }
      if (clubSession?.sessionToken) {
        headers['X-Club-Session'] = clubSession.sessionToken
      }

      const res = await fetchWithTimeout(`${apiBase(resolved)}/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tableNumber,
          items,
          customerName: resolvedCustomerName,
          idempotencyKey: reqKey,
          ...(clubSession?.sessionToken
            ? { clubSessionToken: clubSession.sessionToken }
            : {}),
        }),
      })

      if (!isJsonResponse(res)) {
        return {
          ok: false,
          error: 'No pudimos confirmar tu pedido en la barra. Tu carrito sigue guardado: intentá de nuevo.',
        }
      }

      const payload = (await res.json()) as {
        ok?: boolean
        order?: Order
        pointsEarned?: number
        member?: ClubMember
        state?: TenantRuntimeState
        duplicate?: boolean
        error?: string
      }

      if (!res.ok) {
        return {
          ok: false,
          duplicate: payload.duplicate || res.status === 409,
          error:
            payload.error ||
            'No se pudo enviar tu pedido. Tu carrito sigue guardado: revisá e intentá nuevamente.',
        }
      }

      this.syncMode = 'cloud'
      if (payload.member && clubSession) {
        this.saveClubSession(resolved, {
          sessionToken: clubSession.sessionToken,
          member: payload.member,
        })
      }
      if (isValidState(payload.state)) {
        const latestAlert = payload.state.alerts[0]
        this.applyCloudState(resolved, payload.state, {
          suppressAlerts: true,
          broadcast: true,
          broadcastAlert:
            latestAlert && !latestAlert.acknowledged ? latestAlert : undefined,
        })
      }
      return {
        ok: true,
        order: payload.order,
        pointsEarned: payload.pointsEarned,
        member: payload.member,
      }
    } catch {
      this.syncMode = 'local'
      return {
        ok: false,
        error: 'Se cortó la señal al enviar el pedido. Tu carrito sigue guardado: tocá para reintentar.',
      }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  async callWaiter(tenantId: string, tableNumber: number): Promise<SalonActionResult> {
    const resolved = resolveTenant(tenantId).id
    const res = await this.runCloudMutation(
      resolved,
      `/salon/${tableNumber}/call-waiter`,
      'POST',
      {}
    )
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'No pudimos avisar al mozo. Revisá tu señal e intentá de nuevo.',
      }
    }
    return { ok: true, alert: res.alert }
  }

  async requestBill(
    tenantId: string,
    tableNumber: number,
    paymentMethod: PaymentMethod
  ): Promise<SalonActionResult> {
    const resolved = resolveTenant(tenantId).id
    const res = await this.runCloudMutation(
      resolved,
      `/salon/${tableNumber}/request-bill`,
      'POST',
      { paymentMethod }
    )
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'No pudimos solicitar la cuenta. Revisá tu señal e intentá de nuevo.',
      }
    }
    return { ok: true, alert: res.alert }
  }

  async updateOrderStatus(
    tenantId: string,
    orderId: string,
    status: OrderStatus
  ): Promise<boolean> {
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

    const res = await this.runCloudMutation(
      resolved,
      `/orders/${encodeURIComponent(orderId)}/status`,
      'PATCH',
      { status },
      { requireAdmin: true }
    )
    return res.ok
  }

  async markTableAttended(tenantId: string, tableNumber: number): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return false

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

    const res = await this.runCloudMutation(
      resolved,
      `/tables/${tableNumber}`,
      'PATCH',
      {
        action: 'mark_attended',
        status: nextStatus,
      },
      { requireAdmin: true }
    )
    return res.ok
  }

  async closeTable(tenantId: string, tableNumber: number): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return false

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

    const res = await this.runCloudMutation(
      resolved,
      `/tables/${tableNumber}`,
      'PATCH',
      {
        action: 'close_table',
        status: 'free',
      },
      { requireAdmin: true }
    )
    return res.ok
  }

  async addClubPointsManual(
    tenantId: string,
    memberId: string,
    pointsDelta: number,
    reason?: string
  ): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id

    const res = await this.runCloudMutation(
      resolved,
      `/club/members/${encodeURIComponent(memberId)}/points`,
      'POST',
      { pointsDelta, ...(reason ? { reason } : {}) },
      { requireAdmin: true }
    )

    return res.ok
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
      points: tenant.loyaltyConfig.welcomeBonusPoints,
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
      name: member.name,
      whatsapp: member.whatsapp,
    })

    return member
  }

  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void {
    void this.addClubPointsManual(tenantId, memberId, pointsDelta)
  }

  async acknowledgeAlerts(tenantId: string): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    this.saveAndBroadcast(resolved, {
      ...state,
      alerts: state.alerts.map((a) => ({ ...a, acknowledged: true })),
    })

    const res = await this.runCloudMutation(
      resolved,
      '/alerts/ack',
      'POST',
      {},
      { requireAdmin: true }
    )
    return res.ok
  }

  async resetDemo(tenantId: string): Promise<TenantRuntimeState> {
    const resolved = resolveTenant(tenantId).id
    this.getSeenSet(resolved).clear()
    const res = await this.runCloudMutation(
      resolved,
      '/reset',
      'POST',
      {},
      { clearSeenAlerts: true, requireAdmin: true }
    )
    if (res.ok) {
      return this.getState(resolved)
    }
    return this.getState(resolved)
  }

  getStoredWaiterSession(tenantId: string): WaiterSession | null {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return null
    try {
      const raw = window.sessionStorage.getItem(`${WAITER_SESSION_PREFIX}${resolved}`)
      if (!raw) return null
      const parsed = JSON.parse(raw) as WaiterSession
      if (
        parsed &&
        parsed.waiter &&
        typeof parsed.waiter.id === 'string' &&
        typeof parsed.waiter.name === 'string' &&
        typeof parsed.pin === 'string' &&
        /^\d{4}$/.test(parsed.pin)
      ) {
        return parsed
      }
      return null
    } catch {
      return null
    }
  }

  private saveWaiterSession(tenantId: string, session: WaiterSession): void {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem(
        `${WAITER_SESSION_PREFIX}${resolved}`,
        JSON.stringify(session)
      )
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
  }

  clearWaiterSession(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.removeItem(`${WAITER_SESSION_PREFIX}${resolved}`)
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
  }

  async authenticateWaiterPin(tenantId: string, pin: string): Promise<WaiterAuthResult> {
    const resolved = resolveTenant(tenantId).id
    const trimmed = pin.trim()
    if (!/^\d{4}$/.test(trimmed)) {
      return { ok: false, error: 'Ingresá tu PIN numérico de 4 dígitos.' }
    }

    if (typeof fetch === 'undefined') {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/waiters/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: trimmed }),
      })

      if (isJsonResponse(res)) {
        const payload = (await res.json()) as WaiterAuthResult
        if (res.ok && payload.ok && payload.waiter) {
          this.syncMode = 'cloud'
          this.saveWaiterSession(resolved, {
            waiter: payload.waiter,
            pin: trimmed,
          })
          return { ok: true, waiter: payload.waiter }
        }
        return {
          ok: false,
          error: payload.error || 'PIN de mozo incorrecto o inactivo.',
          retryAfterSeconds: payload.retryAfterSeconds,
          attemptsRemaining: payload.attemptsRemaining,
        }
      }

      return {
        ok: false,
        error: 'No pudimos validar tu PIN en el servidor. Intentá de nuevo.',
      }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión con el servidor. Verificá tu señal e intentá de nuevo.',
      }
    }
  }

  async listWaiters(
    tenantId: string
  ): Promise<{ ok: boolean; waiters: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const pin = this.getStoredAdminPin(resolved)
    if (!pin || typeof fetch === 'undefined') {
      return { ok: false, waiters: [], error: 'PIN de administrador requerido.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/waiters`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Admin-Pin': pin,
        },
      })
      if (!isJsonResponse(res)) {
        return { ok: false, waiters: [], error: 'No se pudo consultar el equipo.' }
      }
      const data = (await res.json()) as {
        ok?: boolean
        waiters?: WaiterProfile[]
        error?: string
      }
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          waiters: [],
          error: data.error || 'No se pudo cargar la lista de mozos.',
        }
      }
      return { ok: true, waiters: data.waiters ?? [] }
    } catch {
      return {
        ok: false,
        waiters: [],
        error: 'Sin conexión con el servidor al cargar mozos.',
      }
    }
  }

  async createWaiter(
    tenantId: string,
    payload: { name: string; pin: string }
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminPin = this.getStoredAdminPin(resolved)
    if (!adminPin || typeof fetch === 'undefined') {
      return { ok: false, error: 'PIN de administrador requerido.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/waiters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Pin': adminPin,
        },
        body: JSON.stringify(payload),
      })
      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No pudimos registrar el mozo.' }
      }
      const data = (await res.json()) as {
        ok?: boolean
        waiter?: WaiterProfile
        waiters?: WaiterProfile[]
        error?: string
      }
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo registrar el mozo.' }
      }
      return { ok: true, waiter: data.waiter, waiters: data.waiters }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión con el servidor. Intentá nuevamente.',
      }
    }
  }

  async toggleWaiterActive(
    tenantId: string,
    waiterId: string,
    active: boolean
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminPin = this.getStoredAdminPin(resolved)
    if (!adminPin || typeof fetch === 'undefined') {
      return { ok: false, error: 'PIN de administrador requerido.' }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/waiters/${encodeURIComponent(waiterId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Pin': adminPin,
          },
          body: JSON.stringify({ active }),
        }
      )
      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo actualizar el estado del mozo.' }
      }
      const data = (await res.json()) as {
        ok?: boolean
        waiter?: WaiterProfile
        waiters?: WaiterProfile[]
        error?: string
      }
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo actualizar el mozo.' }
      }
      return { ok: true, waiter: data.waiter, waiters: data.waiters }
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    }
  }

  async deleteWaiter(
    tenantId: string,
    waiterId: string
  ): Promise<{ ok: boolean; waiters?: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminPin = this.getStoredAdminPin(resolved)
    if (!adminPin || typeof fetch === 'undefined') {
      return { ok: false, error: 'PIN de administrador requerido.' }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/waiters/${encodeURIComponent(waiterId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Admin-Pin': adminPin,
          },
          body: JSON.stringify({ action: 'delete' }),
        }
      )
      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo revocar el acceso del mozo.' }
      }
      const data = (await res.json()) as {
        ok?: boolean
        waiters?: WaiterProfile[]
        error?: string
      }
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo eliminar el mozo.' }
      }
      return { ok: true, waiters: data.waiters }
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    }
  }

  async waiterAckTableAlert(
    tenantId: string,
    waiterPin: string,
    tableNumber: number
  ): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    if (typeof fetch === 'undefined') {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/alerts/ack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Waiter-Pin': waiterPin,
        },
        body: JSON.stringify({ tableNumber }),
      })

      if (res.status === 401) {
        this.clearWaiterSession(resolved)
        return { ok: false, unauthorized: true, error: 'Tu acceso fue desactivado.' }
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'El servidor no respondió correctamente.' }
      }

      const payload = (await res.json()) as {
        ok?: boolean
        state?: TenantRuntimeState
        error?: string
      }
      if (!res.ok || !payload.ok) {
        return { ok: false, error: payload.error || 'No se pudo marcar como atendido.' }
      }

      if (isValidState(payload.state)) {
        this.applyCloudState(resolved, payload.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Sin señal en salón. Intentá nuevamente.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  async waiterDeliverOrder(
    tenantId: string,
    waiterPin: string,
    orderId: string
  ): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    if (typeof fetch === 'undefined') {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Waiter-Pin': waiterPin,
          },
          body: JSON.stringify({ status: 'delivered' }),
        }
      )

      if (res.status === 401) {
        this.clearWaiterSession(resolved)
        return { ok: false, unauthorized: true, error: 'Tu acceso fue desactivado.' }
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'El servidor no respondió correctamente.' }
      }

      const payload = (await res.json()) as {
        ok?: boolean
        state?: TenantRuntimeState
        error?: string
      }
      if (!res.ok || !payload.ok) {
        return { ok: false, error: payload.error || 'No se pudo marcar como entregado.' }
      }

      if (isValidState(payload.state)) {
        this.applyCloudState(resolved, payload.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Sin señal en salón. Intentá nuevamente.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }
}

export const realtimeStore: RealtimeRepository = new CloudRealtimeStore()
