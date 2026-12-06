import { resolveTenant } from '@/config/tenants'
import type {
  AIDiagnoseResponse,
  AdminLoginResult,
  CartItem,
  ClubCampaignEmailPayload,
  ClubCampaignEmailResult,
  ClubMember,
  ClubSession,
  GeoCoords,
  LiveAlert,
  MenuItemUpsertPayload,
  MenuMutationResult,
  Order,
  OrderStatus,
  OrderSubmitResult,
  PaymentMethod,
  RedeemRewardResult,
  SendOtpResult,
  TableState,
  TenantPublicSettings,
  TenantRuntimeState,
  TenantSettingsUpdatePayload,
  VerifyAdminPinResult,
  VerifyOtpResult,
  WaiterAuthResult,
  WaiterProfile,
  WaiterSession,
  WaiterUpdatePayload,
} from '@/types/domain'

export type SyncMode = 'cloud' | 'local'

export interface SyncFromCloudOptions {
  adminToken?: string | null
  waiterToken?: string | null
  /** @deprecated usar adminToken */
  adminPin?: string | null
  /** @deprecated usar waiterToken */
  waiterPin?: string | null
}

export interface SalonActionResult {
  ok: boolean
  alert?: LiveAlert
  code?: 'OUT_OF_GEOFENCE'
  distanceMeters?: number
  radiusMeters?: number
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

  // Admin Auth (PBKDF2 + Bearer HMAC-SHA256 12h)
  loginAdmin(tenantId: string, password: string): Promise<AdminLoginResult>
  getStoredAdminToken(tenantId: string): string | null
  clearAdminToken(tenantId: string): void
  changeAdminPassword(
    tenantId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }>

  // Aliases retrocompatibles de Admin Auth
  verifyAdminPin(tenantId: string, pin: string): Promise<VerifyAdminPinResult>
  getStoredAdminPin(tenantId: string): string | null
  clearAdminPin(tenantId: string): void

  // Catálogo Dinámico & Stock (Admin Bearer) y Configuración
  createMenuItem(
    tenantId: string,
    payload: MenuItemUpsertPayload
  ): Promise<MenuMutationResult>
  updateMenuItem(
    tenantId: string,
    itemId: string,
    payload: Partial<MenuItemUpsertPayload>
  ): Promise<MenuMutationResult>
  toggleMenuItemStock(
    tenantId: string,
    itemId: string,
    inStock: boolean
  ): Promise<MenuMutationResult>
  deleteMenuItem(tenantId: string, itemId: string): Promise<MenuMutationResult>
  updateTenantSettings(
    tenantId: string,
    payload: TenantSettingsUpdatePayload
  ): Promise<{
    ok: boolean
    settings?: TenantPublicSettings
    code?: string
    occupiedTables?: number[]
    error?: string
  }>

  // Gestión de Mozos (Admin Bearer) y Operaciones de Salón (Mozo Bearer)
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
  updateWaiter(
    tenantId: string,
    waiterId: string,
    payload: WaiterUpdatePayload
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
    waiterToken: string,
    tableNumber: number
  ): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }>
  waiterDeliverOrder(
    tenantId: string,
    waiterToken: string,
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
    idempotencyKey?: string,
    geo?: GeoCoords
  ): Promise<RedeemRewardResult>

  // Salón & Pedidos
  submitOrder(
    tenantId: string,
    tableNumber: number,
    items: CartItem[],
    customerName?: string,
    idempotencyKey?: string,
    geo?: GeoCoords
  ): Promise<OrderSubmitResult>
  callWaiter(
    tenantId: string,
    tableNumber: number,
    geo?: GeoCoords
  ): Promise<SalonActionResult>
  requestBill(
    tenantId: string,
    tableNumber: number,
    paymentMethod: PaymentMethod,
    geo?: GeoCoords
  ): Promise<SalonActionResult>

  // Operaciones administrativas (envían Authorization: Bearer automáticamente)
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): Promise<boolean>
  markTableAttended(tenantId: string, tableNumber: number): Promise<boolean>
  closeTable(
    tenantId: string,
    tableNumber: number,
    paymentMethod?: PaymentMethod
  ): Promise<boolean>
  addClubPointsManual(
    tenantId: string,
    memberId: string,
    pointsDelta: number,
    reason?: string
  ): Promise<boolean>
  deleteClubMember(
    tenantId: string,
    memberId: string
  ): Promise<{ ok: boolean; error?: string }>
  sendClubCampaignEmail(
    tenantId: string,
    payload: ClubCampaignEmailPayload
  ): Promise<ClubCampaignEmailResult>
  getCachedAiDiagnosis(tenantId: string): Promise<AIDiagnoseResponse>
  runAiDiagnosis(
    tenantId: string,
    options?: { forceRefresh?: boolean }
  ): Promise<AIDiagnoseResponse>
  acknowledgeAlerts(tenantId: string): Promise<boolean>
  resetDemo(tenantId: string): Promise<TenantRuntimeState>

  // Métodos legacy compatibles con versiones previas de UI
  registerClubMember(tenantId: string, name: string, whatsapp: string): ClubMember
  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void
}

const STORAGE_PREFIX = 'gastro_saas_v1_'
const CHANNEL_PREFIX = 'gastro_saas_rt_'
const ADMIN_TOKEN_PREFIX = 'admin_token_'
const LEGACY_ADMIN_PIN_PREFIX = 'admin_pin_'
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
    orders: seedOrders.map((ord) => ({ ...ord, isClosed: false })),
    clubMembers: seedMembers,
    alerts: [],
    menu: tenant.menu.map((m, idx) => ({ ...m, inStock: true, sortOrder: idx * 10 })),
    settings: {
      requireGeofence: false,
      location: tenant.location,
      tableCount: tenant.tableCount,
      loyaltyConfig: tenant.loyaltyConfig,
    },
    updatedAt: new Date().toISOString(),
  }
}

function normalizeRuntimeState(
  tenantId: string,
  state: TenantRuntimeState
): TenantRuntimeState {
  const tenant = resolveTenant(tenantId)
  const menu = Array.isArray(state.menu)
    ? state.menu
    : tenant.menu.map((m, idx) => ({ ...m, inStock: true, sortOrder: idx * 10 }))
  const rawSettings = state.settings as Partial<TenantPublicSettings> | undefined
  const tableCount =
    typeof rawSettings?.tableCount === 'number' &&
    Number.isInteger(rawSettings.tableCount) &&
    rawSettings.tableCount >= 1 &&
    rawSettings.tableCount <= 60
      ? rawSettings.tableCount
      : tenant.tableCount
  const loyaltyConfig =
    rawSettings?.loyaltyConfig &&
    typeof rawSettings.loyaltyConfig.arsPerPoint === 'number' &&
    typeof rawSettings.loyaltyConfig.welcomeBonusPoints === 'number' &&
    Array.isArray(rawSettings.loyaltyConfig.rewards)
      ? rawSettings.loyaltyConfig
      : tenant.loyaltyConfig
  const settings: TenantPublicSettings = {
    requireGeofence: Boolean(rawSettings?.requireGeofence),
    location: rawSettings?.location ?? tenant.location,
    tableCount,
    loyaltyConfig,
    ...(rawSettings?.updatedAt ? { updatedAt: rawSettings.updatedAt } : {}),
  }
  return {
    ...state,
    menu,
    settings,
  }
}

function storageKey(tenantId: string): string {
  return `${STORAGE_PREFIX}${tenantId}`
}

function adminTokenKey(tenantId: string): string {
  return `${ADMIN_TOKEN_PREFIX}${tenantId}`
}

function legacyAdminPinKey(tenantId: string): string {
  return `${LEGACY_ADMIN_PIN_PREFIX}${tenantId}`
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
  private adminTokens = new Map<string, string>()
  private syncMode: SyncMode = 'local'

  getSyncMode(): SyncMode {
    return this.syncMode
  }

  getStoredAdminToken(tenantId: string): string | null {
    const resolved = resolveTenant(tenantId).id
    const fromMem = this.adminTokens.get(resolved)
    if (fromMem) return fromMem
    if (typeof window === 'undefined') return null
    try {
      const stored = window.sessionStorage.getItem(adminTokenKey(resolved))
      if (stored && stored.trim().includes('.')) {
        const clean = stored.trim()
        this.adminTokens.set(resolved, clean)
        return clean
      }
      if (stored) {
        window.sessionStorage.removeItem(adminTokenKey(resolved))
      }
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
    return null
  }

  private saveAdminToken(tenantId: string, token: string): void {
    const resolved = resolveTenant(tenantId).id
    const clean = token.trim()
    this.adminTokens.set(resolved, clean)
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem(adminTokenKey(resolved), clean)
      window.sessionStorage.removeItem(legacyAdminPinKey(resolved))
    } catch {
      // Ignorar
    }
  }

  clearAdminToken(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    this.adminTokens.delete(resolved)
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.removeItem(adminTokenKey(resolved))
      window.sessionStorage.removeItem(legacyAdminPinKey(resolved))
    } catch {
      // Ignorar
    }
  }

  async loginAdmin(tenantId: string, password: string): Promise<AdminLoginResult> {
    const tenant = resolveTenant(tenantId)
    const cleanPassword = password.trim()
    if (!cleanPassword) {
      return { ok: false, error: 'Ingresá la contraseña de administración.' }
    }

    if (typeof fetch === 'undefined') {
      return { ok: false, error: 'No hay conexión disponible para validar el acceso.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(tenant.id)}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: cleanPassword }),
      })

      if (isJsonResponse(res)) {
        const data = (await res.json()) as AdminLoginResult
        if (res.ok && data.ok && data.token) {
          this.syncMode = 'cloud'
          this.saveAdminToken(tenant.id, data.token)
          return {
            ok: true,
            token: data.token,
            expiresAt: data.expiresAt,
            role: data.role ?? 'admin',
          }
        }
        return {
          ok: false,
          error: data.error || 'Contraseña incorrecta.',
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

  async changeAdminPassword(
    tenantId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
        }),
      })

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'El servidor no respondió correctamente.' }
      }

      const data = (await res.json()) as {
        ok?: boolean
        token?: string
        expiresAt?: string
        error?: string
      }

      if (res.ok && data.ok && data.token) {
        this.saveAdminToken(resolved, data.token)
        return { ok: true }
      }

      return {
        ok: false,
        error: data.error || 'No se pudo actualizar la contraseña.',
      }
    } catch {
      return {
        ok: false,
        error: 'Sin conexión con el servidor. Intentá nuevamente.',
      }
    }
  }

  verifyAdminPin(tenantId: string, pin: string): Promise<VerifyAdminPinResult> {
    return this.loginAdmin(tenantId, pin)
  }

  getStoredAdminPin(tenantId: string): string | null {
    return this.getStoredAdminToken(tenantId)
  }

  clearAdminPin(tenantId: string): void {
    this.clearAdminToken(tenantId)
  }

  async createMenuItem(
    tenantId: string,
    payload: MenuItemUpsertPayload
  ): Promise<MenuMutationResult> {
    const resolved = resolveTenant(tenantId).id
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/menu`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })

      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo crear el producto.' }
      }

      const data = (await res.json()) as MenuMutationResult
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo crear el producto.' }
      }

      if (isValidState(data.state)) {
        this.applyCloudState(resolved, data.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }

      return data
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor al crear el producto.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  async updateMenuItem(
    tenantId: string,
    itemId: string,
    payload: Partial<MenuItemUpsertPayload>
  ): Promise<MenuMutationResult> {
    const resolved = resolveTenant(tenantId).id
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/menu/${encodeURIComponent(itemId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      )

      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo actualizar el producto.' }
      }

      const data = (await res.json()) as MenuMutationResult
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo actualizar el producto.' }
      }

      if (isValidState(data.state)) {
        this.applyCloudState(resolved, data.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }

      return data
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor al actualizar el producto.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  toggleMenuItemStock(
    tenantId: string,
    itemId: string,
    inStock: boolean
  ): Promise<MenuMutationResult> {
    return this.updateMenuItem(tenantId, itemId, { inStock })
  }

  async deleteMenuItem(tenantId: string, itemId: string): Promise<MenuMutationResult> {
    const resolved = resolveTenant(tenantId).id
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/menu/${encodeURIComponent(itemId)}`,
        {
          method: 'DELETE',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }
      )

      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo eliminar el producto.' }
      }

      const data = (await res.json()) as MenuMutationResult
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'No se pudo eliminar el producto.' }
      }

      if (isValidState(data.state)) {
        this.applyCloudState(resolved, data.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }

      return data
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor al eliminar el producto.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  async updateTenantSettings(
    tenantId: string,
    payload: TenantSettingsUpdatePayload
  ): Promise<{
    ok: boolean
    settings?: TenantPublicSettings
    code?: string
    occupiedTables?: number[]
    error?: string
  }> {
    const resolved = resolveTenant(tenantId).id
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })

      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo actualizar la configuración.' }
      }

      const data = (await res.json()) as {
        ok?: boolean
        settings?: TenantPublicSettings
        state?: TenantRuntimeState
        code?: string
        occupiedTables?: number[]
        error?: string
      }

      if (!res.ok || !data.ok) {
        return {
          ok: false,
          code: data.code,
          occupiedTables: data.occupiedTables,
          error: data.error || 'No se pudo actualizar la configuración.',
        }
      }

      if (isValidState(data.state)) {
        this.applyCloudState(resolved, data.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }

      return { ok: true, settings: data.settings }
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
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
    idempotencyKey?: string,
    geo?: GeoCoords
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
          ...(geo ? { geo } : {}),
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
          code: data.code,
          distanceMeters: data.distanceMeters,
          radiusMeters: data.radiusMeters,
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
        const normalizedIncoming = normalizeRuntimeState(tenantId, data.state)
        const mergedState: TenantRuntimeState =
          normalizedIncoming.clubMembers.length === 0 && current.clubMembers.length > 0
            ? { ...normalizedIncoming, clubMembers: current.clubMembers }
            : normalizedIncoming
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
    const normalized = normalizeRuntimeState(tenantId, remoteState)
    const seen = this.getSeenSet(tenantId)
    const isFirstCloudLoad = !this.initializedCloudTenants.has(tenantId)
    this.initializedCloudTenants.add(tenantId)

    let newlyArrivedAlert: LiveAlert | undefined

    if (isFirstCloudLoad || options?.suppressAlerts) {
      for (const alert of normalized.alerts) {
        seen.add(alert.id)
      }
    } else {
      for (const alert of normalized.alerts) {
        if (!seen.has(alert.id)) {
          seen.add(alert.id)
          if (!alert.acknowledged && !newlyArrivedAlert) {
            newlyArrivedAlert = alert
          }
        }
      }
    }

    this.persistCache(tenantId, normalized)
    if (options?.broadcast) {
      const payload: BroadcastPayload = {
        tenantId,
        state: normalized,
        alert: options.broadcastAlert,
        senderId: TAB_SENDER_ID,
      }
      this.getChannel(tenantId)?.postMessage(payload)
    }
    this.emitLocal(tenantId, normalized, newlyArrivedAlert)
    return normalized
  }

  private async runCloudMutation(
    tenantId: string,
    path: string,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body: unknown,
    options?: { clearSeenAlerts?: boolean; requireAdmin?: boolean }
  ): Promise<{
    ok: boolean
    status: number
    error?: string
    alert?: LiveAlert
    code?: 'OUT_OF_GEOFENCE'
    distanceMeters?: number
    radiusMeters?: number
  }> {
    if (typeof fetch === 'undefined') return { ok: false, status: 0 }
    const currentPending = this.pendingMutations.get(tenantId) ?? 0
    this.pendingMutations.set(tenantId, currentPending + 1)

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (options?.requireAdmin) {
        const token = this.getStoredAdminToken(tenantId)
        if (token) {
          headers['Authorization'] = `Bearer ${token}`
        }
      }

      const res = await fetchWithTimeout(`${apiBase(tenantId)}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      })

      if (options?.requireAdmin && res.status === 401) {
        this.clearAdminToken(tenantId)
      }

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
        code?: 'OUT_OF_GEOFENCE'
        distanceMeters?: number
        radiusMeters?: number
      }

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          code: payload.code,
          distanceMeters: payload.distanceMeters,
          radiusMeters: payload.radiusMeters,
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
      const hasAdminOption =
        options !== undefined && ('adminToken' in options || 'adminPin' in options)
      const adminTokenToUse = hasAdminOption
        ? (options && 'adminToken' in options ? options.adminToken : options?.adminPin) ?? null
        : this.getStoredAdminToken(resolved)
      const waiterTokenToUse =
        (options && 'waiterToken' in options ? options.waiterToken : options?.waiterPin) ?? null

      const headers: Record<string, string> = { Accept: 'application/json' }
      if (adminTokenToUse) {
        headers['Authorization'] = `Bearer ${adminTokenToUse}`
      } else if (waiterTokenToUse) {
        headers['Authorization'] = `Bearer ${waiterTokenToUse}`
      }

      const res = await fetchWithTimeout(`${apiBase(resolved)}/state`, {
        method: 'GET',
        cache: 'no-store',
        headers,
      })

      if (res.status === 401 && (adminTokenToUse || waiterTokenToUse)) {
        if (adminTokenToUse) {
          this.clearAdminToken(resolved)
        } else if (waiterTokenToUse) {
          this.clearWaiterSession(resolved)
        }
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
          return normalizeRuntimeState(resolved, parsed)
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
        const parsed: unknown = JSON.parse(e.newValue)
        if (!isValidState(parsed)) return
        const next = normalizeRuntimeState(resolved, parsed)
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
    idempotencyKey?: string,
    geo?: GeoCoords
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
          ...(geo ? { geo } : {}),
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
        code?: 'OUT_OF_GEOFENCE' | 'OUT_OF_STOCK'
        distanceMeters?: number
        radiusMeters?: number
        outOfStockItemIds?: string[]
        error?: string
      }

      if (!res.ok) {
        return {
          ok: false,
          duplicate: payload.duplicate || res.status === 409,
          code: payload.code,
          distanceMeters: payload.distanceMeters,
          radiusMeters: payload.radiusMeters,
          outOfStockItemIds: payload.outOfStockItemIds,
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

  async callWaiter(
    tenantId: string,
    tableNumber: number,
    geo?: GeoCoords
  ): Promise<SalonActionResult> {
    const resolved = resolveTenant(tenantId).id
    const res = await this.runCloudMutation(
      resolved,
      `/salon/${tableNumber}/call-waiter`,
      'POST',
      { ...(geo ? { geo } : {}) }
    )
    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        distanceMeters: res.distanceMeters,
        radiusMeters: res.radiusMeters,
        error: res.error || 'No pudimos avisar al mozo. Revisá tu señal e intentá de nuevo.',
      }
    }
    return { ok: true, alert: res.alert }
  }

  async requestBill(
    tenantId: string,
    tableNumber: number,
    paymentMethod: PaymentMethod,
    geo?: GeoCoords
  ): Promise<SalonActionResult> {
    const resolved = resolveTenant(tenantId).id
    const res = await this.runCloudMutation(
      resolved,
      `/salon/${tableNumber}/request-bill`,
      'POST',
      { paymentMethod, ...(geo ? { geo } : {}) }
    )
    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        distanceMeters: res.distanceMeters,
        radiusMeters: res.radiusMeters,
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

  async closeTable(
    tenantId: string,
    tableNumber: number,
    paymentMethod?: PaymentMethod
  ): Promise<boolean> {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return false

    const now = new Date().toISOString()
    const resolvedMethod: PaymentMethod =
      paymentMethod ?? table.paymentMethod ?? 'efectivo'
    const nextOrders = state.orders.map((ord) =>
      ord.tableNumber === tableNumber && !ord.isClosed
        ? {
            ...ord,
            status: 'delivered' as OrderStatus,
            isClosed: true,
            paymentMethod: paymentMethod ?? ord.paymentMethod ?? resolvedMethod,
            updatedAt: now,
          }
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
      `/tables/${tableNumber}/close`,
      'POST',
      { ...(paymentMethod ? { paymentMethod } : {}) },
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

  async sendClubCampaignEmail(
    tenantId: string,
    payload: ClubCampaignEmailPayload
  ): Promise<ClubCampaignEmailResult> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        totalEligible: 0,
        error: 'Sesión de administrador requerida.',
      }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/club/campaign-email`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(payload),
        },
        30_000
      )

      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }

      if (!isJsonResponse(res)) {
        return {
          ok: false,
          sentCount: 0,
          failedCount: 0,
          skippedCount: 0,
          totalEligible: 0,
          error: 'El servidor no respondió correctamente al enviar la campaña.',
        }
      }

      const data = (await res.json()) as Partial<ClubCampaignEmailResult>
      if (!res.ok) {
        return {
          ok: false,
          sentCount: Number(data.sentCount ?? 0),
          failedCount: Number(data.failedCount ?? 0),
          skippedCount: Number(data.skippedCount ?? 0),
          totalEligible: Number(data.totalEligible ?? 0),
          results: data.results,
          provider: data.provider,
          error: data.error || 'No se pudo enviar la campaña por correo.',
        }
      }

      return {
        ok: Boolean(data.ok),
        sentCount: Number(data.sentCount ?? 0),
        failedCount: Number(data.failedCount ?? 0),
        skippedCount: Number(data.skippedCount ?? 0),
        totalEligible: Number(data.totalEligible ?? 0),
        results: data.results ?? [],
        provider: data.provider,
        ...(data.error ? { error: data.error } : {}),
      }
    } catch {
      return {
        ok: false,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        totalEligible: 0,
        error: 'Sin conexión con el servidor al enviar la campaña.',
      }
    }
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
      const key = `${WAITER_SESSION_PREFIX}${resolved}`
      const raw = window.sessionStorage.getItem(key)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<WaiterSession>
      if (
        parsed &&
        parsed.waiter &&
        typeof parsed.waiter.id === 'string' &&
        typeof parsed.waiter.name === 'string' &&
        typeof parsed.token === 'string' &&
        parsed.token.trim().includes('.')
      ) {
        if (
          typeof parsed.expiresAt === 'string' &&
          Number.isFinite(Date.parse(parsed.expiresAt)) &&
          Date.parse(parsed.expiresAt) <= Date.now()
        ) {
          window.sessionStorage.removeItem(key)
          return null
        }
        return {
          waiter: parsed.waiter,
          token: parsed.token.trim(),
          expiresAt: parsed.expiresAt,
        }
      }
      // Descartar sesiones legacy (sin token Bearer) para solicitar nuevo ingreso
      window.sessionStorage.removeItem(key)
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
        if (res.ok && payload.ok && payload.waiter && payload.token) {
          this.syncMode = 'cloud'
          this.saveWaiterSession(resolved, {
            waiter: payload.waiter,
            token: payload.token,
            expiresAt: payload.expiresAt,
          })
          return {
            ok: true,
            waiter: payload.waiter,
            token: payload.token,
            expiresAt: payload.expiresAt,
          }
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
    const token = this.getStoredAdminToken(resolved)
    if (!token || typeof fetch === 'undefined') {
      return { ok: false, waiters: [], error: 'Sesión de administrador requerida.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/waiters`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })
      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }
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
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/waiters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      })
      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }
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

  async updateWaiter(
    tenantId: string,
    waiterId: string,
    payload: WaiterUpdatePayload
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/waiters/${encodeURIComponent(waiterId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(payload),
        }
      )
      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }
      if (!isJsonResponse(res)) {
        return { ok: false, error: 'No se pudo actualizar los datos del mozo.' }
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

  toggleWaiterActive(
    tenantId: string,
    waiterId: string,
    active: boolean
  ): Promise<{ ok: boolean; waiter?: WaiterProfile; waiters?: WaiterProfile[]; error?: string }> {
    return this.updateWaiter(tenantId, waiterId, { active })
  }

  async deleteWaiter(
    tenantId: string,
    waiterId: string
  ): Promise<{ ok: boolean; waiters?: WaiterProfile[]; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Sesión de administrador requerida.' }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/waiters/${encodeURIComponent(waiterId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ action: 'delete' }),
        }
      )
      if (res.status === 401) {
        this.clearAdminToken(resolved)
      }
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
    waiterToken: string,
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
          Authorization: `Bearer ${waiterToken}`,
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
    waiterToken: string,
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
            Authorization: `Bearer ${waiterToken}`,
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

  async deleteClubMember(
    tenantId: string,
    memberId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Tu sesión de gestión expiró. Volvé a iniciar sesión.' }
    }

    const currentPending = this.pendingMutations.get(resolved) ?? 0
    this.pendingMutations.set(resolved, currentPending + 1)

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/club/members/${encodeURIComponent(memberId)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${adminToken}`,
          },
        }
      )

      if (res.status === 401) {
        this.clearAdminToken(resolved)
        return { ok: false, error: 'Tu sesión de gestión expiró. Volvé a iniciar sesión.' }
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
        return { ok: false, error: payload.error || 'No se pudo eliminar el socio.' }
      }

      if (isValidState(payload.state)) {
        this.applyCloudState(resolved, payload.state, {
          suppressAlerts: true,
          broadcast: true,
        })
      }
      return { ok: true }
    } catch {
      return { ok: false, error: 'Sin conexión con el servidor.' }
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(resolved) ?? 1) - 1)
      this.pendingMutations.set(resolved, remaining)
    }
  }

  async getCachedAiDiagnosis(tenantId: string): Promise<AIDiagnoseResponse> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Iniciá sesión en Gestión para ver el Diagnóstico IA.' }
    }

    try {
      const res = await fetchWithTimeout(`${apiBase(resolved)}/ai/diagnose`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      })

      if (res.status === 401) {
        this.clearAdminToken(resolved)
        return { ok: false, error: 'Tu sesión de gestión expiró.' }
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'El servidor no respondió correctamente.' }
      }

      const payload = (await res.json()) as AIDiagnoseResponse
      return payload
    } catch {
      return { ok: false, error: 'No pudimos conectar con el servidor de análisis.' }
    }
  }

  async runAiDiagnosis(
    tenantId: string,
    options?: { forceRefresh?: boolean }
  ): Promise<AIDiagnoseResponse> {
    const resolved = resolveTenant(tenantId).id
    const adminToken = this.getStoredAdminToken(resolved)
    if (!adminToken || typeof fetch === 'undefined') {
      return { ok: false, error: 'Iniciá sesión en Gestión para ejecutar el Diagnóstico IA.' }
    }

    try {
      const res = await fetchWithTimeout(
        `${apiBase(resolved)}/ai/diagnose`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ forceRefresh: options?.forceRefresh === true }),
        },
        30_000
      )

      if (res.status === 401) {
        this.clearAdminToken(resolved)
        return { ok: false, error: 'Tu sesión de gestión expiró.' }
      }

      if (!isJsonResponse(res)) {
        return { ok: false, error: 'El motor de análisis no respondió correctamente.' }
      }

      const payload = (await res.json()) as AIDiagnoseResponse
      return payload
    } catch {
      return {
        ok: false,
        error: 'El análisis tardó demasiado o se cortó la conexión. Intentá de nuevo.',
      }
    }
  }
}

export const realtimeStore: RealtimeRepository = new CloudRealtimeStore()
