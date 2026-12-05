import { getTenantExact } from '../src/config/tenants'
import { resolveTenantAdminPin } from './tenantSecrets'
import type {
  CartItem,
  ClubMember,
  LiveAlert,
  Order,
  OrderStatus,
  PaymentMethod,
  SelectedOption,
  TableState,
  TableStatus,
  TenantConfig,
  TenantRuntimeState,
  WaiterProfile,
  WaiterSummary,
} from '../src/types/domain'

interface TableRow {
  tenant_id: string
  table_number: number
  status: TableStatus
  payment_method: PaymentMethod | null
  waiter_called_at: string | null
  bill_requested_at: string | null
  updated_at: string
}

interface OrderRow {
  id: string
  tenant_id: string
  table_number: number
  items_json: string
  total: number
  status: OrderStatus
  customer_name: string | null
  handled_by_waiter: string | null
  is_closed: number
  created_at: string
  updated_at: string
}

interface ClubMemberRow {
  id: string
  tenant_id: string
  name: string
  whatsapp: string
  email: string | null
  session_token: string | null
  verified: number
  points: number
  coupon: string
  visits: number
  favorite_item: string
  welcome_coupon_redeemed: number
  last_visit_at: string
  created_at: string
}

interface OtpCodeRow {
  id: string
  tenant_id: string
  email: string
  name: string
  whatsapp: string | null
  code: string
  expires_at: string
  consumed: number
  failed_attempts: number
  created_at: string
}

interface AlertRow {
  id: string
  tenant_id: string
  type: LiveAlert['type']
  table_number: number | null
  message: string
  acknowledged: number
  handled_by_waiter: string | null
  created_at: string
}

interface WaiterRow {
  id: string
  tenant_id: string
  name: string
  pin_hash?: string
  active: number
  created_at: string
}

interface RateLimitRow {
  rate_key: string
  tenant_id: string
  scope: string
  hits: number
  window_start_ms: number
  blocked_until_ms: number
  updated_at: string
}

interface IdempotencyLockRow {
  lock_key: string
  tenant_id: string
  scope: string
  response_json: string | null
  expires_at_ms: number
  created_at: string
}

const SECURITY_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, X-Admin-Pin, X-Waiter-Pin, X-Club-Session, X-Idempotency-Key',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

const VALID_ORDER_STATUSES = new Set<OrderStatus>(['new', 'preparing', 'ready', 'delivered'])
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['efectivo', 'transferencia', 'tarjeta'])
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const WAITER_PIN_REGEX = /^\d{4}$/

// Reglas de seguridad y rate limiting
const OTP_EXPIRY_MINUTES = 10
const OTP_SEND_WINDOW_MS = 10 * 60_000
const OTP_SEND_MAX_PER_WINDOW = 3
const OTP_MAX_VERIFY_ATTEMPTS = 5

const ADMIN_PIN_WINDOW_MS = 15 * 60_000
const ADMIN_PIN_MAX_FAILURES = 5
const ADMIN_PIN_LOCKOUT_MS = 5 * 60_000

const WAITER_PIN_WINDOW_MS = 15 * 60_000
const WAITER_PIN_MAX_FAILURES = 5
const WAITER_PIN_LOCKOUT_MS = 5 * 60_000

const ORDER_DUPLICATE_WINDOW_MS = 3_000
const REDEEM_DUPLICATE_WINDOW_MS = 5_000
const IDEMPOTENCY_TTL_MS = 5 * 60_000

const MAX_ORDER_ITEMS = 40
const MAX_ITEM_QUANTITY = 25

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta Débito/Crédito',
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...(extraHeaders ?? {}),
    },
  })
}

function errorResponse(
  message: string,
  status = 400,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): Response {
  return jsonResponse({ ok: false, error: message, ...(extra ?? {}) }, status, extraHeaders)
}

function unauthorizedAdminResponse(message = 'PIN de administrador requerido'): Response {
  return jsonResponse({ ok: false, error: message }, 401)
}

function minutesAgoISO(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString()
}

function daysAgoISO(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

function daysSince(isoDate: string): number {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  return Math.max(0, Math.floor(diffMs / 86_400_000))
}

function extractClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim()
  if (cfIp) return cfIp.slice(0, 64)
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim()
  if (forwarded) return forwarded.slice(0, 64)
  return 'local'
}

function sanitizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 72)
  return clean.length >= 8 ? clean : null
}

function parseTableNumber(raw: unknown, maxTables: number): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null
  if (typeof raw === 'string' && raw.trim() === '') return null
  const num = Number(raw)
  if (!Number.isInteger(num) || num < 1 || num > maxTables) return null
  return num
}

function parseCartItems(raw: string): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CartItem[]) : []
  } catch {
    return []
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function timingSafeEqualString(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder()
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash)
}

type WorkerEnv = Env & {
  APPS_SCRIPT_MAIL_SECRET?: string
  TENANT_ADMIN_PINS_JSON?: string
}

function getExpectedAdminPin(tenant: TenantConfig, env: WorkerEnv): string | null {
  const envPins =
    typeof env.TENANT_ADMIN_PINS_JSON === 'string' ? env.TENANT_ADMIN_PINS_JSON : undefined
  return resolveTenantAdminPin(tenant.id, envPins)
}

async function verifyAdminPinValue(
  provided: string | null | undefined,
  expectedPin: string | null
): Promise<boolean> {
  if (!expectedPin || typeof provided !== 'string') return false
  const trimmed = provided.trim()
  if (trimmed.length === 0) return false
  return timingSafeEqualString(trimmed, expectedPin)
}

async function checkAdminPinLockout(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const rateKey = `pin:${tenantId}:${clientIp}`
  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  if (row && Number(row.blocked_until_ms) > nowMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((Number(row.blocked_until_ms) - nowMs) / 1000)),
    }
  }
  return { locked: false, retryAfterSeconds: 0 }
}

async function recordAdminPinFailure(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number; attemptsRemaining: number }> {
  const rateKey = `pin:${tenantId}:${clientIp}`
  const nowIso = new Date(nowMs).toISOString()

  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  const withinWindow =
    row &&
    Number(row.blocked_until_ms) <= nowMs &&
    nowMs - Number(row.window_start_ms) < ADMIN_PIN_WINDOW_MS

  const nextHits = withinWindow ? Number(row.hits) + 1 : 1
  const nextWindowStart = withinWindow ? Number(row.window_start_ms) : nowMs
  const locked = nextHits >= ADMIN_PIN_MAX_FAILURES
  const blockedUntil = locked ? nowMs + ADMIN_PIN_LOCKOUT_MS : 0

  await db
    .prepare(
      `INSERT INTO security_rate_limits
        (rate_key, tenant_id, scope, hits, window_start_ms, blocked_until_ms, updated_at)
       VALUES (?, ?, 'admin_pin', ?, ?, ?, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         hits = excluded.hits,
         window_start_ms = excluded.window_start_ms,
         blocked_until_ms = excluded.blocked_until_ms,
         updated_at = excluded.updated_at`
    )
    .bind(rateKey, tenantId, nextHits, nextWindowStart, blockedUntil, nowIso)
    .run()

  return {
    locked,
    retryAfterSeconds: locked ? Math.ceil(ADMIN_PIN_LOCKOUT_MS / 1000) : 0,
    attemptsRemaining: Math.max(0, ADMIN_PIN_MAX_FAILURES - nextHits),
  }
}

async function clearAdminPinFailures(
  db: D1Database,
  tenantId: string,
  clientIp: string
): Promise<void> {
  const rateKey = `pin:${tenantId}:${clientIp}`
  await db
    .prepare('DELETE FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ?')
    .bind(rateKey, tenantId)
    .run()
}

async function hasValidAdminHeader(
  request: Request,
  env: Env,
  tenant: TenantConfig
): Promise<boolean> {
  const provided = request.headers.get('X-Admin-Pin')
  if (!provided || !provided.trim()) return false
  const clientIp = extractClientIp(request)
  const lock = await checkAdminPinLockout(env.DB, tenant.id, clientIp, Date.now())
  if (lock.locked) return false
  return verifyAdminPinValue(provided, getExpectedAdminPin(tenant, env))
}

async function requireAdminAuth(
  request: Request,
  env: Env,
  tenant: TenantConfig
): Promise<Response | null> {
  const clientIp = extractClientIp(request)
  const nowMs = Date.now()
  const lock = await checkAdminPinLockout(env.DB, tenant.id, clientIp, nowMs)
  if (lock.locked) {
    const mins = Math.max(1, Math.ceil(lock.retryAfterSeconds / 60))
    return errorResponse(
      `Acceso bloqueado temporalmente por intentos fallidos. Probá nuevamente en ${mins} ${mins === 1 ? 'minuto' : 'minutos'}.`,
      429,
      { retryAfterSeconds: lock.retryAfterSeconds },
      { 'Retry-After': String(lock.retryAfterSeconds) }
    )
  }

  const provided = request.headers.get('X-Admin-Pin')
  if (!provided || !provided.trim()) {
    return unauthorizedAdminResponse()
  }

  const valid = await verifyAdminPinValue(provided, getExpectedAdminPin(tenant, env))
  if (!valid) {
    const failure = await recordAdminPinFailure(env.DB, tenant.id, clientIp, nowMs)
    if (failure.locked) {
      return errorResponse(
        'Demasiados intentos fallidos. Acceso bloqueado por 5 minutos.',
        429,
        { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
        { 'Retry-After': String(failure.retryAfterSeconds) }
      )
    }
    return jsonResponse(
      {
        ok: false,
        error: 'PIN de administrador incorrecto.',
        attemptsRemaining: failure.attemptsRemaining,
      },
      401
    )
  }

  return null
}

async function hashWaiterPin(tenantId: string, pin: string): Promise<string> {
  const payload = `waiter-pin-v1:${tenantId}:${pin.trim()}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function checkWaiterPinLockout(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const rateKey = `waiter_pin:${tenantId}:${clientIp}`
  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  if (row && Number(row.blocked_until_ms) > nowMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((Number(row.blocked_until_ms) - nowMs) / 1000)),
    }
  }
  return { locked: false, retryAfterSeconds: 0 }
}

async function recordWaiterPinFailure(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number; attemptsRemaining: number }> {
  const rateKey = `waiter_pin:${tenantId}:${clientIp}`
  const nowIso = new Date(nowMs).toISOString()

  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  const withinWindow =
    row &&
    Number(row.blocked_until_ms) <= nowMs &&
    nowMs - Number(row.window_start_ms) < WAITER_PIN_WINDOW_MS

  const nextHits = withinWindow ? Number(row.hits) + 1 : 1
  const nextWindowStart = withinWindow ? Number(row.window_start_ms) : nowMs
  const locked = nextHits >= WAITER_PIN_MAX_FAILURES
  const blockedUntil = locked ? nowMs + WAITER_PIN_LOCKOUT_MS : 0

  await db
    .prepare(
      `INSERT INTO security_rate_limits
        (rate_key, tenant_id, scope, hits, window_start_ms, blocked_until_ms, updated_at)
       VALUES (?, ?, 'waiter_pin', ?, ?, ?, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         hits = excluded.hits,
         window_start_ms = excluded.window_start_ms,
         blocked_until_ms = excluded.blocked_until_ms,
         updated_at = excluded.updated_at`
    )
    .bind(rateKey, tenantId, nextHits, nextWindowStart, blockedUntil, nowIso)
    .run()

  return {
    locked,
    retryAfterSeconds: locked ? Math.ceil(WAITER_PIN_LOCKOUT_MS / 1000) : 0,
    attemptsRemaining: Math.max(0, WAITER_PIN_MAX_FAILURES - nextHits),
  }
}

async function clearWaiterPinFailures(
  db: D1Database,
  tenantId: string,
  clientIp: string
): Promise<void> {
  const rateKey = `waiter_pin:${tenantId}:${clientIp}`
  await db
    .prepare('DELETE FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ?')
    .bind(rateKey, tenantId)
    .run()
}

async function findActiveWaiterByPin(
  db: D1Database,
  tenantId: string,
  rawPin: string | null | undefined
): Promise<WaiterSummary | null> {
  if (typeof rawPin !== 'string') return null
  const cleanPin = rawPin.trim()
  if (!WAITER_PIN_REGEX.test(cleanPin)) return null

  const pinHash = await hashWaiterPin(tenantId, cleanPin)
  const row = await db
    .prepare(
      `SELECT id, name FROM waiters
       WHERE tenant_id = ? AND pin_hash = ? AND active = 1
       LIMIT 1`
    )
    .bind(tenantId, pinHash)
    .first<{ id: string; name: string }>()

  if (!row) return null
  return { id: row.id, name: row.name }
}

type StaffAuthResult =
  | { ok: true; role: 'admin' }
  | { ok: true; role: 'waiter'; waiter: WaiterSummary }
  | { ok: false; response: Response }

async function resolveStaffAuth(
  request: Request,
  env: Env,
  tenant: TenantConfig
): Promise<StaffAuthResult> {
  const adminHeader = request.headers.get('X-Admin-Pin')
  if (adminHeader && adminHeader.trim().length > 0) {
    const authErr = await requireAdminAuth(request, env, tenant)
    if (authErr) return { ok: false, response: authErr }
    return { ok: true, role: 'admin' }
  }

  const waiterHeader = request.headers.get('X-Waiter-Pin')
  if (waiterHeader && waiterHeader.trim().length > 0) {
    const clientIp = extractClientIp(request)
    const nowMs = Date.now()
    const lock = await checkWaiterPinLockout(env.DB, tenant.id, clientIp, nowMs)
    if (lock.locked) {
      const mins = Math.max(1, Math.ceil(lock.retryAfterSeconds / 60))
      return {
        ok: false,
        response: errorResponse(
          `Demasiados intentos fallidos. Esperá ${mins} ${mins === 1 ? 'minuto' : 'minutos'} antes de volver a intentar.`,
          429,
          { retryAfterSeconds: lock.retryAfterSeconds, attemptsRemaining: 0 },
          { 'Retry-After': String(lock.retryAfterSeconds) }
        ),
      }
    }

    const waiter = await findActiveWaiterByPin(env.DB, tenant.id, waiterHeader)
    if (!waiter) {
      const failure = await recordWaiterPinFailure(env.DB, tenant.id, clientIp, nowMs)
      if (failure.locked) {
        return {
          ok: false,
          response: errorResponse(
            'Demasiados intentos fallidos. Acceso de salón bloqueado durante 5 minutos.',
            429,
            { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
            { 'Retry-After': String(failure.retryAfterSeconds) }
          ),
        }
      }
      return {
        ok: false,
        response: jsonResponse(
          {
            ok: false,
            error: 'PIN de mozo inválido o cuenta desactivada.',
            attemptsRemaining: failure.attemptsRemaining,
          },
          401
        ),
      }
    }

    return { ok: true, role: 'waiter', waiter }
  }

  return { ok: false, response: unauthorizedAdminResponse('PIN de acceso requerido') }
}

async function loadTenantWaitersWithMetrics(
  db: D1Database,
  tenantId: string
): Promise<WaiterProfile[]> {
  const [waiterRes, deliveredOrdersRes, handledAlertsRes] = await db.batch([
    db
      .prepare(
        `SELECT id, tenant_id, name, active, created_at
         FROM waiters
         WHERE tenant_id = ?
         ORDER BY active DESC, created_at DESC`
      )
      .bind(tenantId),
    db
      .prepare(
        `SELECT handled_by_waiter, updated_at
         FROM orders
         WHERE tenant_id = ? AND status = 'delivered' AND handled_by_waiter IS NOT NULL`
      )
      .bind(tenantId),
    db
      .prepare(
        `SELECT handled_by_waiter
         FROM live_alerts
         WHERE tenant_id = ? AND handled_by_waiter IS NOT NULL`
      )
      .bind(tenantId),
  ])

  const waiterRows = (waiterRes?.results ?? []) as WaiterRow[]
  const deliveredRows = (deliveredOrdersRes?.results ?? []) as {
    handled_by_waiter: string
    updated_at: string
  }[]
  const alertRows = (handledAlertsRes?.results ?? []) as { handled_by_waiter: string }[]

  // Día calendario de Argentina (UTC-3)
  const todayAr = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const deliveredTodayMap = new Map<string, number>()
  const deliveredTotalMap = new Map<string, number>()
  const alertsMap = new Map<string, number>()

  for (const row of deliveredRows) {
    const key = row.handled_by_waiter.trim().toLowerCase()
    if (!key) continue
    deliveredTotalMap.set(key, (deliveredTotalMap.get(key) ?? 0) + 1)
    const rowDayAr = new Date(new Date(row.updated_at).getTime() - 3 * 3_600_000)
      .toISOString()
      .slice(0, 10)
    if (rowDayAr === todayAr) {
      deliveredTodayMap.set(key, (deliveredTodayMap.get(key) ?? 0) + 1)
    }
  }

  for (const row of alertRows) {
    const key = row.handled_by_waiter.trim().toLowerCase()
    if (!key) continue
    alertsMap.set(key, (alertsMap.get(key) ?? 0) + 1)
  }

  return waiterRows.map((row) => {
    const key = row.name.trim().toLowerCase()
    return {
      id: row.id,
      tenantId: row.tenant_id,
      name: row.name,
      active: Number(row.active) === 1,
      createdAt: row.created_at,
      deliveredToday: deliveredTodayMap.get(key) ?? 0,
      deliveredTotal: deliveredTotalMap.get(key) ?? 0,
      alertsHandled: alertsMap.get(key) ?? 0,
    }
  })
}

async function checkSlidingWindowLimit(
  db: D1Database,
  tenantId: string,
  rateKey: string,
  maxHits: number,
  windowMs: number,
  nowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds: number; currentRow: RateLimitRow | null }> {
  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  if (row && nowMs - Number(row.window_start_ms) < windowMs && Number(row.hits) >= maxHits) {
    const remainingMs = Number(row.window_start_ms) + windowMs - nowMs
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      currentRow: row,
    }
  }

  return { allowed: true, retryAfterSeconds: 0, currentRow: row ?? null }
}

function buildSlidingWindowUpsert(
  db: D1Database,
  tenantId: string,
  rateKey: string,
  scope: string,
  currentRow: RateLimitRow | null,
  windowMs: number,
  nowMs: number
): D1PreparedStatement {
  const withinWindow = currentRow !== null && nowMs - Number(currentRow.window_start_ms) < windowMs
  const nextHits = withinWindow ? Number(currentRow.hits) + 1 : 1
  const nextWindowStart = withinWindow ? Number(currentRow.window_start_ms) : nowMs
  const nowIso = new Date(nowMs).toISOString()

  return db
    .prepare(
      `INSERT INTO security_rate_limits
        (rate_key, tenant_id, scope, hits, window_start_ms, blocked_until_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         hits = excluded.hits,
         window_start_ms = excluded.window_start_ms,
         blocked_until_ms = 0,
         updated_at = excluded.updated_at`
    )
    .bind(rateKey, tenantId, scope, nextHits, nextWindowStart, nowIso)
}

/**
 * Reconstruye y cotiza estrictamente en el servidor cada ítem del pedido usando
 * exclusivamente `tenant.menu` y sus `customizationGroups`.
 * Rechaza cantidades negativas/decimales/NaN, precios manipulados negativos/NaN,
 * ítems inexistentes o de otro comercio, opciones inválidas y montos <= $0.
 */
function resolveAndPriceOrderItems(
  tenant: TenantConfig,
  rawItems: unknown
):
  | { ok: true; items: CartItem[]; total: number; itemCount: number }
  | { ok: false; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'El pedido debe incluir al menos un producto.' }
  }
  if (rawItems.length > MAX_ORDER_ITEMS) {
    return { ok: false, error: `Máximo ${MAX_ORDER_ITEMS} ítems por pedido.` }
  }

  const menuById = new Map(tenant.menu.map((item) => [item.id, item]))
  const verifiedItems: CartItem[] = []

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Formato de producto inválido en el pedido.' }
    }
    const candidate = raw as Partial<CartItem> & { quantity?: unknown; unitPrice?: unknown }

    const menuItemId = typeof candidate.menuItemId === 'string' ? candidate.menuItemId.trim() : ''
    const menuItem = menuById.get(menuItemId)
    if (!menuItem) {
      return {
        ok: false,
        error: 'Uno o más productos no existen en la carta activa de este comercio.',
      }
    }

    if (
      typeof candidate.quantity !== 'number' ||
      !Number.isInteger(candidate.quantity) ||
      candidate.quantity < 1 ||
      candidate.quantity > MAX_ITEM_QUANTITY
    ) {
      return {
        ok: false,
        error: `Cantidad inválida para "${menuItem.name}". Debe ser un entero entre 1 y ${MAX_ITEM_QUANTITY}.`,
      }
    }

    if (candidate.unitPrice !== undefined) {
      if (
        typeof candidate.unitPrice !== 'number' ||
        !Number.isFinite(candidate.unitPrice) ||
        candidate.unitPrice < 0
      ) {
        return { ok: false, error: 'Monto de producto inválido.' }
      }
    }

    const groups = menuItem.customizationGroups ?? []
    const groupById = new Map(groups.map((g) => [g.id, g]))
    const selectedByGroup = new Map<string, SelectedOption>()

    if (candidate.options !== undefined) {
      if (!Array.isArray(candidate.options)) {
        return { ok: false, error: 'Opciones de producto con formato inválido.' }
      }
      for (const rawOpt of candidate.options) {
        if (!rawOpt || typeof rawOpt !== 'object') {
          return { ok: false, error: 'Opción de producto inválida.' }
        }
        const optCandidate = rawOpt as Partial<SelectedOption>
        const groupId = typeof optCandidate.groupId === 'string' ? optCandidate.groupId.trim() : ''
        const optionId =
          typeof optCandidate.optionId === 'string' ? optCandidate.optionId.trim() : ''
        const group = groupById.get(groupId)
        if (!group) {
          return {
            ok: false,
            error: `Opción de personalización inválida para "${menuItem.name}".`,
          }
        }
        if (selectedByGroup.has(groupId)) {
          return {
            ok: false,
            error: `Opción duplicada en "${group.label}" para "${menuItem.name}".`,
          }
        }
        const serverOption = group.options.find((o) => o.id === optionId)
        if (!serverOption) {
          return {
            ok: false,
            error: `Variante no disponible en "${group.label}" para "${menuItem.name}".`,
          }
        }
        selectedByGroup.set(groupId, {
          groupId: group.id,
          groupLabel: group.label,
          optionId: serverOption.id,
          optionLabel: serverOption.label,
          priceDelta: serverOption.priceDelta,
        })
      }
    }

    // Completar grupos requeridos faltantes solo con su variante base sin recargo
    for (const group of groups) {
      if (group.required && !selectedByGroup.has(group.id)) {
        const defaultOption = group.options[0]
        if (!defaultOption || defaultOption.priceDelta !== 0) {
          return {
            ok: false,
            error: `Seleccioná una opción en "${group.label}" para "${menuItem.name}".`,
          }
        }
        selectedByGroup.set(group.id, {
          groupId: group.id,
          groupLabel: group.label,
          optionId: defaultOption.id,
          optionLabel: defaultOption.label,
          priceDelta: defaultOption.priceDelta,
        })
      }
    }

    const verifiedOptions = Array.from(selectedByGroup.values())
    const optionsDelta = verifiedOptions.reduce((sum, opt) => sum + opt.priceDelta, 0)
    const serverUnitPrice = Math.round(menuItem.price + optionsDelta)

    if (!Number.isSafeInteger(serverUnitPrice) || serverUnitPrice <= 0) {
      return { ok: false, error: 'Error de configuración de precio del producto.' }
    }

    const cleanNotes =
      typeof candidate.notes === 'string' ? candidate.notes.trim().slice(0, 240) : ''
    const optSignature = verifiedOptions.map((o) => `${o.groupId}:${o.optionId}`).join('|')

    verifiedItems.push({
      cartKey: `${menuItem.id}::${optSignature}::${cleanNotes}`,
      menuItemId: menuItem.id,
      name: menuItem.name,
      unitPrice: serverUnitPrice,
      quantity: candidate.quantity,
      image: menuItem.image,
      options: verifiedOptions,
      notes: cleanNotes,
    })
  }

  const total = verifiedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const itemCount = verifiedItems.reduce((sum, item) => sum + item.quantity, 0)

  if (!Number.isSafeInteger(total) || total <= 0) {
    return { ok: false, error: 'El total del pedido debe ser mayor a $0.' }
  }

  return { ok: true, items: verifiedItems, total, itemCount }
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1)
  const range = 900_000
  const maxUnbiased = Math.floor(0x1_0000_0000 / range) * range
  let value = 0
  do {
    crypto.getRandomValues(arr)
    value = arr[0]
  } while (value >= maxUnbiased)
  return String(100_000 + (value % range))
}

function mapClubMemberRow(row: ClubMemberRow): ClubMember {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    whatsapp: row.whatsapp,
    email: row.email ?? undefined,
    verified: Number(row.verified) === 1,
    coupon: row.coupon,
    points: Number(row.points),
    visits: Number(row.visits),
    joinedAt: row.created_at,
    lastVisitAt: row.last_visit_at,
    daysSinceLastVisit: daysSince(row.last_visit_at),
    favoriteItem: row.favorite_item,
    welcomeCouponRedeemed: Number(row.welcome_coupon_redeemed) === 1,
  }
}

function buildOtpEmailHtml(tenant: TenantConfig, guestName: string, code: string): string {
  const safeName = escapeHtml(guestName)
  const safeClub = escapeHtml(tenant.club.name)
  const safeBrand = escapeHtml(tenant.name)
  const safeAddress = escapeHtml(`${tenant.address} · ${tenant.city}`)
  const safeCode = escapeHtml(code)

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Tu código de acceso a ${safeClub}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background-color:#FAF7F2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#2B241E;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:480px;margin:0 auto;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E8DFD3;">
      <tr>
        <td style="background-color:#1C4A3B;padding:28px 24px;text-align:center;">
          <p style="margin:0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#E5C17B;font-weight:700;">
            ${safeBrand}
          </p>
          <h1 style="margin:8px 0 0;font-size:22px;line-height:1.25;color:#FAF7F2;font-weight:700;">
            Bienvenido a ${safeClub}
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 24px;">
          <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2B241E;">
            Hola <strong>${safeName}</strong>,
          </p>
          <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#5D534A;">
            Usá este código de verificación de 6 dígitos para activar tu tarjeta digital, sumar puntos en cada pedido y canjear premios desde tu mesa:
          </p>
          <div style="background-color:#FAF7F2;border:2px dashed #C8922A;border-radius:12px;padding:18px 16px;text-align:center;margin:0 0 22px;">
            <span style="display:inline-block;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#1C4A3B;">
              ${safeCode}
            </span>
          </div>
          <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#5D534A;text-align:center;">
            Este código vence en <strong>${OTP_EXPIRY_MINUTES} minutos</strong>.
          </p>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#8B7E72;text-align:center;">
            Si no solicitaste este ingreso, podés ignorar este mensaje.
          </p>
        </td>
      </tr>
      <tr>
        <td style="background-color:#F4EEE4;padding:16px 24px;text-align:center;border-top:1px solid #E8DFD3;">
          <p style="margin:0;font-size:12px;color:#6E6257;">
            ${safeBrand} · ${safeAddress}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

async function seedTenantDemo(db: D1Database, tenant: TenantConfig): Promise<void> {
  const tenantId = tenant.id
  const now = new Date().toISOString()

  const firstCoffee = tenant.menu[0]
  const sweetItem = tenant.menu.find((m) => m.category === 'dulce') ?? tenant.menu[0]
  const freshItem = tenant.menu.find((m) => m.category === 'jugos') ?? tenant.menu[0]
  const brunchItem = tenant.menu.find((m) => m.category === 'salado') ?? tenant.menu[0]

  const prefix = tenantId.slice(0, 3).toUpperCase()
  const order1Id = `ORD-${prefix}-101`
  const order2Id = `ORD-${prefix}-102`
  const order1Created = minutesAgoISO(9)
  const order1Updated = minutesAgoISO(6)
  const order2Created = minutesAgoISO(28)
  const order2Updated = minutesAgoISO(19)

  const order1Items: CartItem[] = [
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
  ]

  const order2Items: CartItem[] = [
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
  ]

  const order1Total = firstCoffee.price * 2 + sweetItem.price
  const order2Total = brunchItem.price + freshItem.price

  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM tables_state WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM orders WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM club_members WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM live_alerts WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM otp_codes WHERE tenant_id = ?').bind(tenantId),
    db.prepare('DELETE FROM idempotency_locks WHERE tenant_id = ?').bind(tenantId),
  ]

  for (let tableNum = 1; tableNum <= tenant.tableCount; tableNum++) {
    const status: TableStatus = tableNum === 2 || tableNum === 6 ? 'occupied' : 'free'
    const updatedAt = tableNum === 2 ? order1Created : tableNum === 6 ? order2Created : now
    statements.push(
      db
        .prepare(
          `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, waiter_called_at, bill_requested_at, updated_at)
           VALUES (?, ?, ?, NULL, NULL, NULL, ?)`
        )
        .bind(tenantId, tableNum, status, updatedAt)
    )
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO orders (id, tenant_id, table_number, items_json, total, status, customer_name, is_closed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        order1Id,
        tenantId,
        2,
        JSON.stringify(order1Items),
        order1Total,
        'preparing',
        null,
        order1Created,
        order1Updated
      ),
    db
      .prepare(
        `INSERT INTO orders (id, tenant_id, table_number, items_json, total, status, customer_name, is_closed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        order2Id,
        tenantId,
        6,
        JSON.stringify(order2Items),
        order2Total,
        'delivered',
        null,
        order2Created,
        order2Updated
      )
  )

  const seedMembers = [
    {
      id: `${tenantId}-mem-1`,
      name: 'Camila Pereyra',
      whatsapp: '+54 9 3482 541290',
      email: 'camila.pereyra@gmail.com',
      points: 75,
      visits: 9,
      joinedDaysAgo: 95,
      lastVisitDaysAgo: 3,
      favoriteItem: firstCoffee.name,
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-2`,
      name: 'Luciano Benítez',
      whatsapp: '+54 9 3482 612044',
      email: 'luciano.benitez@gmail.com',
      points: 52,
      visits: 6,
      joinedDaysAgo: 120,
      lastVisitDaysAgo: 36,
      favoriteItem: brunchItem.name,
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-3`,
      name: 'Sofía Nardelli',
      whatsapp: '+54 9 3482 409812',
      email: 'sofia.nardelli@gmail.com',
      points: 38,
      visits: 4,
      joinedDaysAgo: 88,
      lastVisitDaysAgo: 42,
      favoriteItem: freshItem.name,
      redeemed: 0,
    },
    {
      id: `${tenantId}-mem-4`,
      name: 'Martín Sponton',
      whatsapp: '+54 9 3482 587321',
      email: 'martin.sponton@gmail.com',
      points: 125,
      visits: 15,
      joinedDaysAgo: 140,
      lastVisitDaysAgo: 1,
      favoriteItem: firstCoffee.name,
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-5`,
      name: 'Valentina Cian',
      whatsapp: '+54 9 3482 663109',
      email: 'valentina.cian@gmail.com',
      points: 18,
      visits: 2,
      joinedDaysAgo: 64,
      lastVisitDaysAgo: 33,
      favoriteItem: sweetItem.name,
      redeemed: 0,
    },
  ]

  for (const m of seedMembers) {
    statements.push(
      db
        .prepare(
          `INSERT INTO club_members
            (id, tenant_id, name, whatsapp, email, verified, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          m.id,
          tenantId,
          m.name,
          m.whatsapp,
          m.email,
          m.points,
          tenant.club.welcomeCouponCode,
          m.visits,
          m.favoriteItem,
          m.redeemed,
          daysAgoISO(m.lastVisitDaysAgo),
          daysAgoISO(m.joinedDaysAgo)
        )
    )
  }

  await db.batch(statements)
}

async function ensureTenantInitialized(db: D1Database, tenant: TenantConfig): Promise<string> {
  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM tables_state WHERE tenant_id = ?')
    .bind(tenant.id)
    .first<{ cnt: number }>()

  if (!countRow || Number(countRow.cnt) === 0) {
    await seedTenantDemo(db, tenant)
  }
  return tenant.id
}

async function loadTenantState(
  db: D1Database,
  tenant: TenantConfig,
  options?: { includeClubMembers?: boolean }
): Promise<TenantRuntimeState> {
  const tenantId = await ensureTenantInitialized(db, tenant)
  const includeClubMembers = options?.includeClubMembers === true

  const batchQueries: D1PreparedStatement[] = [
    db
      .prepare('SELECT * FROM tables_state WHERE tenant_id = ? ORDER BY table_number ASC')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM orders WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM live_alerts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20')
      .bind(tenantId),
  ]

  if (includeClubMembers) {
    batchQueries.push(
      db
        .prepare('SELECT * FROM club_members WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(tenantId)
    )
  }

  const results = await db.batch(batchQueries)
  const tableRows = (results[0]?.results ?? []) as TableRow[]
  const orderRows = (results[1]?.results ?? []) as OrderRow[]
  const alertRows = (results[2]?.results ?? []) as AlertRow[]
  const memberRows = includeClubMembers
    ? ((results[3]?.results ?? []) as ClubMemberRow[])
    : []

  const orders: Order[] = orderRows.map((row) => {
    const items = parseCartItems(row.items_json)
    const isRewardRedemption =
      Number(row.total) === 0 && items.some((item) => item.name.includes('CANJE CLUB:'))
    return {
      id: row.id,
      tenantId: row.tenant_id,
      tableNumber: Number(row.table_number),
      items,
      total: Number(row.total),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      customerName: row.customer_name ?? undefined,
      handledByWaiter: row.handled_by_waiter ?? undefined,
      ...(isRewardRedemption ? { isRewardRedemption: true } : {}),
    }
  })

  const tables: Record<number, TableState> = {}
  for (let i = 1; i <= tenant.tableCount; i++) {
    tables[i] = {
      tableNumber: i,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }
  }

  for (const row of tableRows) {
    const num = Number(row.table_number)
    if (num < 1 || num > tenant.tableCount) continue
    tables[num] = {
      tableNumber: num,
      status: row.status,
      currentTotal: 0,
      activeOrderIds: [],
      lastEventAt: row.updated_at,
      waiterCalledAt: row.waiter_called_at ?? undefined,
      billRequestedAt: row.bill_requested_at ?? undefined,
      paymentMethod: row.payment_method ?? undefined,
    }
  }

  for (const row of orderRows) {
    if (Number(row.is_closed) === 0) {
      const num = Number(row.table_number)
      if (num < 1 || num > tenant.tableCount) continue
      const current = tables[num] ?? {
        tableNumber: num,
        status: 'occupied' as TableStatus,
        currentTotal: 0,
        activeOrderIds: [],
      }
      current.currentTotal += Number(row.total)
      current.activeOrderIds.push(row.id)
      tables[num] = current
    }
  }

  const clubMembers: ClubMember[] = memberRows.map(mapClubMemberRow)

  const alerts: LiveAlert[] = alertRows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    type: row.type,
    tableNumber: row.table_number !== null ? Number(row.table_number) : undefined,
    message: row.message,
    createdAt: row.created_at,
    acknowledged: Number(row.acknowledged) === 1,
    handledByWaiter: row.handled_by_waiter ?? undefined,
  }))

  return {
    tenantId,
    tables,
    orders,
    clubMembers,
    alerts,
    updatedAt: new Date().toISOString(),
  }
}

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: SECURITY_HEADERS })
    }

    const url = new URL(request.url)
    const segments = url.pathname.split('/').filter(Boolean)

    if (segments[0] !== 'api' || segments.length < 3) {
      return errorResponse('Ruta de API no encontrada', 404)
    }

    const rawTenantId = decodeURIComponent(segments[1]).trim().toLowerCase()
    const tenant = getTenantExact(rawTenantId)
    if (!tenant) {
      return errorResponse('Comercio no encontrado', 404)
    }

    const tenantId = tenant.id
    const resource = segments[2]
    const clientIp = extractClientIp(request)

    try {
      // POST /api/:tenantId/admin/verify-pin (Rate limited: 5 fallos => 5 min bloqueo en D1)
      if (
        resource === 'admin' &&
        segments.length === 4 &&
        segments[3] === 'verify-pin' &&
        request.method === 'POST'
      ) {
        const nowMs = Date.now()
        const lock = await checkAdminPinLockout(env.DB, tenantId, clientIp, nowMs)
        if (lock.locked) {
          const mins = Math.max(1, Math.ceil(lock.retryAfterSeconds / 60))
          return errorResponse(
            `Demasiados intentos fallidos. Esperá ${mins} ${mins === 1 ? 'minuto' : 'minutos'} antes de volver a intentar.`,
            429,
            { retryAfterSeconds: lock.retryAfterSeconds, attemptsRemaining: 0 },
            { 'Retry-After': String(lock.retryAfterSeconds) }
          )
        }

        const body = await readJsonBody<{ pin?: string }>(request)
        const candidatePin =
          typeof body?.pin === 'string' && body.pin.trim().length > 0
            ? body.pin
            : request.headers.get('X-Admin-Pin')

        const valid = await verifyAdminPinValue(candidatePin, getExpectedAdminPin(tenant, env))
        if (!valid) {
          const failure = await recordAdminPinFailure(env.DB, tenantId, clientIp, nowMs)
          if (failure.locked) {
            return errorResponse(
              'Demasiados intentos fallidos. Acceso bloqueado durante 5 minutos.',
              429,
              { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
              { 'Retry-After': String(failure.retryAfterSeconds) }
            )
          }
          return jsonResponse(
            {
              ok: false,
              error: `PIN incorrecto. Te quedan ${failure.attemptsRemaining} ${failure.attemptsRemaining === 1 ? 'intento' : 'intentos'}.`,
              attemptsRemaining: failure.attemptsRemaining,
            },
            401
          )
        }

        await clearAdminPinFailures(env.DB, tenantId, clientIp)
        return jsonResponse({ ok: true })
      }

      // POST /api/:tenantId/waiters/auth (Login individual de mozo con rate limit 5 fallos / 5 min)
      if (
        resource === 'waiters' &&
        segments.length === 4 &&
        segments[3] === 'auth' &&
        request.method === 'POST'
      ) {
        const nowMs = Date.now()
        const lock = await checkWaiterPinLockout(env.DB, tenantId, clientIp, nowMs)
        if (lock.locked) {
          const mins = Math.max(1, Math.ceil(lock.retryAfterSeconds / 60))
          return errorResponse(
            `Demasiados intentos fallidos. Esperá ${mins} ${mins === 1 ? 'minuto' : 'minutos'} antes de volver a intentar.`,
            429,
            { retryAfterSeconds: lock.retryAfterSeconds, attemptsRemaining: 0 },
            { 'Retry-After': String(lock.retryAfterSeconds) }
          )
        }

        const body = await readJsonBody<{ pin?: string }>(request)
        const candidatePin =
          typeof body?.pin === 'string' && body.pin.trim().length > 0
            ? body.pin
            : request.headers.get('X-Waiter-Pin')

        const waiter = await findActiveWaiterByPin(env.DB, tenantId, candidatePin)
        if (!waiter) {
          const failure = await recordWaiterPinFailure(env.DB, tenantId, clientIp, nowMs)
          if (failure.locked) {
            return errorResponse(
              'Demasiados intentos fallidos. Acceso de salón bloqueado durante 5 minutos.',
              429,
              { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
              { 'Retry-After': String(failure.retryAfterSeconds) }
            )
          }
          return jsonResponse(
            {
              ok: false,
              error: `PIN de mozo incorrecto o inactivo. Te quedan ${failure.attemptsRemaining} ${failure.attemptsRemaining === 1 ? 'intento' : 'intentos'}.`,
              attemptsRemaining: failure.attemptsRemaining,
            },
            401
          )
        }

        await clearWaiterPinFailures(env.DB, tenantId, clientIp)
        return jsonResponse({ ok: true, waiter })
      }

      // GET /api/:tenantId/waiters (Solo Admin con X-Admin-Pin; nunca expone pin_hash)
      if (resource === 'waiters' && segments.length === 3 && request.method === 'GET') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
        return jsonResponse({ ok: true, waiters })
      }

      // POST /api/:tenantId/waiters (Solo Admin con X-Admin-Pin)
      if (resource === 'waiters' && segments.length === 3 && request.method === 'POST') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const body = await readJsonBody<{ name?: unknown; pin?: unknown }>(request)
        const cleanName = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : ''
        const cleanPin = typeof body?.pin === 'string' ? body.pin.trim() : ''

        if (cleanName.length < 2) {
          return errorResponse('Ingresá el nombre del mozo (mínimo 2 caracteres).')
        }
        if (!WAITER_PIN_REGEX.test(cleanPin)) {
          return errorResponse('El PIN del mozo debe tener exactamente 4 dígitos numéricos.')
        }

        const matchesAdminPin = await verifyAdminPinValue(
          cleanPin,
          getExpectedAdminPin(tenant, env)
        )
        if (matchesAdminPin) {
          return errorResponse(
            'El PIN del mozo no puede coincidir con el PIN de administrador. Elegí otro.'
          )
        }

        const pinHash = await hashWaiterPin(tenantId, cleanPin)
        const existingPin = await env.DB.prepare(
          'SELECT id FROM waiters WHERE tenant_id = ? AND pin_hash = ? LIMIT 1'
        )
          .bind(tenantId, pinHash)
          .first<{ id: string }>()

        if (existingPin) {
          return errorResponse(
            'Ese PIN ya está asignado a otro mozo en este comercio. Elegí otro PIN.',
            409
          )
        }

        const now = new Date().toISOString()
        const waiterId = `wtr_${tenantId.slice(0, 3)}_${crypto.randomUUID().slice(0, 8)}`
        await env.DB.prepare(
          `INSERT INTO waiters (id, tenant_id, name, pin_hash, active, created_at)
           VALUES (?, ?, ?, ?, 1, ?)`
        )
          .bind(waiterId, tenantId, cleanName, pinHash, now)
          .run()

        const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
        const created = waiters.find((w) => w.id === waiterId)
        return jsonResponse({ ok: true, waiter: created, waiters }, 201)
      }

      // PATCH / DELETE /api/:tenantId/waiters/:waiterId (Solo Admin con X-Admin-Pin)
      if (
        resource === 'waiters' &&
        segments.length === 4 &&
        segments[3] !== 'auth' &&
        (request.method === 'PATCH' || request.method === 'DELETE')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const waiterId = decodeURIComponent(segments[3])
        const body =
          request.method === 'PATCH'
            ? await readJsonBody<{ active?: unknown; action?: string; name?: unknown }>(request)
            : null

        if (request.method === 'DELETE' || body?.action === 'delete') {
          const delRes = await env.DB.prepare(
            'DELETE FROM waiters WHERE id = ? AND tenant_id = ?'
          )
            .bind(waiterId, tenantId)
            .run()

          if (!delRes.meta || Number(delRes.meta.changes) === 0) {
            return errorResponse('Mozo no encontrado en este comercio.', 404)
          }

          const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
          return jsonResponse({ ok: true, deletedId: waiterId, waiters })
        }

        const existing = await env.DB.prepare(
          'SELECT id, name, active FROM waiters WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(waiterId, tenantId)
          .first<{ id: string; name: string; active: number }>()

        if (!existing) {
          return errorResponse('Mozo no encontrado en este comercio.', 404)
        }

        const nextActive =
          typeof body?.active === 'boolean'
            ? body.active
              ? 1
              : 0
            : Number(existing.active) === 1
              ? 0
              : 1
        const nextName =
          typeof body?.name === 'string' && body.name.trim().length >= 2
            ? body.name.trim().slice(0, 60)
            : existing.name

        await env.DB.prepare(
          'UPDATE waiters SET active = ?, name = ? WHERE id = ? AND tenant_id = ?'
        )
          .bind(nextActive, nextName, waiterId, tenantId)
          .run()

        const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
        const updated = waiters.find((w) => w.id === waiterId)
        return jsonResponse({ ok: true, waiter: updated, waiters })
      }

      // GET /api/:tenantId/state (Admin incluye clubMembers; Mozo con X-Waiter-Pin siempre recibe clubMembers: [])
      if (resource === 'state' && segments.length === 3 && request.method === 'GET') {
        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        if (!isAdmin) {
          const waiterHeader = request.headers.get('X-Waiter-Pin')
          if (waiterHeader && waiterHeader.trim().length > 0) {
            const waiter = await findActiveWaiterByPin(env.DB, tenantId, waiterHeader)
            if (!waiter) {
              return jsonResponse(
                { ok: false, error: 'PIN de mozo inválido o cuenta desactivada.' },
                401
              )
            }
          }
        }
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        return jsonResponse(state)
      }

      // POST /api/:tenantId/orders (Precios 100% desde servidor + anti-duplicado < 3s + puntos loyaltyConfig)
      if (resource === 'orders' && segments.length === 3 && request.method === 'POST') {
        await ensureTenantInitialized(env.DB, tenant)
        const body = await readJsonBody<{
          tableNumber?: unknown
          items?: unknown
          customerName?: unknown
          idempotencyKey?: unknown
          clubSessionToken?: unknown
        }>(request)

        if (!body) {
          return errorResponse('Cuerpo del pedido inválido.')
        }

        const tableNumber = parseTableNumber(body.tableNumber, tenant.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${tenant.tableCount}.`
          )
        }

        const priced = resolveAndPriceOrderItems(tenant, body.items)
        if (!priced.ok) {
          return errorResponse(priced.error, 400)
        }

        const nowMs = Date.now()
        const now = new Date(nowMs).toISOString()

        const idempotencyKey =
          sanitizeIdempotencyKey(request.headers.get('X-Idempotency-Key')) ??
          sanitizeIdempotencyKey(body.idempotencyKey)

        // 1. Replay idempotente si el cliente reintentó exactamente el mismo pedido tras un corte de red
        if (idempotencyKey) {
          const idemLockKey = `order_idem:${tenantId}:${idempotencyKey}`
          const existingIdem = await env.DB.prepare(
            `SELECT * FROM idempotency_locks
             WHERE lock_key = ? AND tenant_id = ? AND expires_at_ms > ?
             LIMIT 1`
          )
            .bind(idemLockKey, tenantId, nowMs)
            .first<IdempotencyLockRow>()

          if (existingIdem?.response_json) {
            try {
              const cached = JSON.parse(existingIdem.response_json) as Record<string, unknown>
              return jsonResponse({ ...cached, ok: true, idempotentReplay: true }, 200)
            } catch {
              // Continuar si el JSON almacenado estuviera vacío
            }
          }
        }

        // 2. Protección contra pedidos duplicados accidentales (< 3 segundos en la misma mesa)
        const duplicateCutoffIso = new Date(nowMs - ORDER_DUPLICATE_WINDOW_MS).toISOString()
        const recentTableOrder = await env.DB.prepare(
          `SELECT id, created_at FROM orders
           WHERE tenant_id = ? AND table_number = ? AND total > 0 AND created_at >= ?
           ORDER BY created_at DESC
           LIMIT 1`
        )
          .bind(tenantId, tableNumber, duplicateCutoffIso)
          .first<{ id: string; created_at: string }>()

        if (recentTableOrder) {
          return errorResponse(
            'Ya recibimos tu pedido recién. Esperá unos segundos antes de enviar otro.',
            409,
            { duplicate: true }
          )
        }

        const burstLockKey = `order_burst:${tenantId}:${tableNumber}:${Math.floor(nowMs / ORDER_DUPLICATE_WINDOW_MS)}`
        const burstInsert = await env.DB.prepare(
          `INSERT OR IGNORE INTO idempotency_locks
            (lock_key, tenant_id, scope, response_json, expires_at_ms, created_at)
           VALUES (?, ?, 'order_burst', NULL, ?, ?)`
        )
          .bind(burstLockKey, tenantId, nowMs + ORDER_DUPLICATE_WINDOW_MS, now)
          .run()

        if (!burstInsert.meta || Number(burstInsert.meta.changes) === 0) {
          return errorResponse(
            'Ya recibimos tu pedido recién. Esperá unos segundos antes de enviar otro.',
            409,
            { duplicate: true }
          )
        }

        const clubSessionToken =
          (typeof body.clubSessionToken === 'string' && body.clubSessionToken.trim()) ||
          request.headers.get('X-Club-Session')?.trim() ||
          ''

        const [countRow, existingTable, matchedMemberRow] = await Promise.all([
          env.DB.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE tenant_id = ?')
            .bind(tenantId)
            .first<{ cnt: number }>(),
          env.DB.prepare(
            'SELECT status FROM tables_state WHERE tenant_id = ? AND table_number = ?'
          )
            .bind(tenantId, tableNumber)
            .first<{ status: TableStatus }>(),
          clubSessionToken
            ? env.DB.prepare(
                `SELECT * FROM club_members
                 WHERE tenant_id = ? AND session_token = ? AND verified = 1
                 LIMIT 1`
              )
                .bind(tenantId, clubSessionToken)
                .first<ClubMemberRow>()
            : Promise.resolve(null),
        ])

        const nextNum = 101 + Number(countRow?.cnt ?? 0)
        // ID generado 100% en el servidor con prefijo del comercio (evita colisiones multi-tenant)
        const orderId = `ORD-${tenantId.slice(0, 3).toUpperCase()}-${nextNum}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`

        const customerName =
          typeof body.customerName === 'string' && body.customerName.trim().length > 0
            ? body.customerName.trim().slice(0, 80)
            : matchedMemberRow
              ? matchedMemberRow.name
              : null

        const nextTableStatus: TableStatus =
          existingTable?.status === 'calling_waiter' || existingTable?.status === 'requesting_bill'
            ? existingTable.status
            : 'occupied'

        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `Mesa ${tableNumber} envió un pedido (${priced.itemCount} ${priced.itemCount === 1 ? 'ítem' : 'ítems'})`

        const batchStatements: D1PreparedStatement[] = [
          env.DB.prepare(
            `INSERT INTO orders (id, tenant_id, table_number, items_json, total, status, customer_name, is_closed, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'new', ?, 0, ?, ?)`
          ).bind(
            orderId,
            tenantId,
            tableNumber,
            JSON.stringify(priced.items),
            priced.total,
            customerName,
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO tables_state (tenant_id, table_number, status, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(tenant_id, table_number) DO UPDATE SET
               status = excluded.status,
               updated_at = excluded.updated_at`
          ).bind(tenantId, tableNumber, nextTableStatus, now),
          env.DB.prepare(
            `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
             VALUES (?, ?, 'order', ?, ?, 0, ?)`
          ).bind(alertId, tenantId, tableNumber, alertMsg, now),
          env.DB.prepare(
            'DELETE FROM idempotency_locks WHERE tenant_id = ? AND expires_at_ms < ?'
          ).bind(tenantId, nowMs),
        ]

        let pointsEarned: number | undefined
        let updatedMember: ClubMember | undefined

        if (matchedMemberRow && priced.total > 0) {
          const arsPerPoint = Math.max(1, Math.round(tenant.loyaltyConfig.arsPerPoint))
          pointsEarned = priced.total >= arsPerPoint ? Math.floor(priced.total / arsPerPoint) : 0
          batchStatements.push(
            env.DB.prepare(
              `UPDATE club_members
               SET points = points + ?, visits = visits + 1, last_visit_at = ?
               WHERE id = ? AND tenant_id = ?`
            ).bind(pointsEarned, now, matchedMemberRow.id, tenantId)
          )
          updatedMember = mapClubMemberRow({
            ...matchedMemberRow,
            points: Number(matchedMemberRow.points) + pointsEarned,
            visits: Number(matchedMemberRow.visits) + 1,
            last_visit_at: now,
          })
        }

        await env.DB.batch(batchStatements)

        const order: Order = {
          id: orderId,
          tenantId,
          tableNumber,
          items: priced.items,
          total: priced.total,
          status: 'new',
          createdAt: now,
          updatedAt: now,
          customerName: customerName ?? undefined,
          ...(pointsEarned !== undefined ? { pointsEarned } : {}),
        }

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        const responseBody = {
          ok: true,
          order,
          ...(pointsEarned !== undefined ? { pointsEarned } : {}),
          ...(updatedMember ? { member: updatedMember } : {}),
          state,
        }

        if (idempotencyKey) {
          const idemLockKey = `order_idem:${tenantId}:${idempotencyKey}`
          await env.DB.prepare(
            `INSERT OR REPLACE INTO idempotency_locks
              (lock_key, tenant_id, scope, response_json, expires_at_ms, created_at)
             VALUES (?, ?, 'order_idem', ?, ?, ?)`
          )
            .bind(
              idemLockKey,
              tenantId,
              JSON.stringify({
                order,
                ...(pointsEarned !== undefined ? { pointsEarned } : {}),
                ...(updatedMember ? { member: updatedMember } : {}),
              }),
              nowMs + IDEMPOTENCY_TTL_MS,
              now
            )
            .run()
        }

        return jsonResponse(responseBody, 201)
      }

      // PATCH/POST/PUT /api/:tenantId/orders/:orderId/status
      // Admin: cualquier estado válido | Mozo (X-Waiter-Pin): únicamente marcar 'delivered' guardando handled_by_waiter
      if (
        resource === 'orders' &&
        segments.length === 5 &&
        segments[4] === 'status' &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
        const staffAuth = await resolveStaffAuth(request, env, tenant)
        if (!staffAuth.ok) return staffAuth.response

        const orderId = decodeURIComponent(segments[3])
        const body = await readJsonBody<{ status?: OrderStatus }>(request)
        if (!body?.status || !VALID_ORDER_STATUSES.has(body.status)) {
          return errorResponse('Estado de comanda inválido.')
        }

        if (staffAuth.role === 'waiter' && body.status !== 'delivered') {
          return jsonResponse(
            {
              ok: false,
              error: 'Los mozos solo tienen permiso para marcar pedidos como entregados.',
            },
            401
          )
        }

        const now = new Date().toISOString()
        const updateRes =
          staffAuth.role === 'waiter'
            ? await env.DB.prepare(
                `UPDATE orders
                 SET status = 'delivered', handled_by_waiter = ?, updated_at = ?
                 WHERE id = ? AND tenant_id = ?`
              )
                .bind(staffAuth.waiter.name, now, orderId, tenantId)
                .run()
            : await env.DB.prepare(
                'UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?'
              )
                .bind(body.status, now, orderId, tenantId)
                .run()

        if (!updateRes.meta || Number(updateRes.meta.changes) === 0) {
          return errorResponse('Comanda no encontrada en este comercio.', 404)
        }

        const state = await loadTenantState(env.DB, tenant, {
          includeClubMembers: staffAuth.role === 'admin',
        })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/salon/:tableNumber/call-waiter (Público, sin PIN)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'call-waiter' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenant)
        const tableNumber = parseTableNumber(segments[3], tenant.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${tenant.tableCount}.`
          )
        }

        const now = new Date().toISOString()
        const alertId = `alert_${crypto.randomUUID()}`
        const message = `Mesa ${tableNumber} está llamando al mozo`
        const createdAlert: LiveAlert = {
          id: alertId,
          tenantId,
          type: 'waiter',
          tableNumber,
          message,
          createdAt: now,
          acknowledged: false,
        }

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tables_state (tenant_id, table_number, status, waiter_called_at, updated_at)
             VALUES (?, ?, 'calling_waiter', ?, ?)
             ON CONFLICT(tenant_id, table_number) DO UPDATE SET
               status = 'calling_waiter',
               waiter_called_at = excluded.waiter_called_at,
               updated_at = excluded.updated_at`
          ).bind(tenantId, tableNumber, now, now),
          env.DB.prepare(
            `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
             VALUES (?, ?, 'waiter', ?, ?, 0, ?)`
          ).bind(alertId, tenantId, tableNumber, message, now),
        ])

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // POST /api/:tenantId/salon/:tableNumber/request-bill (Público, sin PIN)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'request-bill' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenant)
        const tableNumber = parseTableNumber(segments[3], tenant.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${tenant.tableCount}.`
          )
        }

        const body = await readJsonBody<{ paymentMethod?: PaymentMethod }>(request)
        const paymentMethod: PaymentMethod =
          body?.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
            ? body.paymentMethod
            : 'transferencia'

        const now = new Date().toISOString()
        const alertId = `alert_${crypto.randomUUID()}`
        const message = `Mesa ${tableNumber} pidió la cuenta (${PAYMENT_LABELS[paymentMethod]})`
        const createdAlert: LiveAlert = {
          id: alertId,
          tenantId,
          type: 'bill',
          tableNumber,
          message,
          createdAt: now,
          acknowledged: false,
        }

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, bill_requested_at, updated_at)
             VALUES (?, ?, 'requesting_bill', ?, ?, ?)
             ON CONFLICT(tenant_id, table_number) DO UPDATE SET
               status = 'requesting_bill',
               payment_method = excluded.payment_method,
               bill_requested_at = excluded.bill_requested_at,
               updated_at = excluded.updated_at`
          ).bind(tenantId, tableNumber, paymentMethod, now, now),
          env.DB.prepare(
            `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
             VALUES (?, ?, 'bill', ?, ?, 0, ?)`
          ).bind(alertId, tenantId, tableNumber, message, now),
        ])

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // PATCH/POST/PUT /api/:tenantId/tables/:tableNumber (100% Protegido con X-Admin-Pin)
      if (
        resource === 'tables' &&
        segments.length === 4 &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant)
        const tableNumber = parseTableNumber(segments[3], tenant.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${tenant.tableCount}.`
          )
        }

        const body = await readJsonBody<{
          action?: 'call_waiter' | 'request_bill' | 'mark_attended' | 'close_table'
          status?: TableStatus
          paymentMethod?: PaymentMethod
        }>(request)

        if (!body) {
          return errorResponse('Cuerpo de solicitud inválido.')
        }

        const action =
          body.action ??
          (body.status === 'calling_waiter'
            ? 'call_waiter'
            : body.status === 'requesting_bill'
              ? 'request_bill'
              : body.status === 'free'
                ? 'close_table'
                : 'mark_attended')

        const now = new Date().toISOString()
        let createdAlert: LiveAlert | undefined

        if (action === 'call_waiter') {
          const alertId = `alert_${crypto.randomUUID()}`
          const message = `Mesa ${tableNumber} está llamando al mozo`
          createdAlert = {
            id: alertId,
            tenantId,
            type: 'waiter',
            tableNumber,
            message,
            createdAt: now,
            acknowledged: false,
          }

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO tables_state (tenant_id, table_number, status, waiter_called_at, updated_at)
               VALUES (?, ?, 'calling_waiter', ?, ?)
               ON CONFLICT(tenant_id, table_number) DO UPDATE SET
                 status = 'calling_waiter',
                 waiter_called_at = excluded.waiter_called_at,
                 updated_at = excluded.updated_at`
            ).bind(tenantId, tableNumber, now, now),
            env.DB.prepare(
              `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
               VALUES (?, ?, 'waiter', ?, ?, 0, ?)`
            ).bind(alertId, tenantId, tableNumber, message, now),
          ])
        } else if (action === 'request_bill') {
          const paymentMethod: PaymentMethod =
            body.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
              ? body.paymentMethod
              : 'transferencia'
          const alertId = `alert_${crypto.randomUUID()}`
          const message = `Mesa ${tableNumber} pidió la cuenta (${PAYMENT_LABELS[paymentMethod]})`
          createdAlert = {
            id: alertId,
            tenantId,
            type: 'bill',
            tableNumber,
            message,
            createdAt: now,
            acknowledged: false,
          }

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, bill_requested_at, updated_at)
               VALUES (?, ?, 'requesting_bill', ?, ?, ?)
               ON CONFLICT(tenant_id, table_number) DO UPDATE SET
                 status = 'requesting_bill',
                 payment_method = excluded.payment_method,
                 bill_requested_at = excluded.bill_requested_at,
                 updated_at = excluded.updated_at`
            ).bind(tenantId, tableNumber, paymentMethod, now, now),
            env.DB.prepare(
              `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
               VALUES (?, ?, 'bill', ?, ?, 0, ?)`
            ).bind(alertId, tenantId, tableNumber, message, now),
          ])
        } else if (action === 'mark_attended') {
          const openRow = await env.DB.prepare(
            'SELECT COUNT(*) AS cnt FROM orders WHERE tenant_id = ? AND table_number = ? AND is_closed = 0'
          )
            .bind(tenantId, tableNumber)
            .first<{ cnt: number }>()
          const nextStatus: TableStatus = Number(openRow?.cnt ?? 0) > 0 ? 'occupied' : 'free'

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO tables_state (tenant_id, table_number, status, waiter_called_at, updated_at)
               VALUES (?, ?, ?, NULL, ?)
               ON CONFLICT(tenant_id, table_number) DO UPDATE SET
                 status = excluded.status,
                 waiter_called_at = NULL,
                 updated_at = excluded.updated_at`
            ).bind(tenantId, tableNumber, nextStatus, now),
            env.DB.prepare(
              'UPDATE live_alerts SET acknowledged = 1 WHERE tenant_id = ? AND table_number = ?'
            ).bind(tenantId, tableNumber),
          ])
        } else if (action === 'close_table') {
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE orders
               SET status = 'delivered', is_closed = 1, updated_at = ?
               WHERE tenant_id = ? AND table_number = ? AND is_closed = 0`
            ).bind(now, tenantId, tableNumber),
            env.DB.prepare(
              `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, waiter_called_at, bill_requested_at, updated_at)
               VALUES (?, ?, 'free', NULL, NULL, NULL, ?)
               ON CONFLICT(tenant_id, table_number) DO UPDATE SET
                 status = 'free',
                 payment_method = NULL,
                 waiter_called_at = NULL,
                 bill_requested_at = NULL,
                 updated_at = excluded.updated_at`
            ).bind(tenantId, tableNumber, now),
            env.DB.prepare(
              'UPDATE live_alerts SET acknowledged = 1 WHERE tenant_id = ? AND table_number = ?'
            ).bind(tenantId, tableNumber),
          ])
        } else {
          return errorResponse('Acción de mesa no soportada.')
        }

        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: true })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // POST /api/:tenantId/club/send-code (Rate limit 3 cada 10 min por email/IP + invalida códigos previos)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'send-code' &&
        request.method === 'POST'
      ) {
        const body = await readJsonBody<{
          name?: string
          email?: string
          whatsapp?: string
        }>(request)

        const cleanName = (body?.name ?? '').trim().slice(0, 80)
        const normalizedEmail = (body?.email ?? '').trim().toLowerCase().slice(0, 120)
        const cleanWhatsapp = (body?.whatsapp ?? '').trim().slice(0, 40)

        if (cleanName.length < 2) {
          return jsonResponse(
            { ok: false, sent: false, error: 'Ingresá tu nombre (mínimo 2 caracteres).' },
            400
          )
        }
        if (!EMAIL_REGEX.test(normalizedEmail)) {
          return jsonResponse(
            { ok: false, sent: false, error: 'Ingresá un correo electrónico válido.' },
            400
          )
        }

        const nowMs = Date.now()
        const emailLimitKey = `otp_email:${tenantId}:${normalizedEmail}`
        const ipLimitKey = `otp_ip:${tenantId}:${clientIp}`

        const [emailLimit, ipLimit] = await Promise.all([
          checkSlidingWindowLimit(
            env.DB,
            tenantId,
            emailLimitKey,
            OTP_SEND_MAX_PER_WINDOW,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
          checkSlidingWindowLimit(
            env.DB,
            tenantId,
            ipLimitKey,
            OTP_SEND_MAX_PER_WINDOW,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
        ])

        if (!emailLimit.allowed || !ipLimit.allowed) {
          const retryAfter = Math.max(emailLimit.retryAfterSeconds, ipLimit.retryAfterSeconds)
          const mins = Math.max(1, Math.ceil(retryAfter / 60))
          return jsonResponse(
            {
              ok: false,
              sent: false,
              retryAfterSeconds: retryAfter,
              error: `Límite de envíos alcanzado (máx. ${OTP_SEND_MAX_PER_WINDOW} códigos cada 10 minutos). Probá en ${mins} ${mins === 1 ? 'minuto' : 'minutos'}.`,
            },
            429,
            { 'Retry-After': String(retryAfter) }
          )
        }

        const code = generateSixDigitOtp()
        const now = new Date(nowMs).toISOString()
        const expiresAt = new Date(nowMs + OTP_EXPIRY_MINUTES * 60_000).toISOString()
        const otpId = `otp_${crypto.randomUUID()}`

        // Invalidar códigos previos activos del mismo email/comercio, emitir el nuevo y registrar rate limit
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE otp_codes
             SET consumed = 1
             WHERE tenant_id = ? AND lower(email) = ? AND consumed = 0`
          ).bind(tenantId, normalizedEmail),
          env.DB.prepare(
            `INSERT INTO otp_codes
              (id, tenant_id, email, name, whatsapp, code, expires_at, consumed, failed_attempts, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
          ).bind(
            otpId,
            tenantId,
            normalizedEmail,
            cleanName,
            cleanWhatsapp || null,
            code,
            expiresAt,
            now
          ),
          buildSlidingWindowUpsert(
            env.DB,
            tenantId,
            emailLimitKey,
            'otp_send_email',
            emailLimit.currentRow,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
          buildSlidingWindowUpsert(
            env.DB,
            tenantId,
            ipLimitKey,
            'otp_send_ip',
            ipLimit.currentRow,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
        ])

        const emailHtml = buildOtpEmailHtml(tenant, cleanName, code)
        const appsScriptUrl =
          typeof env.APPS_SCRIPT_MAIL_URL === 'string' ? env.APPS_SCRIPT_MAIL_URL.trim() : ''
        const runtimeEnv = env as WorkerEnv
        const appsScriptSecret =
          typeof runtimeEnv.APPS_SCRIPT_MAIL_SECRET === 'string'
            ? runtimeEnv.APPS_SCRIPT_MAIL_SECRET.trim()
            : ''

        if (appsScriptUrl && appsScriptSecret) {
          try {
            const scriptRes = await fetch(appsScriptUrl, {
              method: 'POST',
              redirect: 'follow',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                secret: appsScriptSecret,
                to: normalizedEmail,
                subject: `Tu código de acceso · ${tenant.name}`,
                html: emailHtml,
                senderName: `${tenant.name} · Club`,
              }),
            })

            let scriptPayload: { ok?: boolean; error?: string } | null = null
            try {
              scriptPayload = (await scriptRes.json()) as { ok?: boolean; error?: string }
            } catch {
              // Ignorar cuerpo no-JSON
            }

            if (scriptRes.ok && scriptPayload?.ok === true) {
              console.log(
                JSON.stringify({
                  event: 'apps_script_otp_sent',
                  tenantId,
                })
              )
              return jsonResponse({
                ok: true,
                sent: true,
                expiresInMinutes: OTP_EXPIRY_MINUTES,
              })
            }

            console.log(
              JSON.stringify({
                event: 'apps_script_fallback',
                status: scriptRes.status,
                reason: String(scriptPayload?.error ?? `http_${scriptRes.status}`).slice(0, 160),
              })
            )
          } catch (scriptErr) {
            console.log(
              JSON.stringify({
                event: 'apps_script_fallback',
                status: 0,
                reason: scriptErr instanceof Error ? scriptErr.message : String(scriptErr),
              })
            )
          }
        }

        const resendKey = typeof env.RESEND_API_KEY === 'string' ? env.RESEND_API_KEY.trim() : ''

        if (resendKey) {
          try {
            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: `${tenant.name} <onboarding@resend.dev>`,
                to: [normalizedEmail],
                subject: `Tu código de acceso a ${tenant.club.name}: ${code}`,
                html: emailHtml,
              }),
            })

            if (resendRes.ok) {
              console.log(
                JSON.stringify({
                  event: 'resend_otp_sent',
                  tenantId,
                })
              )
              return jsonResponse({
                ok: true,
                sent: true,
                expiresInMinutes: OTP_EXPIRY_MINUTES,
              })
            }

            let reason = `http_${resendRes.status}`
            try {
              const errPayload = (await resendRes.json()) as { name?: string; message?: string }
              if (errPayload?.name || errPayload?.message) {
                reason = `${errPayload.name ?? 'resend_error'}: ${String(errPayload.message ?? '').slice(0, 160)}`
              }
            } catch {
              // Ignorar cuerpo no-JSON
            }

            console.log(
              JSON.stringify({
                event: 'resend_fallback',
                status: resendRes.status,
                reason,
              })
            )

            return jsonResponse({
              ok: true,
              sent: false,
              demoCode: code,
              expiresInMinutes: OTP_EXPIRY_MINUTES,
              fallbackReason: 'sandbox_recipient',
            })
          } catch (fetchErr) {
            console.log(
              JSON.stringify({
                event: 'resend_fallback',
                status: 0,
                reason: fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
              })
            )
            return jsonResponse({
              ok: true,
              sent: false,
              demoCode: code,
              expiresInMinutes: OTP_EXPIRY_MINUTES,
              fallbackReason: 'sandbox_recipient',
            })
          }
        }

        console.log(
          JSON.stringify({
            event: 'otp_demo_fallback',
            tenantId,
            reason: appsScriptUrl && !appsScriptSecret ? 'missing_apps_script_secret' : 'no_mail_provider',
          })
        )
        return jsonResponse({
          ok: true,
          sent: false,
          demoCode: code,
          expiresInMinutes: OTP_EXPIRY_MINUTES,
          fallbackReason: 'no_api_key',
        })
      }

      // POST /api/:tenantId/club/verify-code (Máx 5 intentos fallidos por código + bono welcomeBonusPoints)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'verify-code' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenant)
        const body = await readJsonBody<{ email?: string; code?: string }>(request)
        const normalizedEmail = (body?.email ?? '').trim().toLowerCase()
        const cleanCode = (body?.code ?? '').replace(/\D/g, '').trim()

        if (!EMAIL_REGEX.test(normalizedEmail) || cleanCode.length !== 6) {
          return errorResponse('Ingresá tu email y el código de 6 dígitos.')
        }

        const otpRow = await env.DB.prepare(
          `SELECT * FROM otp_codes
           WHERE tenant_id = ? AND lower(email) = ? AND consumed = 0
           ORDER BY created_at DESC
           LIMIT 1`
        )
          .bind(tenantId, normalizedEmail)
          .first<OtpCodeRow>()

        if (!otpRow) {
          return errorResponse('No hay un código activo para este email. Solicitá uno nuevo.')
        }

        if (new Date(otpRow.expires_at).getTime() < Date.now()) {
          await env.DB.prepare(
            'UPDATE otp_codes SET consumed = 1 WHERE id = ? AND tenant_id = ?'
          )
            .bind(otpRow.id, tenantId)
            .run()
          return errorResponse('El código venció. Pedí un código nuevo para continuar.')
        }

        const currentFailures = Number(otpRow.failed_attempts ?? 0)
        if (currentFailures >= OTP_MAX_VERIFY_ATTEMPTS) {
          await env.DB.prepare(
            'UPDATE otp_codes SET consumed = 1 WHERE id = ? AND tenant_id = ?'
          )
            .bind(otpRow.id, tenantId)
            .run()
          return errorResponse(
            `Superaste el máximo de ${OTP_MAX_VERIFY_ATTEMPTS} intentos para este código. Solicitá uno nuevo.`,
            429,
            { attemptsRemaining: 0 }
          )
        }

        const codeMatches = await timingSafeEqualString(cleanCode, otpRow.code)
        if (!codeMatches) {
          const nextFailures = currentFailures + 1
          const exhausted = nextFailures >= OTP_MAX_VERIFY_ATTEMPTS
          await env.DB.prepare(
            `UPDATE otp_codes
             SET failed_attempts = failed_attempts + 1,
                 consumed = CASE WHEN failed_attempts + 1 >= ? THEN 1 ELSE consumed END
             WHERE id = ? AND tenant_id = ? AND consumed = 0`
          )
            .bind(OTP_MAX_VERIFY_ATTEMPTS, otpRow.id, tenantId)
            .run()

          if (exhausted) {
            return errorResponse(
              `Superaste el máximo de ${OTP_MAX_VERIFY_ATTEMPTS} intentos. El código fue invalidado; solicitá uno nuevo.`,
              429,
              { attemptsRemaining: 0 }
            )
          }

          const remaining = OTP_MAX_VERIFY_ATTEMPTS - nextFailures
          return errorResponse(
            `Código incorrecto. Te ${remaining === 1 ? 'queda' : 'quedan'} ${remaining} ${remaining === 1 ? 'intento' : 'intentos'}.`,
            400,
            { attemptsRemaining: remaining }
          )
        }

        // Consumo atómico del OTP para impedir reutilización concurrente
        const consumeRes = await env.DB.prepare(
          `UPDATE otp_codes
           SET consumed = 1
           WHERE id = ? AND tenant_id = ? AND consumed = 0 AND failed_attempts < ?`
        )
          .bind(otpRow.id, tenantId, OTP_MAX_VERIFY_ATTEMPTS)
          .run()

        if (!consumeRes.meta || Number(consumeRes.meta.changes) === 0) {
          return errorResponse('El código ya fue utilizado o invalidado. Solicitá uno nuevo.')
        }

        const now = new Date().toISOString()
        const sessionToken = crypto.randomUUID()

        const existingMember = await env.DB.prepare(
          `SELECT * FROM club_members
           WHERE tenant_id = ? AND lower(email) = ?
           LIMIT 1`
        )
          .bind(tenantId, normalizedEmail)
          .first<ClubMemberRow>()

        const memberId = existingMember?.id ?? `mem_${crypto.randomUUID().slice(0, 12)}`
        const finalName = otpRow.name.trim() || existingMember?.name || 'Socio'
        const finalWhatsapp =
          (otpRow.whatsapp && otpRow.whatsapp.trim()) || existingMember?.whatsapp || ''
        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `${finalName} verificó su cuenta en ${tenant.club.name}`

        const statements: D1PreparedStatement[] = [
          env.DB.prepare(
            `UPDATE otp_codes
             SET consumed = 1
             WHERE tenant_id = ? AND lower(email) = ? AND consumed = 0`
          ).bind(tenantId, normalizedEmail),
        ]

        if (existingMember) {
          statements.push(
            env.DB.prepare(
              `UPDATE club_members
               SET name = ?, whatsapp = ?, email = ?, verified = 1, session_token = ?, last_visit_at = ?
               WHERE id = ? AND tenant_id = ?`
            ).bind(finalName, finalWhatsapp, normalizedEmail, sessionToken, now, memberId, tenantId)
          )
        } else {
          const favoriteItem = tenant.menu[0]?.name ?? 'Flat White'
          const welcomePoints = Math.max(0, Math.round(tenant.loyaltyConfig.welcomeBonusPoints))
          statements.push(
            env.DB.prepare(
              `INSERT INTO club_members
                (id, tenant_id, name, whatsapp, email, session_token, verified, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, 0, ?, ?)`
            ).bind(
              memberId,
              tenantId,
              finalName,
              finalWhatsapp,
              normalizedEmail,
              sessionToken,
              welcomePoints,
              tenant.club.welcomeCouponCode,
              favoriteItem,
              now,
              now
            )
          )
        }

        statements.push(
          env.DB.prepare(
            `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
             VALUES (?, ?, 'club', NULL, ?, 0, ?)`
          ).bind(alertId, tenantId, alertMsg, now)
        )

        await env.DB.batch(statements)

        const refreshedRow = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<ClubMemberRow>()

        if (!refreshedRow) {
          return errorResponse('No se pudo cargar el perfil del socio.', 500)
        }

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        return jsonResponse({
          ok: true,
          sessionToken,
          member: mapClubMemberRow(refreshedRow),
          state,
        })
      }

      // GET /api/:tenantId/club/me (Autenticado vía X-Club-Session, estrictamente aislado por tenant_id)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'me' &&
        request.method === 'GET'
      ) {
        const sessionToken = request.headers.get('X-Club-Session')?.trim() ?? ''
        if (!sessionToken) {
          return jsonResponse({ ok: false, error: 'Sesión expirada' }, 401)
        }

        const memberRow = await env.DB.prepare(
          `SELECT * FROM club_members
           WHERE tenant_id = ? AND session_token = ? AND verified = 1
           LIMIT 1`
        )
          .bind(tenantId, sessionToken)
          .first<ClubMemberRow>()

        if (!memberRow) {
          return jsonResponse({ ok: false, error: 'Sesión expirada' }, 401)
        }

        return jsonResponse({
          ok: true,
          member: mapClubMemberRow(memberRow),
        })
      }

      // POST /api/:tenantId/club/redeem (Canje atómico con bloqueo anti-doble toque + $0 sin suma de puntos)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'redeem' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenant)
        const body = await readJsonBody<{
          sessionToken?: string
          rewardId?: string
          tableNumber?: unknown
          idempotencyKey?: unknown
        }>(request)

        const sessionToken =
          (typeof body?.sessionToken === 'string' && body.sessionToken.trim()) ||
          request.headers.get('X-Club-Session')?.trim() ||
          ''

        if (!sessionToken) {
          return jsonResponse({ ok: false, error: 'Sesión expirada' }, 401)
        }

        const memberRow = await env.DB.prepare(
          `SELECT * FROM club_members
           WHERE tenant_id = ? AND session_token = ? AND verified = 1
           LIMIT 1`
        )
          .bind(tenantId, sessionToken)
          .first<ClubMemberRow>()

        if (!memberRow) {
          return jsonResponse({ ok: false, error: 'Sesión expirada' }, 401)
        }

        const rewardId = typeof body?.rewardId === 'string' ? body.rewardId.trim() : ''
        const reward = tenant.loyaltyConfig.rewards.find((r) => r.id === rewardId)
        if (!reward || !Number.isInteger(reward.pointsCost) || reward.pointsCost <= 0) {
          return errorResponse('Premio no encontrado en este comercio.')
        }

        const tableNumber = parseTableNumber(body?.tableNumber, tenant.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${tenant.tableCount}.`
          )
        }

        if (Number(memberRow.points) < reward.pointsCost) {
          return errorResponse('Te faltan puntos para canjear este premio.')
        }

        const nowMs = Date.now()
        const now = new Date(nowMs).toISOString()
        const idempotencyKey =
          sanitizeIdempotencyKey(request.headers.get('X-Idempotency-Key')) ??
          sanitizeIdempotencyKey(body?.idempotencyKey)

        // 1. Replay idempotente si el cliente reintentó el mismo canje
        if (idempotencyKey) {
          const idemKey = `redeem_idem:${tenantId}:${memberRow.id}:${idempotencyKey}`
          const existingIdem = await env.DB.prepare(
            `SELECT * FROM idempotency_locks
             WHERE lock_key = ? AND tenant_id = ? AND expires_at_ms > ?
             LIMIT 1`
          )
            .bind(idemKey, tenantId, nowMs)
            .first<IdempotencyLockRow>()

          if (existingIdem?.response_json) {
            try {
              const cached = JSON.parse(existingIdem.response_json) as Record<string, unknown>
              return jsonResponse({ ...cached, ok: true, idempotentReplay: true }, 200)
            } catch {
              // Continuar si el caché no tiene JSON válido
            }
          }
        }

        // 2. Bloqueo atómico en SQLite contra doble toque simultáneo (ventana de 5 segundos)
        const recentRedeemCutoff = new Date(nowMs - REDEEM_DUPLICATE_WINDOW_MS).toISOString()
        const recentRedeemOrder = await env.DB.prepare(
          `SELECT id FROM orders
           WHERE tenant_id = ? AND table_number = ? AND total = 0 AND customer_name = ? AND created_at >= ?
           ORDER BY created_at DESC
           LIMIT 1`
        )
          .bind(tenantId, tableNumber, memberRow.name, recentRedeemCutoff)
          .first<{ id: string }>()

        if (recentRedeemOrder) {
          return errorResponse(
            'Tu canje ya está en proceso. Esperá unos segundos antes de canjear de nuevo.',
            409,
            { duplicate: true }
          )
        }

        const burstLockKey = `redeem_burst:${tenantId}:${memberRow.id}:${reward.id}:${Math.floor(nowMs / REDEEM_DUPLICATE_WINDOW_MS)}`
        const burstLock = await env.DB.prepare(
          `INSERT OR IGNORE INTO idempotency_locks
            (lock_key, tenant_id, scope, response_json, expires_at_ms, created_at)
           VALUES (?, ?, 'redeem_burst', NULL, ?, ?)`
        )
          .bind(burstLockKey, tenantId, nowMs + REDEEM_DUPLICATE_WINDOW_MS, now)
          .run()

        if (!burstLock.meta || Number(burstLock.meta.changes) === 0) {
          return errorResponse(
            'Tu canje ya está en proceso. Esperá unos segundos antes de canjear de nuevo.',
            409,
            { duplicate: true }
          )
        }

        // 3. Descuento atómico con guarda `points >= pointsCost` y sin sumar puntos ni visitas
        const deductRes = await env.DB.prepare(
          `UPDATE club_members
           SET points = points - ?, last_visit_at = ?
           WHERE id = ? AND tenant_id = ? AND points >= ?`
        )
          .bind(reward.pointsCost, now, memberRow.id, tenantId, reward.pointsCost)
          .run()

        if (!deductRes.meta || Number(deductRes.meta.changes) === 0) {
          await env.DB.prepare(
            'DELETE FROM idempotency_locks WHERE lock_key = ? AND tenant_id = ?'
          )
            .bind(burstLockKey, tenantId)
            .run()
          return errorResponse('Te faltan puntos para canjear este premio.')
        }

        const orderId = `CANJE-${tenantId.slice(0, 3).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`
        const contactInfo = memberRow.email || memberRow.whatsapp || 'Socio verificado'
        const rewardItem: CartItem = {
          cartKey: `reward::${reward.id}::${crypto.randomUUID().slice(0, 6)}`,
          menuItemId: reward.id,
          name: `🎁 CANJE CLUB: ${reward.title} — Socio: ${memberRow.name}`,
          unitPrice: 0,
          quantity: 1,
          image: tenant.logoUrl,
          options: [],
          notes: `Canje de ${reward.pointsCost} pts (${contactInfo})`,
        }
        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `Mesa ${tableNumber} · 🎁 CANJE CLUB: ${reward.title} — ${memberRow.name}`

        try {
          const existingTable = await env.DB.prepare(
            'SELECT status FROM tables_state WHERE tenant_id = ? AND table_number = ?'
          )
            .bind(tenantId, tableNumber)
            .first<{ status: TableStatus }>()

          const nextTableStatus: TableStatus =
            !existingTable || existingTable.status === 'free' ? 'occupied' : existingTable.status

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO orders (id, tenant_id, table_number, items_json, total, status, customer_name, is_closed, created_at, updated_at)
               VALUES (?, ?, ?, ?, 0, 'new', ?, 0, ?, ?)`
            ).bind(
              orderId,
              tenantId,
              tableNumber,
              JSON.stringify([rewardItem]),
              memberRow.name,
              now,
              now
            ),
            env.DB.prepare(
              `INSERT INTO tables_state (tenant_id, table_number, status, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(tenant_id, table_number) DO UPDATE SET
                 status = excluded.status,
                 updated_at = excluded.updated_at`
            ).bind(tenantId, tableNumber, nextTableStatus, now),
            env.DB.prepare(
              `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
               VALUES (?, ?, 'order', ?, ?, 0, ?)`
            ).bind(alertId, tenantId, tableNumber, alertMsg, now),
            env.DB.prepare(
              'DELETE FROM idempotency_locks WHERE tenant_id = ? AND expires_at_ms < ?'
            ).bind(tenantId, nowMs),
          ])
        } catch (batchErr) {
          // Reembolso compensatorio si falla la creación de la comanda en D1
          await env.DB.batch([
            env.DB.prepare(
              'UPDATE club_members SET points = points + ? WHERE id = ? AND tenant_id = ?'
            ).bind(reward.pointsCost, memberRow.id, tenantId),
            env.DB.prepare(
              'DELETE FROM idempotency_locks WHERE lock_key = ? AND tenant_id = ?'
            ).bind(burstLockKey, tenantId),
          ])
          throw batchErr
        }

        const updatedMemberRow = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberRow.id, tenantId)
          .first<ClubMemberRow>()

        const order: Order = {
          id: orderId,
          tenantId,
          tableNumber,
          items: [rewardItem],
          total: 0,
          status: 'new',
          createdAt: now,
          updatedAt: now,
          customerName: memberRow.name,
          isRewardRedemption: true,
        }

        const memberResult = updatedMemberRow
          ? mapClubMemberRow(updatedMemberRow)
          : mapClubMemberRow({
              ...memberRow,
              points: Number(memberRow.points) - reward.pointsCost,
              last_visit_at: now,
            })

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })

        if (idempotencyKey) {
          const idemKey = `redeem_idem:${tenantId}:${memberRow.id}:${idempotencyKey}`
          await env.DB.prepare(
            `INSERT OR REPLACE INTO idempotency_locks
              (lock_key, tenant_id, scope, response_json, expires_at_ms, created_at)
             VALUES (?, ?, 'redeem_idem', ?, ?, ?)`
          )
            .bind(
              idemKey,
              tenantId,
              JSON.stringify({ order, member: memberResult }),
              nowMs + IDEMPOTENCY_TTL_MS,
              now
            )
            .run()
        }

        return jsonResponse(
          {
            ok: true,
            order,
            member: memberResult,
            state,
          },
          201
        )
      }

      // GET /api/:tenantId/club/members (Protegido con X-Admin-Pin)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'members' &&
        request.method === 'GET'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant)
        const membersRes = await env.DB.prepare(
          'SELECT * FROM club_members WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200'
        )
          .bind(tenantId)
          .all<ClubMemberRow>()

        const members = (membersRes.results ?? []).map(mapClubMemberRow)
        return jsonResponse({ ok: true, members })
      }

      // POST /api/:tenantId/club/members/:memberId/points (Protegido con X-Admin-Pin)
      if (
        resource === 'club' &&
        segments.length === 6 &&
        segments[3] === 'members' &&
        segments[5] === 'points' &&
        request.method === 'POST'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant)
        const memberId = decodeURIComponent(segments[4])
        const body = await readJsonBody<{ pointsDelta?: unknown; reason?: string }>(request)
        if (typeof body?.pointsDelta !== 'number' || !Number.isInteger(body.pointsDelta) || body.pointsDelta === 0) {
          return errorResponse('Indicá una cantidad entera válida de puntos para ajustar.')
        }

        const delta = Math.max(-500, Math.min(500, body.pointsDelta))

        const existing = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<ClubMemberRow>()

        if (!existing) {
          return errorResponse('Socio no encontrado en este comercio.', 404)
        }

        const now = new Date().toISOString()
        const nextPoints = Math.max(0, Number(existing.points) + delta)
        const visitsIncrement = delta > 0 ? 1 : 0

        await env.DB.prepare(
          `UPDATE club_members
           SET points = ?, visits = visits + ?, last_visit_at = ?
           WHERE id = ? AND tenant_id = ?`
        )
          .bind(nextPoints, visitsIncrement, now, memberId, tenantId)
          .run()

        const updatedRow = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<ClubMemberRow>()

        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: true })
        return jsonResponse({
          ok: true,
          member: updatedRow ? mapClubMemberRow(updatedRow) : undefined,
          state,
        })
      }

      // POST /api/:tenantId/club (endpoint legacy compatible; add_points protegido con X-Admin-Pin)
      if (resource === 'club' && segments.length === 3 && request.method === 'POST') {
        await ensureTenantInitialized(env.DB, tenant)
        const body = await readJsonBody<{
          action?: 'register' | 'add_points'
          name?: string
          whatsapp?: string
          memberId?: string
          pointsDelta?: unknown
        }>(request)

        if (!body) {
          return errorResponse('Datos de Club inválidos.')
        }

        const now = new Date().toISOString()

        if (body.action === 'add_points' && body.memberId) {
          const authErr = await requireAdminAuth(request, env, tenant)
          if (authErr) return authErr

          if (
            typeof body.pointsDelta !== 'number' ||
            !Number.isInteger(body.pointsDelta) ||
            body.pointsDelta <= 0
          ) {
            return errorResponse('Indicá una cantidad positiva entera de puntos.')
          }
          const delta = Math.min(500, body.pointsDelta)
          const upd = await env.DB.prepare(
            `UPDATE club_members
             SET points = points + ?, visits = visits + 1, last_visit_at = ?
             WHERE id = ? AND tenant_id = ?`
          )
            .bind(delta, now, body.memberId, tenantId)
            .run()

          if (!upd.meta || Number(upd.meta.changes) === 0) {
            return errorResponse('Socio no encontrado en este comercio.', 404)
          }

          const state = await loadTenantState(env.DB, tenant, { includeClubMembers: true })
          return jsonResponse({ ok: true, state })
        }

        const cleanName = (body.name ?? '').trim().slice(0, 80)
        const cleanWa = (body.whatsapp ?? '').trim().slice(0, 40)
        const waDigits = cleanWa.replace(/\D/g, '')

        if (cleanName.length < 2 || waDigits.length < 8) {
          return errorResponse('Ingresá un nombre y número de WhatsApp válidos.')
        }

        const existingRows = await env.DB.prepare(
          'SELECT * FROM club_members WHERE tenant_id = ?'
        )
          .bind(tenantId)
          .all<ClubMemberRow>()

        const existing = (existingRows.results ?? []).find(
          (m) => m.whatsapp.replace(/\D/g, '') === waDigits
        )

        const isAdmin = await hasValidAdminHeader(request, env, tenant)
        if (existing) {
          const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
          return jsonResponse({ member: mapClubMemberRow(existing), state })
        }

        const memberId = `mem_${tenantId.slice(0, 3)}_${crypto.randomUUID().slice(0, 10)}`
        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `${cleanName} se sumó a ${tenant.club.name}`
        const favoriteItem = tenant.menu[0]?.name ?? 'Flat White'
        const welcomePoints = Math.max(0, Math.round(tenant.loyaltyConfig.welcomeBonusPoints))

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO club_members
              (id, tenant_id, name, whatsapp, verified, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
             VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?, 0, ?, ?)`
          ).bind(
            memberId,
            tenantId,
            cleanName,
            cleanWa,
            welcomePoints,
            tenant.club.welcomeCouponCode,
            favoriteItem,
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
             VALUES (?, ?, 'club', NULL, ?, 0, ?)`
          ).bind(alertId, tenantId, alertMsg, now),
        ])

        const createdRow = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<ClubMemberRow>()

        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: isAdmin })
        return jsonResponse(
          { member: createdRow ? mapClubMemberRow(createdRow) : undefined, state },
          201
        )
      }

      // POST /api/:tenantId/alerts/ack (Admin con X-Admin-Pin o Mozo activo con X-Waiter-Pin)
      if (
        resource === 'alerts' &&
        segments.length === 4 &&
        segments[3] === 'ack' &&
        request.method === 'POST'
      ) {
        const staffAuth = await resolveStaffAuth(request, env, tenant)
        if (!staffAuth.ok) return staffAuth.response

        const body = await readJsonBody<{ tableNumber?: unknown; alertId?: unknown }>(request)
        const waiterName = staffAuth.role === 'waiter' ? staffAuth.waiter.name : null
        const tableNumber =
          body?.tableNumber !== undefined
            ? parseTableNumber(body.tableNumber, tenant.tableCount)
            : null
        const alertId =
          typeof body?.alertId === 'string' && body.alertId.trim().length > 0
            ? body.alertId.trim()
            : null
        const now = new Date().toISOString()

        if (tableNumber !== null) {
          const [tableRow, openRow] = await Promise.all([
            env.DB.prepare(
              'SELECT status FROM tables_state WHERE tenant_id = ? AND table_number = ? LIMIT 1'
            )
              .bind(tenantId, tableNumber)
              .first<{ status: TableStatus }>(),
            env.DB.prepare(
              'SELECT COUNT(*) AS cnt FROM orders WHERE tenant_id = ? AND table_number = ? AND is_closed = 0'
            )
              .bind(tenantId, tableNumber)
              .first<{ cnt: number }>(),
          ])

          const statements: D1PreparedStatement[] = [
            env.DB.prepare(
              `UPDATE live_alerts
               SET acknowledged = 1,
                   handled_by_waiter = COALESCE(?, handled_by_waiter)
               WHERE tenant_id = ? AND table_number = ? AND acknowledged = 0`
            ).bind(waiterName, tenantId, tableNumber),
          ]

          // Si la mesa estaba llamando al mozo, vuelve automáticamente a occupied/free al atenderla.
          // Si pedía la cuenta, mantiene requesting_bill para que Caja cobre y cierre la mesa.
          if (tableRow?.status === 'calling_waiter') {
            const nextStatus: TableStatus = Number(openRow?.cnt ?? 0) > 0 ? 'occupied' : 'free'
            statements.push(
              env.DB.prepare(
                `UPDATE tables_state
                 SET status = ?, waiter_called_at = NULL, updated_at = ?
                 WHERE tenant_id = ? AND table_number = ?`
              ).bind(nextStatus, now, tenantId, tableNumber)
            )
          }

          await env.DB.batch(statements)
        } else if (alertId) {
          await env.DB.prepare(
            `UPDATE live_alerts
             SET acknowledged = 1,
                 handled_by_waiter = COALESCE(?, handled_by_waiter)
             WHERE id = ? AND tenant_id = ?`
          )
            .bind(waiterName, alertId, tenantId)
            .run()
        } else {
          await env.DB.prepare(
            `UPDATE live_alerts
             SET acknowledged = 1,
                 handled_by_waiter = COALESCE(?, handled_by_waiter)
             WHERE tenant_id = ? AND acknowledged = 0`
          )
            .bind(waiterName, tenantId)
            .run()
        }

        const state = await loadTenantState(env.DB, tenant, {
          includeClubMembers: staffAuth.role === 'admin',
        })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/reset (Protegido con X-Admin-Pin)
      if (resource === 'reset' && segments.length === 3 && request.method === 'POST') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await seedTenantDemo(env.DB, tenant)
        const state = await loadTenantState(env.DB, tenant, { includeClubMembers: true })
        return jsonResponse({ ok: true, state })
      }

      return errorResponse('Endpoint no encontrado', 404)
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'api_error',
          method: request.method,
          path: url.pathname,
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        })
      )
      return errorResponse('Error interno procesando la operación en D1', 500)
    }
  },
} satisfies ExportedHandler<Env>
