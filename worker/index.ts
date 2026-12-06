import { getTenantExact } from '../src/config/tenants'
import {
  collectAnonymousTenantMetrics,
  generateRealAiDiagnosis,
  validateAndNormalizeDiagnosisJson,
} from './aiDiagnose'
import { resolveTenantDefaultAdminPassword } from './tenantSecrets'
import type {
  AIBusinessDiagnosis,
  AIDiagnosisMetrics,
  CartItem,
  ClubCampaignRecipientResult,
  ClubMember,
  ClubReward,
  CustomizationGroup,
  GeoCoords,
  ItemBadge,
  LiveAlert,
  LoyaltyConfig,
  MenuCategoryId,
  MenuItem,
  Order,
  OrderStatus,
  PaymentMethod,
  SelectedOption,
  TableState,
  TableStatus,
  TenantConfig,
  TenantPublicSettings,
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
  payment_method: PaymentMethod | null
  is_closed: number
  created_at: string
  updated_at: string
}

interface MenuItemRow {
  id: string
  tenant_id: string
  category: string
  name: string
  description: string
  price: number
  image_url: string
  in_stock: number
  sort_order: number
  customization_groups_json: string | null
  badges_json: string | null
  tags_json: string | null
  popular_score: number
  prep_minutes: number
  updated_at: string
}

interface TenantSettingsRow {
  tenant_id: string
  admin_password_hash: string
  admin_salt: string
  require_geofence: number
  table_count?: number | null
  ars_per_point?: number | null
  welcome_bonus_points?: number | null
  rewards_json?: string | null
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
    'Content-Type, Authorization, X-Club-Session, X-Idempotency-Key',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

const VALID_ORDER_STATUSES = new Set<OrderStatus>(['new', 'preparing', 'ready', 'delivered'])
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['efectivo', 'transferencia', 'tarjeta'])
const VALID_MENU_CATEGORIES = new Set<MenuCategoryId>(['cafeteria', 'jugos', 'dulce', 'salado'])
const VALID_ITEM_BADGES = new Set<ItemBadge>(['Recomendado', 'Sin TACC', 'Veggie'])
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const WAITER_PIN_REGEX = /^\d{4}$/
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(webp|jpeg|jpg|png|avif);base64,[A-Za-z0-9+/=\s]+$/i

// Reglas de seguridad, criptografía y rate limiting
const PBKDF2_ITERATIONS = 100_000
const PBKDF2_HASH_BYTES = 32
const AUTH_TOKEN_TTL_SECONDS = 12 * 3600 // 12 horas (43200 s)
const DEFAULT_AUTH_HMAC_SECRET = 'bohemia-saas-hmac-fallback-v1'
const EARTH_RADIUS_METERS = 6_371_000
const MAX_MENU_IMAGE_LENGTH = 180_000

const OTP_EXPIRY_MINUTES = 10
const OTP_SEND_WINDOW_MS = 10 * 60_000
const OTP_SEND_MAX_PER_EMAIL = 3
const OTP_SEND_MAX_PER_IP = 15
const OTP_MAX_VERIFY_ATTEMPTS = 5

const ADMIN_LOGIN_WINDOW_MS = 15 * 60_000
const ADMIN_LOGIN_MAX_FAILURES = 5
const ADMIN_LOGIN_LOCKOUT_MS = 15 * 60_000

const WAITER_PIN_WINDOW_MS = 15 * 60_000
const WAITER_PIN_MAX_FAILURES = 5
const WAITER_PIN_LOCKOUT_MS = 15 * 60_000

const ORDER_DUPLICATE_WINDOW_MS = 3_000
const REDEEM_DUPLICATE_WINDOW_MS = 5_000
const IDEMPOTENCY_TTL_MS = 5 * 60_000

const MAX_ORDER_ITEMS = 40
const MAX_ITEM_QUANTITY = 25

const MIN_TABLE_COUNT = 1
const MAX_TABLE_COUNT = 60
const MIN_ARS_PER_POINT = 100
const MAX_ARS_PER_POINT = 100_000
const MIN_WELCOME_BONUS_POINTS = 0
const MAX_WELCOME_BONUS_POINTS = 1_000
const MAX_LOYALTY_REWARDS = 20
const MAX_REWARD_POINTS_COST = 100_000
const CAMPAIGN_INACTIVE_DAYS = 30
const CAMPAIGN_MAX_RECIPIENTS = 40

const AI_DIAGNOSE_WINDOW_MS = 60 * 60_000
const AI_DIAGNOSE_MAX_PER_HOUR = 10
const AI_DIAGNOSE_CACHE_TTL_MS = 6 * 60 * 60_000

interface AiDiagnosisCacheRow {
  tenant_id: string
  diagnosis_json: string
  metrics_json: string
  provider: 'gemini' | 'groq'
  model: string
  generated_at: string
}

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

function unauthorizedAdminResponse(
  message = 'Sesión de administrador requerida o expirada.'
): Response {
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
  APPS_SCRIPT_MAIL_URL?: string
  APPS_SCRIPT_MAIL_SECRET?: string
  RESEND_API_KEY?: string
  TENANT_ADMIN_PINS_JSON?: string
  AUTH_HMAC_SECRET?: string
  TENANT_ADMIN_PASSWORDS_JSON?: string
  ALLOW_OTP_DEMO_FALLBACK?: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
  GROQ_API_KEY?: string
}

interface AdminTokenPayload {
  sub: 'admin'
  tenantId: string
  role: 'admin'
  iat: number
  exp: number
  pwdVer: string
}

interface WaiterTokenPayload {
  sub: string
  tenantId: string
  role: 'waiter'
  waiterName: string
  iat: number
  exp: number
}

function getHmacSecret(env: WorkerEnv): string {
  const configured = typeof env.AUTH_HMAC_SECRET === 'string' ? env.AUTH_HMAC_SECRET.trim() : ''
  return configured.length > 0 ? configured : DEFAULT_AUTH_HMAC_SECRET
}

function generateHexSalt(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null
  const padLen = (4 - (input.length % 4)) % 4
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

async function hashPasswordPbkdf2(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_HASH_BYTES * 8
  )
  return Array.from(new Uint8Array(derived), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function verifyPasswordPbkdf2(
  providedPassword: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!providedPassword || !saltHex || !expectedHashHex) return false
  const computed = await hashPasswordPbkdf2(providedPassword, saltHex)
  return timingSafeEqualString(computed, expectedHashHex)
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

async function signAuthToken(
  payload: AdminTokenPayload | WaiterTokenPayload,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder()
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)))
  const key = await importHmacKey(secret)
  const signatureBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64))
  const sigB64 = bytesToBase64Url(new Uint8Array(signatureBuffer))
  return `${payloadB64}.${sigB64}`
}

async function verifyAndDecodeAuthToken(
  token: string,
  secret: string
): Promise<Record<string, unknown> | null> {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const [payloadB64, sigB64] = parts
  const sigBytes = base64UrlToBytes(sigB64)
  if (!sigBytes || sigBytes.length !== 32) return null

  const key = await importHmacKey(secret)
  const sigCopy = new Uint8Array(sigBytes)
  const validSig = await crypto.subtle.verify(
    'HMAC',
    key,
    sigCopy,
    new TextEncoder().encode(payloadB64)
  )
  if (!validSig) return null

  const payloadBytes = base64UrlToBytes(payloadB64)
  if (!payloadBytes) return null

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(payloadBytes))
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    const exp = record.exp
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return null
    if (exp <= Math.floor(Date.now() / 1000)) return null
    return record
  } catch {
    return null
  }
}

async function issueAdminToken(
  tenantId: string,
  adminPasswordHash: string,
  env: WorkerEnv
): Promise<{ token: string; expiresAt: string }> {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + AUTH_TOKEN_TTL_SECONDS
  const payload: AdminTokenPayload = {
    sub: 'admin',
    tenantId,
    role: 'admin',
    iat,
    exp,
    pwdVer: adminPasswordHash.slice(0, 12),
  }
  const token = await signAuthToken(payload, getHmacSecret(env))
  return { token, expiresAt: new Date(exp * 1000).toISOString() }
}

async function issueWaiterToken(
  tenantId: string,
  waiter: WaiterSummary,
  env: WorkerEnv
): Promise<{ token: string; expiresAt: string }> {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + AUTH_TOKEN_TTL_SECONDS
  const payload: WaiterTokenPayload = {
    sub: waiter.id,
    tenantId,
    role: 'waiter',
    waiterName: waiter.name,
    iat,
    exp,
  }
  const token = await signAuthToken(payload, getHmacSecret(env))
  return { token, expiresAt: new Date(exp * 1000).toISOString() }
}

function extractBearerToken(request: Request): string | null {
  const raw = request.headers.get('Authorization')?.trim()
  if (!raw) return null
  const match = /^Bearer\s+(.+)$/i.exec(raw)
  return match && match[1].trim().length > 0 ? match[1].trim() : null
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const a =
    sinLat * sinLat +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLng * sinLng
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  return EARTH_RADIUS_METERS * c
}

function parseGeoCoords(raw: unknown): GeoCoords | null {
  if (!raw || typeof raw !== 'object') return null
  const candidate = raw as { lat?: unknown; lng?: unknown; accuracy?: unknown }
  if (
    typeof candidate.lat !== 'number' ||
    typeof candidate.lng !== 'number' ||
    !Number.isFinite(candidate.lat) ||
    !Number.isFinite(candidate.lng) ||
    candidate.lat < -90 ||
    candidate.lat > 90 ||
    candidate.lng < -180 ||
    candidate.lng > 180
  ) {
    return null
  }
  const accuracy =
    typeof candidate.accuracy === 'number' &&
    Number.isFinite(candidate.accuracy) &&
    candidate.accuracy >= 0
      ? candidate.accuracy
      : undefined
  return { lat: candidate.lat, lng: candidate.lng, ...(accuracy !== undefined ? { accuracy } : {}) }
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function mapMenuItemRow(row: MenuItemRow): MenuItem {
  const customizationGroups = parseJsonArray<CustomizationGroup>(row.customization_groups_json)
  const badges = parseJsonArray<ItemBadge>(row.badges_json).filter((b) =>
    VALID_ITEM_BADGES.has(b)
  )
  const tags = parseJsonArray<string>(row.tags_json).filter((t) => typeof t === 'string')
  const category: MenuCategoryId = VALID_MENU_CATEGORIES.has(row.category as MenuCategoryId)
    ? (row.category as MenuCategoryId)
    : 'cafeteria'
  return {
    id: row.id,
    name: row.name,
    category,
    price: Number(row.price),
    description: row.description ?? '',
    image: row.image_url ?? '',
    badges,
    popularScore: Number(row.popular_score ?? 75),
    prepMinutes: Number(row.prep_minutes ?? 5),
    ...(customizationGroups.length > 0 ? { customizationGroups } : {}),
    tags,
    inStock: Number(row.in_stock) === 1,
    sortOrder: Number(row.sort_order ?? 0),
  }
}

function clampInteger(
  raw: number | null | undefined,
  min: number,
  max: number,
  fallback: number
): number {
  if (raw === null || raw === undefined) return fallback
  const num = Number(raw)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.round(num)))
}

function parseRewardsJson(
  raw: string | null | undefined,
  fallbackRewards: ClubReward[]
): ClubReward[] {
  if (typeof raw !== 'string') return fallbackRewards
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return fallbackRewards
    const cleaned: ClubReward[] = []
    for (const item of parsed.slice(0, MAX_LOYALTY_REWARDS)) {
      if (!item || typeof item !== 'object') continue
      const candidate = item as Partial<ClubReward>
      const id = typeof candidate.id === 'string' ? candidate.id.trim().slice(0, 64) : ''
      const title = typeof candidate.title === 'string' ? candidate.title.trim().slice(0, 80) : ''
      const cost =
        typeof candidate.pointsCost === 'number' && Number.isFinite(candidate.pointsCost)
          ? Math.round(candidate.pointsCost)
          : Number.NaN
      const description =
        typeof candidate.description === 'string' ? candidate.description.trim().slice(0, 200) : ''
      if (
        id.length > 0 &&
        title.length >= 2 &&
        Number.isInteger(cost) &&
        cost >= 1 &&
        cost <= MAX_REWARD_POINTS_COST
      ) {
        cleaned.push({ id, title, pointsCost: cost, description })
      }
    }
    return cleaned
  } catch {
    return fallbackRewards
  }
}

function parseTenantPublicSettings(
  row: TenantSettingsRow,
  tenant: TenantConfig
): TenantPublicSettings {
  const tableCount = clampInteger(
    row.table_count,
    MIN_TABLE_COUNT,
    MAX_TABLE_COUNT,
    clampInteger(tenant.tableCount, MIN_TABLE_COUNT, MAX_TABLE_COUNT, 10)
  )
  const arsPerPoint = clampInteger(
    row.ars_per_point,
    MIN_ARS_PER_POINT,
    MAX_ARS_PER_POINT,
    clampInteger(tenant.loyaltyConfig.arsPerPoint, MIN_ARS_PER_POINT, MAX_ARS_PER_POINT, 1000)
  )
  const welcomeBonusPoints = clampInteger(
    row.welcome_bonus_points,
    MIN_WELCOME_BONUS_POINTS,
    MAX_WELCOME_BONUS_POINTS,
    clampInteger(
      tenant.loyaltyConfig.welcomeBonusPoints,
      MIN_WELCOME_BONUS_POINTS,
      MAX_WELCOME_BONUS_POINTS,
      15
    )
  )
  const rewards = parseRewardsJson(row.rewards_json, tenant.loyaltyConfig.rewards)

  return {
    requireGeofence: Number(row.require_geofence) === 1,
    location: tenant.location,
    tableCount,
    loyaltyConfig: {
      arsPerPoint,
      welcomeBonusPoints,
      rewards,
    },
    updatedAt: row.updated_at,
  }
}

function validateLoyaltyConfigPayload(
  raw: unknown
): { ok: true; value: LoyaltyConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'loyaltyConfig debe ser un objeto válido.' }
  }
  const candidate = raw as {
    arsPerPoint?: unknown
    welcomeBonusPoints?: unknown
    rewards?: unknown
  }

  if (
    typeof candidate.arsPerPoint !== 'number' ||
    !Number.isInteger(candidate.arsPerPoint) ||
    candidate.arsPerPoint < MIN_ARS_PER_POINT ||
    candidate.arsPerPoint > MAX_ARS_PER_POINT
  ) {
    return {
      ok: false,
      error: `arsPerPoint debe ser un entero entre ${MIN_ARS_PER_POINT} y ${MAX_ARS_PER_POINT}.`,
    }
  }

  if (
    typeof candidate.welcomeBonusPoints !== 'number' ||
    !Number.isInteger(candidate.welcomeBonusPoints) ||
    candidate.welcomeBonusPoints < MIN_WELCOME_BONUS_POINTS ||
    candidate.welcomeBonusPoints > MAX_WELCOME_BONUS_POINTS
  ) {
    return {
      ok: false,
      error: `welcomeBonusPoints debe ser un entero entre ${MIN_WELCOME_BONUS_POINTS} y ${MAX_WELCOME_BONUS_POINTS}.`,
    }
  }

  if (!Array.isArray(candidate.rewards) || candidate.rewards.length > MAX_LOYALTY_REWARDS) {
    return {
      ok: false,
      error: `rewards debe ser una lista de entre 0 y ${MAX_LOYALTY_REWARDS} premios.`,
    }
  }

  const seenIds = new Set<string>()
  const cleanedRewards: ClubReward[] = []

  for (const rawReward of candidate.rewards) {
    if (!rawReward || typeof rawReward !== 'object' || Array.isArray(rawReward)) {
      return { ok: false, error: 'Cada premio debe tener un formato válido.' }
    }
    const r = rawReward as {
      id?: unknown
      title?: unknown
      pointsCost?: unknown
      description?: unknown
    }

    const rawTitle = typeof r.title === 'string' ? r.title.trim() : ''
    if (rawTitle.length < 2 || rawTitle.length > 80) {
      return {
        ok: false,
        error: 'Cada premio requiere un título de entre 2 y 80 caracteres.',
      }
    }

    if (
      typeof r.pointsCost !== 'number' ||
      !Number.isInteger(r.pointsCost) ||
      r.pointsCost < 1 ||
      r.pointsCost > MAX_REWARD_POINTS_COST
    ) {
      return {
        ok: false,
        error: `El costo en puntos de "${rawTitle}" debe ser un entero entre 1 y ${MAX_REWARD_POINTS_COST}.`,
      }
    }

    if (r.description !== undefined && r.description !== null && typeof r.description !== 'string') {
      return {
        ok: false,
        error: `La descripción de "${rawTitle}" debe ser texto.`,
      }
    }
    const rawDesc = typeof r.description === 'string' ? r.description.trim() : ''
    if (rawDesc.length > 200) {
      return {
        ok: false,
        error: `La descripción de "${rawTitle}" no puede superar los 200 caracteres.`,
      }
    }

    let id =
      typeof r.id === 'string' && r.id.trim().length > 0
        ? r.id.trim().slice(0, 64)
        : `rew_${crypto.randomUUID().slice(0, 8)}`
    if (seenIds.has(id)) {
      id = `rew_${crypto.randomUUID().slice(0, 8)}`
    }
    seenIds.add(id)

    cleanedRewards.push({
      id,
      title: rawTitle,
      pointsCost: r.pointsCost,
      description: rawDesc,
    })
  }

  return {
    ok: true,
    value: {
      arsPerPoint: candidate.arsPerPoint,
      welcomeBonusPoints: candidate.welcomeBonusPoints,
      rewards: cleanedRewards,
    },
  }
}

async function ensureTenantTables(
  db: D1Database,
  tenantId: string,
  tableCount: number
): Promise<void> {
  const safeCount = clampInteger(tableCount, MIN_TABLE_COUNT, MAX_TABLE_COUNT, 10)
  const now = new Date().toISOString()
  const statements: D1PreparedStatement[] = []
  for (let tableNum = 1; tableNum <= safeCount; tableNum++) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO tables_state
            (tenant_id, table_number, status, payment_method, waiter_called_at, bill_requested_at, updated_at)
           VALUES (?, ?, 'free', NULL, NULL, NULL, ?)`
        )
        .bind(tenantId, tableNum, now)
    )
  }
  if (statements.length > 0) {
    await db.batch(statements)
  }
}

async function ensureTenantCatalogAndSettings(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv
): Promise<TenantSettingsRow> {
  const [menuCountRes, settingsRes] = await db.batch([
    db.prepare('SELECT COUNT(*) AS cnt FROM menu_items WHERE tenant_id = ?').bind(tenant.id),
    db.prepare('SELECT * FROM tenant_settings WHERE tenant_id = ? LIMIT 1').bind(tenant.id),
  ])

  const menuCountRow = (menuCountRes?.results?.[0] as { cnt?: number } | undefined) ?? undefined
  const menuCount = Number(menuCountRow?.cnt ?? 0)
  let settingsRow = (settingsRes?.results?.[0] as TenantSettingsRow | undefined) ?? undefined
  const now = new Date().toISOString()

  const seedStatements: D1PreparedStatement[] = []

  if (menuCount === 0 && tenant.menu.length > 0) {
    tenant.menu.forEach((item, idx) => {
      seedStatements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO menu_items
              (id, tenant_id, category, name, description, price, image_url, in_stock, sort_order,
               customization_groups_json, badges_json, tags_json, popular_score, prep_minutes, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            item.id,
            tenant.id,
            item.category,
            item.name,
            item.description ?? '',
            Math.round(item.price),
            item.image ?? '',
            idx * 10,
            item.customizationGroups && item.customizationGroups.length > 0
              ? JSON.stringify(item.customizationGroups)
              : null,
            JSON.stringify(item.badges ?? []),
            JSON.stringify(item.tags ?? []),
            Math.round(item.popularScore ?? 75),
            Math.round(item.prepMinutes ?? 5),
            now
          )
      )
    })
  }

  let needsReloadSettings = false
  const defaultRewardsJson = JSON.stringify(tenant.loyaltyConfig.rewards)

  if (!settingsRow) {
    const defaultPwd =
      resolveTenantDefaultAdminPassword(
        tenant.id,
        typeof env.TENANT_ADMIN_PASSWORDS_JSON === 'string'
          ? env.TENANT_ADMIN_PASSWORDS_JSON
          : undefined
      ) ?? `${tenant.id}2026`
    const salt = generateHexSalt(16)
    const hash = await hashPasswordPbkdf2(defaultPwd, salt)
    seedStatements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO tenant_settings
            (tenant_id, admin_password_hash, admin_salt, require_geofence, table_count, ars_per_point, welcome_bonus_points, rewards_json, updated_at)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`
        )
        .bind(
          tenant.id,
          hash,
          salt,
          tenant.tableCount,
          tenant.loyaltyConfig.arsPerPoint,
          tenant.loyaltyConfig.welcomeBonusPoints,
          defaultRewardsJson,
          now
        )
    )
    needsReloadSettings = true
  } else if (settingsRow.rewards_json === null || settingsRow.rewards_json === undefined) {
    seedStatements.push(
      db
        .prepare(
          `UPDATE tenant_settings
           SET table_count = ?, ars_per_point = ?, welcome_bonus_points = ?, rewards_json = ?, updated_at = ?
           WHERE tenant_id = ? AND rewards_json IS NULL`
        )
        .bind(
          tenant.tableCount,
          tenant.loyaltyConfig.arsPerPoint,
          tenant.loyaltyConfig.welcomeBonusPoints,
          defaultRewardsJson,
          now,
          tenant.id
        )
    )
    needsReloadSettings = true
  }

  if (seedStatements.length > 0) {
    await db.batch(seedStatements)
  }

  if (needsReloadSettings || !settingsRow) {
    const freshRow = await db
      .prepare('SELECT * FROM tenant_settings WHERE tenant_id = ? LIMIT 1')
      .bind(tenant.id)
      .first<TenantSettingsRow>()
    if (!freshRow) {
      throw new Error(`No se pudo inicializar tenant_settings para ${tenant.id}`)
    }
    settingsRow = freshRow
  }

  return settingsRow
}

async function loadTenantMenuItems(db: D1Database, tenantId: string): Promise<MenuItem[]> {
  const res = await db
    .prepare('SELECT * FROM menu_items WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
    .bind(tenantId)
    .all<MenuItemRow>()
  return (res.results ?? []).map(mapMenuItemRow)
}

function validateMenuImageUrl(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'La imagen debe ser una URL o Data URL válida.' }
  }
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: true, value: '' }
  if (trimmed.length > MAX_MENU_IMAGE_LENGTH) {
    return {
      ok: false,
      error: `La imagen excede el tamaño máximo permitido (${MAX_MENU_IMAGE_LENGTH} caracteres).`,
    }
  }
  if (
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/brands/') ||
    /^https?:\/\/\S+$/i.test(trimmed) ||
    SAFE_DATA_IMAGE_REGEX.test(trimmed)
  ) {
    return { ok: true, value: trimmed }
  }
  return {
    ok: false,
    error: 'URL de imagen inválida. Permitidos: /images/..., https://..., http://... o WebP/JPG/PNG en base64.',
  }
}

function sanitizeCustomizationGroups(
  raw: unknown
): { ok: true; value: CustomizationGroup[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: [] }
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'customizationGroups debe ser una lista.' }
  }
  const cleaned: CustomizationGroup[] = []
  for (const rawGroup of raw.slice(0, 12)) {
    if (!rawGroup || typeof rawGroup !== 'object') {
      return { ok: false, error: 'Grupo de personalización inválido.' }
    }
    const g = rawGroup as Partial<CustomizationGroup>
    const id = typeof g.id === 'string' ? g.id.trim().slice(0, 48) : ''
    const label = typeof g.label === 'string' ? g.label.trim().slice(0, 80) : ''
    if (!id || !label || !Array.isArray(g.options) || g.options.length === 0) {
      return { ok: false, error: 'Cada grupo de personalización requiere id, label y al menos una opción.' }
    }
    const opts: CustomizationGroup['options'] = []
    for (const rawOpt of g.options.slice(0, 20)) {
      if (!rawOpt || typeof rawOpt !== 'object') {
        return { ok: false, error: 'Opción de personalización inválida.' }
      }
      const optId = typeof rawOpt.id === 'string' ? rawOpt.id.trim().slice(0, 48) : ''
      const optLabel = typeof rawOpt.label === 'string' ? rawOpt.label.trim().slice(0, 80) : ''
      const delta = typeof rawOpt.priceDelta === 'number' ? Math.round(rawOpt.priceDelta) : Number.NaN
      if (!optId || !optLabel || !Number.isInteger(delta) || delta < 0 || delta > 1_000_000) {
        return { ok: false, error: `Opción inválida en el grupo "${label}".` }
      }
      opts.push({ id: optId, label: optLabel, priceDelta: delta })
    }
    cleaned.push({ id, label, required: Boolean(g.required), options: opts })
  }
  return { ok: true, value: cleaned }
}

function sanitizeBadges(raw: unknown): ItemBadge[] {
  if (!Array.isArray(raw)) return []
  const set = new Set<ItemBadge>()
  for (const item of raw) {
    if (typeof item === 'string' && VALID_ITEM_BADGES.has(item as ItemBadge)) {
      set.add(item as ItemBadge)
    }
  }
  return Array.from(set)
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const set = new Set<string>()
  for (const item of raw.slice(0, 24)) {
    if (typeof item === 'string') {
      const clean = item.trim().toLowerCase().slice(0, 40)
      if (clean) set.add(clean)
    }
  }
  return Array.from(set)
}

async function checkAdminLoginLockout(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const rateKey = `admin_login:${tenantId}:${clientIp}`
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

async function recordAdminLoginFailure(
  db: D1Database,
  tenantId: string,
  clientIp: string,
  nowMs: number
): Promise<{ locked: boolean; retryAfterSeconds: number; attemptsRemaining: number }> {
  const rateKey = `admin_login:${tenantId}:${clientIp}`
  const nowIso = new Date(nowMs).toISOString()

  const row = await db
    .prepare('SELECT * FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ? LIMIT 1')
    .bind(rateKey, tenantId)
    .first<RateLimitRow>()

  const withinWindow =
    row &&
    Number(row.blocked_until_ms) <= nowMs &&
    nowMs - Number(row.window_start_ms) < ADMIN_LOGIN_WINDOW_MS

  const nextHits = withinWindow ? Number(row.hits) + 1 : 1
  const nextWindowStart = withinWindow ? Number(row.window_start_ms) : nowMs
  const locked = nextHits >= ADMIN_LOGIN_MAX_FAILURES
  const blockedUntil = locked ? nowMs + ADMIN_LOGIN_LOCKOUT_MS : 0

  await db
    .prepare(
      `INSERT INTO security_rate_limits
        (rate_key, tenant_id, scope, hits, window_start_ms, blocked_until_ms, updated_at)
       VALUES (?, ?, 'admin_login', ?, ?, ?, ?)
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
    retryAfterSeconds: locked ? Math.ceil(ADMIN_LOGIN_LOCKOUT_MS / 1000) : 0,
    attemptsRemaining: Math.max(0, ADMIN_LOGIN_MAX_FAILURES - nextHits),
  }
}

async function clearAdminLoginFailures(
  db: D1Database,
  tenantId: string,
  clientIp: string
): Promise<void> {
  const rateKey = `admin_login:${tenantId}:${clientIp}`
  await db
    .prepare('DELETE FROM security_rate_limits WHERE rate_key = ? AND tenant_id = ?')
    .bind(rateKey, tenantId)
    .run()
}

async function hasValidAdminToken(
  request: Request,
  env: WorkerEnv,
  tenant: TenantConfig,
  preloadedSettings?: TenantSettingsRow
): Promise<boolean> {
  const token = extractBearerToken(request)
  if (!token) return false

  const payload = await verifyAndDecodeAuthToken(token, getHmacSecret(env))
  if (
    !payload ||
    payload.role !== 'admin' ||
    payload.sub !== 'admin' ||
    payload.tenantId !== tenant.id ||
    typeof payload.pwdVer !== 'string'
  ) {
    return false
  }

  const settings = preloadedSettings ?? (await ensureTenantCatalogAndSettings(env.DB, tenant, env))
  return timingSafeEqualString(payload.pwdVer, settings.admin_password_hash.slice(0, 12))
}

async function requireAdminAuth(
  request: Request,
  env: WorkerEnv,
  tenant: TenantConfig
): Promise<Response | null> {
  const valid = await hasValidAdminToken(request, env, tenant)
  if (!valid) {
    return unauthorizedAdminResponse()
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
  env: WorkerEnv,
  tenant: TenantConfig
): Promise<StaffAuthResult> {
  const token = extractBearerToken(request)
  if (!token) {
    return { ok: false, response: unauthorizedAdminResponse('Token de autorización requerido.') }
  }

  const payload = await verifyAndDecodeAuthToken(token, getHmacSecret(env))
  if (!payload || payload.tenantId !== tenant.id) {
    return { ok: false, response: unauthorizedAdminResponse('Sesión inválida o expirada.') }
  }

  if (payload.role === 'admin' && payload.sub === 'admin' && typeof payload.pwdVer === 'string') {
    const settings = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
    const pwdMatches = await timingSafeEqualString(
      payload.pwdVer,
      settings.admin_password_hash.slice(0, 12)
    )
    if (!pwdMatches) {
      return {
        ok: false,
        response: unauthorizedAdminResponse('Tu sesión venció por cambio de contraseña.'),
      }
    }
    return { ok: true, role: 'admin' }
  }

  if (payload.role === 'waiter' && typeof payload.sub === 'string' && payload.sub.length > 0) {
    const row = await env.DB.prepare(
      `SELECT id, name FROM waiters
       WHERE id = ? AND tenant_id = ? AND active = 1
       LIMIT 1`
    )
      .bind(payload.sub, tenant.id)
      .first<{ id: string; name: string }>()

    if (!row) {
      return {
        ok: false,
        response: unauthorizedAdminResponse('Sesión de mozo inválida o cuenta desactivada.'),
      }
    }
    return { ok: true, role: 'waiter', waiter: { id: row.id, name: row.name } }
  }

  return { ok: false, response: unauthorizedAdminResponse('Sesión inválida o sin permisos.') }
}

async function enforceGeofenceIfRequired(
  request: Request,
  env: WorkerEnv,
  tenant: TenantConfig,
  settingsRow: TenantSettingsRow,
  rawGeo: unknown
): Promise<Response | null> {
  if (Number(settingsRow.require_geofence) !== 1) return null

  const isAdmin = await hasValidAdminToken(request, env, tenant, settingsRow)
  if (isAdmin) return null

  const geo = parseGeoCoords(rawGeo)
  if (!geo) {
    return jsonResponse(
      {
        ok: false,
        code: 'OUT_OF_GEOFENCE',
        reason: 'missing_gps',
        radiusMeters: tenant.location.radiusMeters,
        error: 'Activá el GPS para confirmar que estás en el local.',
      },
      403
    )
  }

  const distance = haversineMeters(geo.lat, geo.lng, tenant.location.lat, tenant.location.lng)
  if (distance > tenant.location.radiusMeters) {
    const roundedDistance = Math.round(distance)
    return jsonResponse(
      {
        ok: false,
        code: 'OUT_OF_GEOFENCE',
        reason: 'outside_radius',
        distanceMeters: roundedDistance,
        radiusMeters: tenant.location.radiusMeters,
        error: `Estás fuera del radio del local (${roundedDistance} m). Solo podés enviar pedidos o llamar al mozo estando en ${tenant.name}.`,
      },
      403
    )
  }

  return null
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
 * exclusivamente los productos cargados desde D1 (`menu_items`) y sus `customizationGroups`.
 * Rechaza productos sin stock o inexistentes con code='OUT_OF_STOCK' y outOfStockItemIds,
 * cantidades inválidas, precios manipulados y montos <= $0.
 */
function resolveAndPriceOrderItems(
  catalogMenu: MenuItem[],
  rawItems: unknown
):
  | { ok: true; items: CartItem[]; total: number; itemCount: number }
  | { ok: false; error: string; code?: 'OUT_OF_STOCK'; outOfStockItemIds?: string[] } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'El pedido debe incluir al menos un producto.' }
  }
  if (rawItems.length > MAX_ORDER_ITEMS) {
    return { ok: false, error: `Máximo ${MAX_ORDER_ITEMS} ítems por pedido.` }
  }

  const menuById = new Map(catalogMenu.map((item) => [item.id, item]))
  const outOfStockSet = new Set<string>()

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Formato de producto inválido en el pedido.' }
    }
    const candidate = raw as Partial<CartItem>
    const menuItemId = typeof candidate.menuItemId === 'string' ? candidate.menuItemId.trim() : ''
    const menuItem = menuById.get(menuItemId)
    if (!menuItem || menuItem.inStock === false) {
      outOfStockSet.add(menuItemId || 'desconocido')
    }
  }

  if (outOfStockSet.size > 0) {
    return {
      ok: false,
      code: 'OUT_OF_STOCK',
      outOfStockItemIds: Array.from(outOfStockSet),
      error: 'Uno o más productos están sin stock por hoy.',
    }
  }

  const verifiedItems: CartItem[] = []

  for (const raw of rawItems) {
    const candidate = raw as Partial<CartItem> & { quantity?: unknown; unitPrice?: unknown }

    const menuItemId = typeof candidate.menuItemId === 'string' ? candidate.menuItemId.trim() : ''
    const menuItem = menuById.get(menuItemId)!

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

    if (!Number.isSafeInteger(serverUnitPrice) || serverUnitPrice < 0) {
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

interface TransactionalEmailInput {
  to: string
  subject: string
  html: string
  senderName?: string
  resendSubject?: string
}

type TransactionalEmailResult =
  | { ok: true; provider: 'apps_script' | 'resend' }
  | { ok: false; provider: 'apps_script' | 'resend' | 'none'; reason: string; status?: number }

function personalizeCampaignTemplate(
  template: string,
  tenant: TenantConfig,
  member: ClubMember
): string {
  const firstName = member.name.trim().split(/\s+/)[0] || member.name.trim() || 'Socio'
  return template
    .replace(/\{\{\s*nombre\s*\}\}/gi, firstName)
    .replace(/\{\{\s*puntos\s*\}\}/gi, String(member.points))
    .replace(/\{\{\s*local\s*\}\}/gi, tenant.name)
}

function buildCampaignEmailHtml(
  tenant: TenantConfig,
  member: ClubMember,
  personalizedSubject: string,
  personalizedMessage: string
): string {
  const safeSubject = escapeHtml(personalizedSubject)
  const safeBrand = escapeHtml(tenant.name)
  const safeClub = escapeHtml(tenant.club.name)
  const safeAddress = escapeHtml(`${tenant.address} · ${tenant.city}`)
  const safeHours = escapeHtml(tenant.hours)
  const safeMemberName = escapeHtml(member.name)

  const paragraphs = personalizedMessage
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .map((block) => {
      const escapedLines = escapeHtml(block).replace(/\r?\n/g, '<br />')
      return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#2B241E;">${escapedLines}</p>`
    })
    .join('\n          ')

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${safeSubject}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background-color:#FAF7F2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#2B241E;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E8DFD3;">
      <tr>
        <td style="background-color:#1C4A3B;padding:28px 24px;text-align:center;">
          <p style="margin:0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#E5C17B;font-weight:700;">
            ${safeBrand} · ${safeClub}
          </p>
          <h1 style="margin:8px 0 0;font-size:21px;line-height:1.3;color:#FAF7F2;font-weight:700;">
            ${safeSubject}
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 24px;">
          ${paragraphs}
          <div style="margin:22px 0 0;background-color:#FAF7F2;border:1px solid #E8DFD3;border-radius:12px;padding:16px;text-align:center;">
            <p style="margin:0 0 4px;font-size:12px;color:#6E6257;text-transform:uppercase;letter-spacing:1px;font-weight:600;">
              Tu saldo actual · ${safeMemberName}
            </p>
            <p style="margin:0;font-size:24px;font-weight:800;color:#1C4A3B;">
              ${member.points} puntos disponibles
            </p>
          </div>
        </td>
      </tr>
      <tr>
        <td style="background-color:#F4EEE4;padding:16px 24px;text-align:center;border-top:1px solid #E8DFD3;">
          <p style="margin:0 0 4px;font-size:12px;color:#6E6257;font-weight:600;">
            ${safeBrand} · ${safeAddress}
          </p>
          <p style="margin:0;font-size:11px;color:#8B7E72;">
            ${safeHours}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function getMailProviderConfig(env: WorkerEnv): {
  appsScriptUrl: string
  appsScriptSecret: string
  resendKey: string
  hasAppsScript: boolean
  hasResend: boolean
  hasAnyProvider: boolean
} {
  const appsScriptUrl =
    typeof env.APPS_SCRIPT_MAIL_URL === 'string' ? env.APPS_SCRIPT_MAIL_URL.trim() : ''
  const appsScriptSecret =
    typeof env.APPS_SCRIPT_MAIL_SECRET === 'string' ? env.APPS_SCRIPT_MAIL_SECRET.trim() : ''
  const resendKey = typeof env.RESEND_API_KEY === 'string' ? env.RESEND_API_KEY.trim() : ''
  const hasAppsScript = Boolean(appsScriptUrl && appsScriptSecret)
  const hasResend = Boolean(resendKey)
  return {
    appsScriptUrl,
    appsScriptSecret,
    resendKey,
    hasAppsScript,
    hasResend,
    hasAnyProvider: hasAppsScript || hasResend,
  }
}

async function sendTransactionalEmail(
  env: WorkerEnv,
  tenant: TenantConfig,
  input: TransactionalEmailInput
): Promise<TransactionalEmailResult> {
  const cfg = getMailProviderConfig(env)
  const senderName = input.senderName ?? `${tenant.name} · Club`
  let appsScriptFailure: { reason: string; status?: number } | null = null

  if (cfg.hasAppsScript) {
    try {
      const scriptRes = await fetch(cfg.appsScriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          secret: cfg.appsScriptSecret,
          to: input.to,
          subject: input.subject,
          html: input.html,
          senderName,
        }),
      })

      let scriptPayload: { ok?: boolean; error?: string } | null = null
      try {
        scriptPayload = (await scriptRes.json()) as { ok?: boolean; error?: string }
      } catch {
        // Ignorar cuerpo no-JSON
      }

      if (scriptRes.ok && scriptPayload?.ok === true) {
        return { ok: true, provider: 'apps_script' }
      }

      const reason = String(scriptPayload?.error ?? `http_${scriptRes.status}`).slice(0, 160)
      appsScriptFailure = { reason, status: scriptRes.status }
      console.log(
        JSON.stringify({
          event: 'apps_script_fallback',
          status: scriptRes.status,
          reason,
        })
      )
    } catch (scriptErr) {
      const reason = scriptErr instanceof Error ? scriptErr.message : String(scriptErr)
      appsScriptFailure = { reason, status: 0 }
      console.log(
        JSON.stringify({
          event: 'apps_script_fallback',
          status: 0,
          reason,
        })
      )
    }
  }

  if (cfg.hasResend) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${tenant.name} <onboarding@resend.dev>`,
          to: [input.to],
          subject: input.resendSubject ?? input.subject,
          html: input.html,
        }),
      })

      if (resendRes.ok) {
        return { ok: true, provider: 'resend' }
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

      return { ok: false, provider: 'resend', reason, status: resendRes.status }
    } catch (fetchErr) {
      const reason = fetchErr instanceof Error ? fetchErr.message : String(fetchErr)
      console.log(
        JSON.stringify({
          event: 'resend_fallback',
          status: 0,
          reason,
        })
      )
      return { ok: false, provider: 'resend', reason, status: 0 }
    }
  }

  if (appsScriptFailure) {
    return {
      ok: false,
      provider: 'apps_script',
      reason: appsScriptFailure.reason,
      status: appsScriptFailure.status,
    }
  }

  return {
    ok: false,
    provider: 'none',
    reason:
      cfg.appsScriptUrl && !cfg.appsScriptSecret ? 'missing_apps_script_secret' : 'no_mail_provider',
  }
}

async function seedTenantDemo(
  db: D1Database,
  tenant: TenantConfig,
  tableCountOverride?: number
): Promise<void> {
  const tenantId = tenant.id
  const now = new Date().toISOString()
  const resolvedTableCount = clampInteger(
    tableCountOverride ?? tenant.tableCount,
    MIN_TABLE_COUNT,
    MAX_TABLE_COUNT,
    10
  )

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

  const seedTable1 = resolvedTableCount >= 2 ? 2 : 1
  const seedTable2 = resolvedTableCount >= 6 ? 6 : resolvedTableCount

  for (let tableNum = 1; tableNum <= resolvedTableCount; tableNum++) {
    const status: TableStatus =
      tableNum === seedTable1 || tableNum === seedTable2 ? 'occupied' : 'free'
    const updatedAt =
      tableNum === seedTable1 ? order1Created : tableNum === seedTable2 ? order2Created : now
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
        seedTable1,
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
        seedTable2,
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

async function ensureTenantInitialized(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv
): Promise<TenantSettingsRow> {
  const settingsRow = await ensureTenantCatalogAndSettings(db, tenant, env)
  const settings = parseTenantPublicSettings(settingsRow, tenant)

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM tables_state WHERE tenant_id = ?')
    .bind(tenant.id)
    .first<{ cnt: number }>()

  const existingTableRows = Number(countRow?.cnt ?? 0)
  if (existingTableRows === 0) {
    await seedTenantDemo(db, tenant, settings.tableCount)
  } else if (existingTableRows < settings.tableCount) {
    await ensureTenantTables(db, tenant.id, settings.tableCount)
  }
  return settingsRow
}

async function loadTenantState(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv,
  options?: { includeClubMembers?: boolean }
): Promise<TenantRuntimeState> {
  const settingsRow = await ensureTenantInitialized(db, tenant, env)
  const settings = parseTenantPublicSettings(settingsRow, tenant)
  const activeTableCount = settings.tableCount
  const tenantId = tenant.id
  const includeClubMembers = options?.includeClubMembers === true

  const batchQueries: D1PreparedStatement[] = [
    db
      .prepare('SELECT * FROM tables_state WHERE tenant_id = ? ORDER BY table_number ASC')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM orders WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 300')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM live_alerts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM menu_items WHERE tenant_id = ? ORDER BY sort_order ASC, name ASC')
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
  const menuRows = (results[3]?.results ?? []) as MenuItemRow[]
  const memberRows = includeClubMembers
    ? ((results[4]?.results ?? []) as ClubMemberRow[])
    : []

  const orders: Order[] = orderRows.map((row) => {
    const items = parseCartItems(row.items_json)
    const isRewardRedemption =
      Number(row.total) === 0 && items.some((item) => item.name.includes('CANJE CLUB:'))
    const paymentMethod =
      row.payment_method && VALID_PAYMENT_METHODS.has(row.payment_method)
        ? row.payment_method
        : undefined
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
      paymentMethod,
      isClosed: Number(row.is_closed) === 1,
      ...(isRewardRedemption ? { isRewardRedemption: true } : {}),
    }
  })

  const tables: Record<number, TableState> = {}
  for (let i = 1; i <= activeTableCount; i++) {
    tables[i] = {
      tableNumber: i,
      status: 'free',
      currentTotal: 0,
      activeOrderIds: [],
    }
  }

  for (const row of tableRows) {
    const num = Number(row.table_number)
    if (num < 1 || num > activeTableCount) continue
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
      if (num < 1 || num > activeTableCount) continue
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

  const menu: MenuItem[] = menuRows.map(mapMenuItemRow)

  return {
    tenantId,
    tables,
    orders,
    clubMembers,
    alerts,
    menu,
    settings,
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

async function executeCallWaiter(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv,
  tableNumber: number,
  request: Request
): Promise<Response> {
  const tenantId = tenant.id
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

  await db.batch([
    db
      .prepare(
        `INSERT INTO tables_state (tenant_id, table_number, status, waiter_called_at, updated_at)
         VALUES (?, ?, 'calling_waiter', ?, ?)
         ON CONFLICT(tenant_id, table_number) DO UPDATE SET
           status = 'calling_waiter',
           waiter_called_at = excluded.waiter_called_at,
           updated_at = excluded.updated_at`
      )
      .bind(tenantId, tableNumber, now, now),
    db
      .prepare(
        `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
         VALUES (?, ?, 'waiter', ?, ?, 0, ?)`
      )
      .bind(alertId, tenantId, tableNumber, message, now),
  ])

  const isAdmin = await hasValidAdminToken(request, env, tenant)
  const state = await loadTenantState(db, tenant, env, { includeClubMembers: isAdmin })
  return jsonResponse({ ok: true, alert: createdAlert, state })
}

async function executeRequestBill(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv,
  tableNumber: number,
  paymentMethod: PaymentMethod,
  request: Request
): Promise<Response> {
  const tenantId = tenant.id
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

  await db.batch([
    db
      .prepare(
        `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, bill_requested_at, updated_at)
         VALUES (?, ?, 'requesting_bill', ?, ?, ?)
         ON CONFLICT(tenant_id, table_number) DO UPDATE SET
           status = 'requesting_bill',
           payment_method = excluded.payment_method,
           bill_requested_at = excluded.bill_requested_at,
           updated_at = excluded.updated_at`
      )
      .bind(tenantId, tableNumber, paymentMethod, now, now),
    db
      .prepare(
        `UPDATE orders
         SET payment_method = ?, updated_at = ?
         WHERE tenant_id = ? AND table_number = ? AND is_closed = 0`
      )
      .bind(paymentMethod, now, tenantId, tableNumber),
    db
      .prepare(
        `INSERT INTO live_alerts (id, tenant_id, type, table_number, message, acknowledged, created_at)
         VALUES (?, ?, 'bill', ?, ?, 0, ?)`
      )
      .bind(alertId, tenantId, tableNumber, message, now),
  ])

  const isAdmin = await hasValidAdminToken(request, env, tenant)
  const state = await loadTenantState(db, tenant, env, { includeClubMembers: isAdmin })
  return jsonResponse({ ok: true, alert: createdAlert, state })
}

async function executeCloseTable(
  db: D1Database,
  tenant: TenantConfig,
  env: WorkerEnv,
  tableNumber: number,
  explicitPaymentMethod?: PaymentMethod
): Promise<Response> {
  const tenantId = tenant.id
  const now = new Date().toISOString()

  const tableRow = await db
    .prepare('SELECT payment_method FROM tables_state WHERE tenant_id = ? AND table_number = ? LIMIT 1')
    .bind(tenantId, tableNumber)
    .first<{ payment_method: PaymentMethod | null }>()

  const tableMethod =
    tableRow?.payment_method && VALID_PAYMENT_METHODS.has(tableRow.payment_method)
      ? tableRow.payment_method
      : undefined
  const resolvedMethod: PaymentMethod = explicitPaymentMethod ?? tableMethod ?? 'efectivo'

  const closeOrdersStmt = explicitPaymentMethod
    ? db
        .prepare(
          `UPDATE orders
           SET payment_method = ?, status = 'delivered', is_closed = 1, updated_at = ?
           WHERE tenant_id = ? AND table_number = ? AND is_closed = 0`
        )
        .bind(resolvedMethod, now, tenantId, tableNumber)
    : db
        .prepare(
          `UPDATE orders
           SET payment_method = COALESCE(payment_method, ?), status = 'delivered', is_closed = 1, updated_at = ?
           WHERE tenant_id = ? AND table_number = ? AND is_closed = 0`
        )
        .bind(resolvedMethod, now, tenantId, tableNumber)

  await db.batch([
    closeOrdersStmt,
    db
      .prepare(
        `INSERT INTO tables_state (tenant_id, table_number, status, payment_method, waiter_called_at, bill_requested_at, updated_at)
         VALUES (?, ?, 'free', NULL, NULL, NULL, ?)
         ON CONFLICT(tenant_id, table_number) DO UPDATE SET
           status = 'free',
           payment_method = NULL,
           waiter_called_at = NULL,
           bill_requested_at = NULL,
           updated_at = excluded.updated_at`
      )
      .bind(tenantId, tableNumber, now),
    db
      .prepare('UPDATE live_alerts SET acknowledged = 1 WHERE tenant_id = ? AND table_number = ?')
      .bind(tenantId, tableNumber),
  ])

  const state = await loadTenantState(db, tenant, env, { includeClubMembers: true })
  return jsonResponse({ ok: true, state })
}

export default {
  async fetch(request: Request, rawEnv: Env): Promise<Response> {
    const env = rawEnv as WorkerEnv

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
      // POST /api/:tenantId/auth/login (PBKDF2-SHA256 + HMAC-SHA256 12h + rate limit 5 fallos / 15 min)
      if (
        resource === 'auth' &&
        segments.length === 4 &&
        segments[3] === 'login' &&
        request.method === 'POST'
      ) {
        const nowMs = Date.now()
        const lock = await checkAdminLoginLockout(env.DB, tenantId, clientIp, nowMs)
        if (lock.locked) {
          const mins = Math.max(1, Math.ceil(lock.retryAfterSeconds / 60))
          return errorResponse(
            `Demasiados intentos fallidos. Esperá ${mins} ${mins === 1 ? 'minuto' : 'minutos'} antes de volver a intentar.`,
            429,
            { retryAfterSeconds: lock.retryAfterSeconds, attemptsRemaining: 0 },
            { 'Retry-After': String(lock.retryAfterSeconds) }
          )
        }

        const body = await readJsonBody<{ password?: unknown }>(request)
        const candidatePassword =
          typeof body?.password === 'string' ? body.password.trim() : ''

        const settings = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
        const valid =
          candidatePassword.length > 0 &&
          (await verifyPasswordPbkdf2(
            candidatePassword,
            settings.admin_salt,
            settings.admin_password_hash
          ))

        if (!valid) {
          const failure = await recordAdminLoginFailure(env.DB, tenantId, clientIp, nowMs)
          if (failure.locked) {
            return errorResponse(
              'Demasiados intentos fallidos. Acceso bloqueado durante 15 minutos.',
              429,
              { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
              { 'Retry-After': String(failure.retryAfterSeconds) }
            )
          }
          return jsonResponse(
            {
              ok: false,
              error: `Contraseña incorrecta. Te ${failure.attemptsRemaining === 1 ? 'queda' : 'quedan'} ${failure.attemptsRemaining} ${failure.attemptsRemaining === 1 ? 'intento' : 'intentos'}.`,
              attemptsRemaining: failure.attemptsRemaining,
            },
            401
          )
        }

        await clearAdminLoginFailures(env.DB, tenantId, clientIp)
        const issued = await issueAdminToken(tenantId, settings.admin_password_hash, env)
        return jsonResponse({
          ok: true,
          token: issued.token,
          expiresAt: issued.expiresAt,
          role: 'admin',
        })
      }

      // POST /api/:tenantId/auth/change-password (Solo Admin Bearer; rota salt+hash PBKDF2 e invalida tokens previos)
      if (
        resource === 'auth' &&
        segments.length === 4 &&
        segments[3] === 'change-password' &&
        request.method === 'POST'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const body = await readJsonBody<{ currentPassword?: unknown; newPassword?: unknown }>(
          request
        )
        const currentPassword =
          typeof body?.currentPassword === 'string' ? body.currentPassword.trim() : ''
        const newPassword =
          typeof body?.newPassword === 'string' ? body.newPassword.trim() : ''

        if (!currentPassword) {
          return errorResponse('Ingresá tu contraseña actual.')
        }
        if (newPassword.length < 6) {
          return errorResponse('La nueva contraseña debe tener al menos 6 caracteres.')
        }
        if (newPassword.length > 128) {
          return errorResponse('La nueva contraseña no puede superar los 128 caracteres.')
        }

        const settings = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
        const currentValid = await verifyPasswordPbkdf2(
          currentPassword,
          settings.admin_salt,
          settings.admin_password_hash
        )
        if (!currentValid) {
          return jsonResponse(
            { ok: false, error: 'La contraseña actual es incorrecta.' },
            401
          )
        }

        const newSalt = generateHexSalt(16)
        const newHash = await hashPasswordPbkdf2(newPassword, newSalt)
        const now = new Date().toISOString()

        await env.DB.prepare(
          `UPDATE tenant_settings
           SET admin_password_hash = ?, admin_salt = ?, updated_at = ?
           WHERE tenant_id = ?`
        )
          .bind(newHash, newSalt, now, tenantId)
          .run()

        const issued = await issueAdminToken(tenantId, newHash, env)
        return jsonResponse({
          ok: true,
          token: issued.token,
          expiresAt: issued.expiresAt,
        })
      }

      // PATCH /api/:tenantId/settings (Solo Admin Bearer — geocerca, mesas dinámicas y loyalty D1)
      if (resource === 'settings' && segments.length === 3 && request.method === 'PATCH') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const currentSettings = parseTenantPublicSettings(settingsRow, tenant)
        const body = await readJsonBody<{
          requireGeofence?: unknown
          tableCount?: unknown
          loyaltyConfig?: unknown
        }>(request)

        if (!body || typeof body !== 'object') {
          return errorResponse('Datos de configuración inválidos.')
        }

        const hasGeofence = body.requireGeofence !== undefined
        const hasTableCount = body.tableCount !== undefined
        const hasLoyalty = body.loyaltyConfig !== undefined

        if (!hasGeofence && !hasTableCount && !hasLoyalty) {
          return errorResponse(
            'Indicá al menos un campo para actualizar (requireGeofence, tableCount o loyaltyConfig).'
          )
        }

        let nextRequireGeofence = currentSettings.requireGeofence
        if (hasGeofence) {
          if (typeof body.requireGeofence !== 'boolean') {
            return errorResponse('Indicá requireGeofence como booleano válido.')
          }
          nextRequireGeofence = body.requireGeofence
        }

        let nextTableCount = currentSettings.tableCount
        if (hasTableCount) {
          if (
            typeof body.tableCount !== 'number' ||
            !Number.isInteger(body.tableCount) ||
            body.tableCount < MIN_TABLE_COUNT ||
            body.tableCount > MAX_TABLE_COUNT
          ) {
            return errorResponse(
              `La cantidad de mesas debe ser un entero entre ${MIN_TABLE_COUNT} y ${MAX_TABLE_COUNT}.`
            )
          }
          nextTableCount = body.tableCount

          if (nextTableCount < currentSettings.tableCount) {
            const [busyTablesRes, openOrdersRes] = await env.DB.batch([
              env.DB.prepare(
                `SELECT table_number FROM tables_state
                 WHERE tenant_id = ? AND table_number > ? AND status != 'free'
                 ORDER BY table_number ASC`
              ).bind(tenantId, nextTableCount),
              env.DB.prepare(
                `SELECT DISTINCT table_number FROM orders
                 WHERE tenant_id = ? AND table_number > ? AND is_closed = 0
                 ORDER BY table_number ASC`
              ).bind(tenantId, nextTableCount),
            ])

            const occupiedSet = new Set<number>()
            for (const row of (busyTablesRes?.results ?? []) as { table_number: number }[]) {
              occupiedSet.add(Number(row.table_number))
            }
            for (const row of (openOrdersRes?.results ?? []) as { table_number: number }[]) {
              occupiedSet.add(Number(row.table_number))
            }

            if (occupiedSet.size > 0) {
              const occupiedTables = Array.from(occupiedSet).sort((a, b) => a - b)
              return jsonResponse(
                {
                  ok: false,
                  code: 'TABLES_OCCUPIED',
                  occupiedTables,
                  error:
                    'No podés reducir a ' +
                    nextTableCount +
                    ' mesas porque las mesas ' +
                    occupiedTables.join(', ') +
                    ' tienen actividad o pedidos abiertos.',
                },
                409
              )
            }
          }
        }

        let nextLoyaltyConfig = currentSettings.loyaltyConfig
        if (hasLoyalty) {
          const loyaltyCheck = validateLoyaltyConfigPayload(body.loyaltyConfig)
          if (!loyaltyCheck.ok) {
            return errorResponse(loyaltyCheck.error)
          }
          nextLoyaltyConfig = loyaltyCheck.value
        }

        const now = new Date().toISOString()
        const updateStatements: D1PreparedStatement[] = [
          env.DB.prepare(
            `UPDATE tenant_settings
             SET require_geofence = ?,
                 table_count = ?,
                 ars_per_point = ?,
                 welcome_bonus_points = ?,
                 rewards_json = ?,
                 updated_at = ?
             WHERE tenant_id = ?`
          ).bind(
            nextRequireGeofence ? 1 : 0,
            nextTableCount,
            nextLoyaltyConfig.arsPerPoint,
            nextLoyaltyConfig.welcomeBonusPoints,
            JSON.stringify(nextLoyaltyConfig.rewards),
            now,
            tenantId
          ),
        ]

        if (hasTableCount) {
          for (let tableNum = 1; tableNum <= nextTableCount; tableNum++) {
            updateStatements.push(
              env.DB.prepare(
                `INSERT OR IGNORE INTO tables_state
                  (tenant_id, table_number, status, payment_method, waiter_called_at, bill_requested_at, updated_at)
                 VALUES (?, ?, 'free', NULL, NULL, NULL, ?)`
              ).bind(tenantId, tableNum, now)
            )
          }
          updateStatements.push(
            env.DB.prepare(
              `DELETE FROM tables_state
               WHERE tenant_id = ? AND table_number > ? AND status = 'free'`
            ).bind(tenantId, nextTableCount)
          )
        }

        await env.DB.batch(updateStatements)

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
        return jsonResponse({
          ok: true,
          settings: state.settings,
          state,
        })
      }

      // POST /api/:tenantId/menu (Solo Admin Bearer — crear producto en catálogo D1)
      if (resource === 'menu' && segments.length === 3 && request.method === 'POST') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const body = await readJsonBody<{
          name?: unknown
          category?: unknown
          description?: unknown
          price?: unknown
          image?: unknown
          imageUrl?: unknown
          inStock?: unknown
          sortOrder?: unknown
          customizationGroups?: unknown
          badges?: unknown
          tags?: unknown
          prepMinutes?: unknown
          popularScore?: unknown
        }>(request)

        if (!body) {
          return errorResponse('Datos del producto inválidos.')
        }

        const cleanName = typeof body.name === 'string' ? body.name.trim().slice(0, 90) : ''
        if (cleanName.length < 2) {
          return errorResponse('El nombre del producto debe tener al menos 2 caracteres.')
        }

        const category = typeof body.category === 'string' ? body.category.trim() : ''
        if (!VALID_MENU_CATEGORIES.has(category as MenuCategoryId)) {
          return errorResponse('Categoría inválida. Usá cafeteria, jugos, dulce o salado.')
        }

        if (
          typeof body.price !== 'number' ||
          !Number.isInteger(body.price) ||
          body.price < 0 ||
          body.price > 10_000_000
        ) {
          return errorResponse('El precio debe ser un número entero mayor o igual a 0.')
        }

        const description =
          typeof body.description === 'string' ? body.description.trim().slice(0, 400) : ''

        const imageCheck = validateMenuImageUrl(
          body.image !== undefined ? body.image : body.imageUrl
        )
        if (!imageCheck.ok) {
          return errorResponse(imageCheck.error)
        }

        const groupsCheck = sanitizeCustomizationGroups(body.customizationGroups)
        if (!groupsCheck.ok) {
          return errorResponse(groupsCheck.error)
        }

        const inStock = typeof body.inStock === 'boolean' ? body.inStock : true
        const badges = sanitizeBadges(body.badges)
        const tags = sanitizeTags(body.tags)
        const prepMinutes =
          typeof body.prepMinutes === 'number' &&
          Number.isInteger(body.prepMinutes) &&
          body.prepMinutes >= 1 &&
          body.prepMinutes <= 120
            ? body.prepMinutes
            : 5
        const popularScore =
          typeof body.popularScore === 'number' &&
          Number.isInteger(body.popularScore) &&
          body.popularScore >= 0 &&
          body.popularScore <= 100
            ? body.popularScore
            : 75

        let sortOrder: number
        if (typeof body.sortOrder === 'number' && Number.isInteger(body.sortOrder)) {
          sortOrder = body.sortOrder
        } else {
          const maxRow = await env.DB.prepare(
            'SELECT MAX(sort_order) AS max_sort FROM menu_items WHERE tenant_id = ?'
          )
            .bind(tenantId)
            .first<{ max_sort: number | null }>()
          sortOrder = Number(maxRow?.max_sort ?? -10) + 10
        }

        const slug =
          cleanName
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 28) || 'producto'
        const itemId = `${tenantId}-${slug}-${crypto.randomUUID().slice(0, 6)}`
        const now = new Date().toISOString()

        await env.DB.prepare(
          `INSERT INTO menu_items
            (id, tenant_id, category, name, description, price, image_url, in_stock, sort_order,
             customization_groups_json, badges_json, tags_json, popular_score, prep_minutes, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            itemId,
            tenantId,
            category,
            cleanName,
            description,
            body.price,
            imageCheck.value,
            inStock ? 1 : 0,
            sortOrder,
            groupsCheck.value.length > 0 ? JSON.stringify(groupsCheck.value) : null,
            JSON.stringify(badges),
            JSON.stringify(tags),
            popularScore,
            prepMinutes,
            now
          )
          .run()

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
        const createdItem = state.menu.find((m) => m.id === itemId)
        return jsonResponse(
          {
            ok: true,
            item: createdItem,
            menu: state.menu,
            state,
          },
          201
        )
      }

      // PATCH / DELETE /api/:tenantId/menu/:itemId (Solo Admin Bearer)
      if (
        resource === 'menu' &&
        segments.length === 4 &&
        (request.method === 'PATCH' || request.method === 'DELETE')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const itemId = decodeURIComponent(segments[3])

        if (request.method === 'DELETE') {
          const delRes = await env.DB.prepare(
            'DELETE FROM menu_items WHERE id = ? AND tenant_id = ?'
          )
            .bind(itemId, tenantId)
            .run()

          if (!delRes.meta || Number(delRes.meta.changes) === 0) {
            return errorResponse('Producto no encontrado en este comercio.', 404)
          }

          const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
          return jsonResponse({
            ok: true,
            deletedId: itemId,
            menu: state.menu,
            state,
          })
        }

        const existing = await env.DB.prepare(
          'SELECT * FROM menu_items WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(itemId, tenantId)
          .first<MenuItemRow>()

        if (!existing) {
          return errorResponse('Producto no encontrado en este comercio.', 404)
        }

        const body = await readJsonBody<{
          name?: unknown
          category?: unknown
          description?: unknown
          price?: unknown
          image?: unknown
          imageUrl?: unknown
          inStock?: unknown
          sortOrder?: unknown
          customizationGroups?: unknown
          badges?: unknown
          tags?: unknown
          prepMinutes?: unknown
          popularScore?: unknown
        }>(request)

        if (!body) {
          return errorResponse('Datos de actualización inválidos.')
        }

        let nextName = existing.name
        if (body.name !== undefined) {
          const clean = typeof body.name === 'string' ? body.name.trim().slice(0, 90) : ''
          if (clean.length < 2) {
            return errorResponse('El nombre del producto debe tener al menos 2 caracteres.')
          }
          nextName = clean
        }

        let nextCategory = existing.category
        if (body.category !== undefined) {
          const cat = typeof body.category === 'string' ? body.category.trim() : ''
          if (!VALID_MENU_CATEGORIES.has(cat as MenuCategoryId)) {
            return errorResponse('Categoría inválida. Usá cafeteria, jugos, dulce o salado.')
          }
          nextCategory = cat
        }

        let nextDescription = existing.description
        if (body.description !== undefined) {
          if (typeof body.description !== 'string') {
            return errorResponse('La descripción debe ser texto.')
          }
          nextDescription = body.description.trim().slice(0, 400)
        }

        let nextPrice = Number(existing.price)
        if (body.price !== undefined) {
          if (
            typeof body.price !== 'number' ||
            !Number.isInteger(body.price) ||
            body.price < 0 ||
            body.price > 10_000_000
          ) {
            return errorResponse('El precio debe ser un número entero mayor o igual a 0.')
          }
          nextPrice = body.price
        }

        let nextImageUrl = existing.image_url
        if (body.image !== undefined || body.imageUrl !== undefined) {
          const rawImg = body.image !== undefined ? body.image : body.imageUrl
          const imgCheck = validateMenuImageUrl(rawImg)
          if (!imgCheck.ok) {
            return errorResponse(imgCheck.error)
          }
          nextImageUrl = imgCheck.value
        }

        let nextInStock = Number(existing.in_stock)
        if (body.inStock !== undefined) {
          if (typeof body.inStock !== 'boolean') {
            return errorResponse('inStock debe ser booleano.')
          }
          nextInStock = body.inStock ? 1 : 0
        }

        let nextSortOrder = Number(existing.sort_order)
        if (body.sortOrder !== undefined) {
          if (typeof body.sortOrder !== 'number' || !Number.isInteger(body.sortOrder)) {
            return errorResponse('sortOrder debe ser un número entero.')
          }
          nextSortOrder = body.sortOrder
        }

        let nextGroupsJson = existing.customization_groups_json
        if (body.customizationGroups !== undefined) {
          const groupsCheck = sanitizeCustomizationGroups(body.customizationGroups)
          if (!groupsCheck.ok) {
            return errorResponse(groupsCheck.error)
          }
          nextGroupsJson =
            groupsCheck.value.length > 0 ? JSON.stringify(groupsCheck.value) : null
        }

        const nextBadgesJson =
          body.badges !== undefined
            ? JSON.stringify(sanitizeBadges(body.badges))
            : existing.badges_json

        const nextTagsJson =
          body.tags !== undefined ? JSON.stringify(sanitizeTags(body.tags)) : existing.tags_json

        let nextPrepMinutes = Number(existing.prep_minutes)
        if (body.prepMinutes !== undefined) {
          if (
            typeof body.prepMinutes !== 'number' ||
            !Number.isInteger(body.prepMinutes) ||
            body.prepMinutes < 1 ||
            body.prepMinutes > 120
          ) {
            return errorResponse('prepMinutes debe ser un entero entre 1 y 120.')
          }
          nextPrepMinutes = body.prepMinutes
        }

        let nextPopularScore = Number(existing.popular_score)
        if (body.popularScore !== undefined) {
          if (
            typeof body.popularScore !== 'number' ||
            !Number.isInteger(body.popularScore) ||
            body.popularScore < 0 ||
            body.popularScore > 100
          ) {
            return errorResponse('popularScore debe ser un entero entre 0 y 100.')
          }
          nextPopularScore = body.popularScore
        }

        const now = new Date().toISOString()
        await env.DB.prepare(
          `UPDATE menu_items
           SET category = ?, name = ?, description = ?, price = ?, image_url = ?,
               in_stock = ?, sort_order = ?, customization_groups_json = ?,
               badges_json = ?, tags_json = ?, popular_score = ?, prep_minutes = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`
        )
          .bind(
            nextCategory,
            nextName,
            nextDescription,
            nextPrice,
            nextImageUrl,
            nextInStock,
            nextSortOrder,
            nextGroupsJson,
            nextBadgesJson,
            nextTagsJson,
            nextPopularScore,
            nextPrepMinutes,
            now,
            itemId,
            tenantId
          )
          .run()

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
        const updatedItem = state.menu.find((m) => m.id === itemId)
        return jsonResponse({
          ok: true,
          item: updatedItem,
          menu: state.menu,
          state,
        })
      }

      // POST /api/:tenantId/waiters/auth (Login individual de mozo con PIN de 4 dígitos, rate limit 5 fallos / 15 min -> HMAC token 12h)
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

        const body = await readJsonBody<{ pin?: unknown }>(request)
        const candidatePin = typeof body?.pin === 'string' ? body.pin.trim() : ''

        const waiter = await findActiveWaiterByPin(env.DB, tenantId, candidatePin)
        if (!waiter) {
          const failure = await recordWaiterPinFailure(env.DB, tenantId, clientIp, nowMs)
          if (failure.locked) {
            return errorResponse(
              'Demasiados intentos fallidos. Acceso de salón bloqueado durante 15 minutos.',
              429,
              { retryAfterSeconds: failure.retryAfterSeconds, attemptsRemaining: 0 },
              { 'Retry-After': String(failure.retryAfterSeconds) }
            )
          }
          return jsonResponse(
            {
              ok: false,
              error: `PIN de mozo incorrecto o inactivo. Te ${failure.attemptsRemaining === 1 ? 'queda' : 'quedan'} ${failure.attemptsRemaining} ${failure.attemptsRemaining === 1 ? 'intento' : 'intentos'}.`,
              attemptsRemaining: failure.attemptsRemaining,
            },
            401
          )
        }

        await clearWaiterPinFailures(env.DB, tenantId, clientIp)
        const issued = await issueWaiterToken(tenantId, waiter, env)
        return jsonResponse({
          ok: true,
          waiter,
          token: issued.token,
          expiresAt: issued.expiresAt,
        })
      }

      // GET /api/:tenantId/waiters (Solo Admin Bearer; nunca expone pin_hash)
      if (resource === 'waiters' && segments.length === 3 && request.method === 'GET') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
        return jsonResponse({ ok: true, waiters })
      }

      // POST /api/:tenantId/waiters (Solo Admin Bearer; rechaza PIN duplicado 409 dentro del mismo comercio)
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

        const settingsRow = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
        const pinMatchesAdmin = await verifyPasswordPbkdf2(
          cleanPin,
          settingsRow.admin_salt,
          settingsRow.admin_password_hash
        )
        if (pinMatchesAdmin) {
          return errorResponse(
            'El PIN del mozo no puede coincidir con la contraseña de gestión del local.',
            400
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

      // PATCH / PUT / DELETE /api/:tenantId/waiters/:waiterId (Solo Admin Bearer)
      if (
        resource === 'waiters' &&
        segments.length === 4 &&
        segments[3] !== 'auth' &&
        (request.method === 'PATCH' || request.method === 'PUT' || request.method === 'DELETE')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const waiterId = decodeURIComponent(segments[3])
        const body =
          request.method === 'PATCH' || request.method === 'PUT'
            ? await readJsonBody<{
                active?: unknown
                action?: string
                name?: unknown
                pin?: unknown
              }>(request)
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

        if (!body || typeof body !== 'object') {
          return errorResponse('Datos de actualización de mozo inválidos.')
        }

        const hasName = body.name !== undefined
        const hasPin =
          body.pin !== undefined &&
          body.pin !== null &&
          !(typeof body.pin === 'string' && body.pin.trim() === '')
        const hasActive = body.active !== undefined

        if (!hasName && !hasPin && !hasActive) {
          return errorResponse(
            'Indicá al menos un campo para actualizar (name, pin o active).'
          )
        }

        const existing = await env.DB.prepare(
          'SELECT id, name, pin_hash, active FROM waiters WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(waiterId, tenantId)
          .first<{ id: string; name: string; pin_hash: string; active: number }>()

        if (!existing) {
          return errorResponse('Mozo no encontrado en este comercio.', 404)
        }

        let nextName = existing.name
        if (hasName) {
          if (typeof body.name !== 'string') {
            return errorResponse('El nombre del mozo debe ser texto válido.')
          }
          const trimmedName = body.name.trim()
          if (trimmedName.length < 2 || trimmedName.length > 40) {
            return errorResponse('El nombre del mozo debe tener entre 2 y 40 caracteres.')
          }
          nextName = trimmedName
        }

        let nextPinHash = existing.pin_hash
        if (hasPin) {
          if (typeof body.pin !== 'string') {
            return errorResponse('El PIN del mozo debe tener exactamente 4 dígitos numéricos.')
          }
          const cleanPin = body.pin.trim()
          if (!WAITER_PIN_REGEX.test(cleanPin)) {
            return errorResponse('El PIN del mozo debe tener exactamente 4 dígitos numéricos.')
          }

          const settingsRow = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
          const matchesAdmin = await verifyPasswordPbkdf2(
            cleanPin,
            settingsRow.admin_salt,
            settingsRow.admin_password_hash
          )
          if (matchesAdmin) {
            return errorResponse(
              'El PIN del mozo no puede coincidir con la contraseña de gestión del local.',
              400
            )
          }

          const candidatePinHash = await hashWaiterPin(tenantId, cleanPin)
          const duplicateWaiter = await env.DB.prepare(
            'SELECT id FROM waiters WHERE tenant_id = ? AND pin_hash = ? AND id != ? LIMIT 1'
          )
            .bind(tenantId, candidatePinHash, waiterId)
            .first<{ id: string }>()

          if (duplicateWaiter) {
            return errorResponse(
              'Ya existe otro mozo usando ese PIN en este local.',
              409
            )
          }

          nextPinHash = candidatePinHash
        }

        let nextActive = Number(existing.active)
        if (hasActive) {
          if (typeof body.active !== 'boolean') {
            return errorResponse('Indicá active como booleano válido.')
          }
          nextActive = body.active ? 1 : 0
        }

        await env.DB.prepare(
          'UPDATE waiters SET name = ?, pin_hash = ?, active = ? WHERE id = ? AND tenant_id = ?'
        )
          .bind(nextName, nextPinHash, nextActive, waiterId, tenantId)
          .run()

        const waiters = await loadTenantWaitersWithMetrics(env.DB, tenantId)
        const updated = waiters.find((w) => w.id === waiterId)
        return jsonResponse({ ok: true, waiter: updated, waiters })
      }

      // GET /api/:tenantId/state (Admin Bearer incluye clubMembers; Mozo Bearer o público reciben clubMembers: [])
      if (resource === 'state' && segments.length === 3 && request.method === 'GET') {
        const authHeader = request.headers.get('Authorization')?.trim()
        let isAdmin = false
        if (authHeader) {
          const staffAuth = await resolveStaffAuth(request, env, tenant)
          if (!staffAuth.ok) return staffAuth.response
          isAdmin = staffAuth.role === 'admin'
        }
        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })
        return jsonResponse(state)
      }

      // POST /api/:tenantId/orders (Catálogo y stock D1 + geofencing Haversine + anti-duplicado < 3s + puntos D1)
      if (resource === 'orders' && segments.length === 3 && request.method === 'POST') {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const body = await readJsonBody<{
          tableNumber?: unknown
          items?: unknown
          customerName?: unknown
          idempotencyKey?: unknown
          clubSessionToken?: unknown
          geo?: unknown
        }>(request)

        if (!body) {
          return errorResponse('Cuerpo del pedido inválido.')
        }

        const tableNumber = parseTableNumber(body.tableNumber, publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
          )
        }

        const geoErr = await enforceGeofenceIfRequired(request, env, tenant, settingsRow, body.geo)
        if (geoErr) return geoErr

        const catalogMenu = await loadTenantMenuItems(env.DB, tenantId)
        const priced = resolveAndPriceOrderItems(catalogMenu, body.items)
        if (!priced.ok) {
          return errorResponse(
            priced.error,
            400,
            priced.code
              ? { code: priced.code, outOfStockItemIds: priced.outOfStockItemIds ?? [] }
              : undefined
          )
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
          const arsPerPoint = Math.max(1, Math.round(publicSettings.loyaltyConfig.arsPerPoint))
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
          isClosed: false,
          createdAt: now,
          updatedAt: now,
          customerName: customerName ?? undefined,
          ...(pointsEarned !== undefined ? { pointsEarned } : {}),
        }

        const isAdmin = await hasValidAdminToken(request, env, tenant, settingsRow)
        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })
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
      // Admin Bearer: cualquier estado válido | Mozo Bearer: únicamente marcar 'delivered' guardando handled_by_waiter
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

        const state = await loadTenantState(env.DB, tenant, env, {
          includeClubMembers: staffAuth.role === 'admin',
        })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/salon/:tableNumber/call-waiter (Público + geofencing Haversine)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'call-waiter' &&
        request.method === 'POST'
      ) {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const tableNumber = parseTableNumber(segments[3], publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
          )
        }

        const body = await readJsonBody<{ geo?: unknown }>(request)
        const geoErr = await enforceGeofenceIfRequired(request, env, tenant, settingsRow, body?.geo)
        if (geoErr) return geoErr

        return executeCallWaiter(env.DB, tenant, env, tableNumber, request)
      }

      // POST /api/:tenantId/salon/:tableNumber/request-bill (Público + geofencing Haversine + guarda payment_method en orders)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'request-bill' &&
        request.method === 'POST'
      ) {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const tableNumber = parseTableNumber(segments[3], publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
          )
        }

        const body = await readJsonBody<{ paymentMethod?: PaymentMethod; geo?: unknown }>(request)
        const geoErr = await enforceGeofenceIfRequired(request, env, tenant, settingsRow, body?.geo)
        if (geoErr) return geoErr

        const paymentMethod: PaymentMethod =
          body?.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
            ? body.paymentMethod
            : 'transferencia'

        return executeRequestBill(env.DB, tenant, env, tableNumber, paymentMethod, request)
      }

      // POST /api/:tenantId/tables/:tableNumber/alert (Alias público unificado waiter|bill + geofencing Haversine)
      if (
        resource === 'tables' &&
        segments.length === 5 &&
        segments[4] === 'alert' &&
        request.method === 'POST'
      ) {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const tableNumber = parseTableNumber(segments[3], publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
          )
        }

        const body = await readJsonBody<{
          type?: 'waiter' | 'bill'
          paymentMethod?: PaymentMethod
          geo?: unknown
        }>(request)

        const geoErr = await enforceGeofenceIfRequired(request, env, tenant, settingsRow, body?.geo)
        if (geoErr) return geoErr

        if (body?.type === 'bill') {
          const paymentMethod: PaymentMethod =
            body.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
              ? body.paymentMethod
              : 'transferencia'
          return executeRequestBill(env.DB, tenant, env, tableNumber, paymentMethod, request)
        }

        if (body?.type === 'waiter' || body?.type === undefined) {
          return executeCallWaiter(env.DB, tenant, env, tableNumber, request)
        }

        return errorResponse('Tipo de alerta inválido. Usá "waiter" o "bill".')
      }

      // POST /api/:tenantId/tables/:tableNumber/close (Solo Admin Bearer; persiste payment_method en orders antes de cerrar)
      if (
        resource === 'tables' &&
        segments.length === 5 &&
        segments[4] === 'close' &&
        request.method === 'POST'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const tableNumber = parseTableNumber(segments[3], publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
          )
        }

        const body = await readJsonBody<{ paymentMethod?: PaymentMethod }>(request)
        const explicitPaymentMethod =
          body?.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
            ? body.paymentMethod
            : undefined

        return executeCloseTable(env.DB, tenant, env, tableNumber, explicitPaymentMethod)
      }

      // PATCH/POST/PUT /api/:tenantId/tables/:tableNumber (100% Protegido con Admin Bearer)
      if (
        resource === 'tables' &&
        segments.length === 4 &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const tableNumber = parseTableNumber(segments[3], publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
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

        if (action === 'call_waiter') {
          return executeCallWaiter(env.DB, tenant, env, tableNumber, request)
        }

        if (action === 'request_bill') {
          const paymentMethod: PaymentMethod =
            body.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
              ? body.paymentMethod
              : 'transferencia'
          return executeRequestBill(env.DB, tenant, env, tableNumber, paymentMethod, request)
        }

        if (action === 'close_table') {
          const explicitPaymentMethod =
            body.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
              ? body.paymentMethod
              : undefined
          return executeCloseTable(env.DB, tenant, env, tableNumber, explicitPaymentMethod)
        }

        if (action === 'mark_attended') {
          const now = new Date().toISOString()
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

          const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
          return jsonResponse({ ok: true, state })
        }

        return errorResponse('Acción de mesa no soportada.')
      }

      // POST /api/:tenantId/club/send-code (Rate limit 3/10min email, 15/10min IP + demoCode solo si ALLOW_OTP_DEMO_FALLBACK==='true')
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
        const emailLimitKey = `otp_send_email:${tenantId}:${normalizedEmail}`
        const ipLimitKey = `otp_send_ip:${tenantId}:${clientIp}`

        const [emailLimit, ipLimit] = await Promise.all([
          checkSlidingWindowLimit(
            env.DB,
            tenantId,
            emailLimitKey,
            OTP_SEND_MAX_PER_EMAIL,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
          checkSlidingWindowLimit(
            env.DB,
            tenantId,
            ipLimitKey,
            OTP_SEND_MAX_PER_IP,
            OTP_SEND_WINDOW_MS,
            nowMs
          ),
        ])

        if (!emailLimit.allowed || !ipLimit.allowed) {
          const retryAfter = Math.max(emailLimit.retryAfterSeconds, ipLimit.retryAfterSeconds)
          const mins = Math.max(1, Math.ceil(retryAfter / 60))
          const limitLabel = !emailLimit.allowed
            ? `máx. ${OTP_SEND_MAX_PER_EMAIL} códigos cada 10 minutos por correo`
            : `máx. ${OTP_SEND_MAX_PER_IP} envíos cada 10 minutos desde esta red`
          return jsonResponse(
            {
              ok: false,
              sent: false,
              retryAfterSeconds: retryAfter,
              error: `Límite de envíos alcanzado (${limitLabel}). Probá en ${mins} ${mins === 1 ? 'minuto' : 'minutos'}.`,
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

        const allowOtpDemoFallback = env.ALLOW_OTP_DEMO_FALLBACK === 'true'
        const buildOtpFallbackResponse = (fallbackReason: string): Response => {
          if (allowOtpDemoFallback) {
            return jsonResponse({
              ok: true,
              sent: false,
              demoCode: code,
              expiresInMinutes: OTP_EXPIRY_MINUTES,
              fallbackReason,
            })
          }
          return jsonResponse(
            {
              ok: false,
              sent: false,
              fallbackReason,
              error:
                'No pudimos enviar el código por correo en este momento. Intentá nuevamente en unos minutos.',
            },
            503
          )
        }

        const emailHtml = buildOtpEmailHtml(tenant, cleanName, code)
        const sendResult = await sendTransactionalEmail(env, tenant, {
          to: normalizedEmail,
          subject: `Tu código de acceso · ${tenant.name}`,
          resendSubject: `Tu código de acceso a ${tenant.club.name}: ${code}`,
          html: emailHtml,
          senderName: `${tenant.name} · Club`,
        })

        if (sendResult.ok) {
          console.log(
            JSON.stringify({
              event: sendResult.provider === 'apps_script' ? 'apps_script_otp_sent' : 'resend_otp_sent',
              tenantId,
            })
          )
          return jsonResponse({
            ok: true,
            sent: true,
            expiresInMinutes: OTP_EXPIRY_MINUTES,
          })
        }

        if (sendResult.provider === 'resend') {
          return buildOtpFallbackResponse('sandbox_recipient')
        }

        console.log(
          JSON.stringify({
            event: 'otp_demo_fallback',
            tenantId,
            demoAllowed: allowOtpDemoFallback,
            reason: sendResult.reason,
          })
        )
        return buildOtpFallbackResponse('no_api_key')
      }

      // POST /api/:tenantId/club/verify-code (Máx 5 intentos fallidos por código + bono welcomeBonusPoints D1)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'verify-code' &&
        request.method === 'POST'
      ) {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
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
          const welcomePoints = Math.max(
            0,
            Math.round(publicSettings.loyaltyConfig.welcomeBonusPoints)
          )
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

        const isAdmin = await hasValidAdminToken(request, env, tenant, settingsRow)
        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })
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

      // POST /api/:tenantId/club/redeem (Canje atómico + premios/mesas D1 + geofencing Haversine + bloqueo anti-doble toque)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'redeem' &&
        request.method === 'POST'
      ) {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const body = await readJsonBody<{
          sessionToken?: string
          rewardId?: string
          tableNumber?: unknown
          idempotencyKey?: unknown
          geo?: unknown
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

        const geoErr = await enforceGeofenceIfRequired(request, env, tenant, settingsRow, body?.geo)
        if (geoErr) return geoErr

        const rewardId = typeof body?.rewardId === 'string' ? body.rewardId.trim() : ''
        const reward = publicSettings.loyaltyConfig.rewards.find((r) => r.id === rewardId)
        if (!reward || !Number.isInteger(reward.pointsCost) || reward.pointsCost <= 0) {
          return errorResponse('Premio no encontrado en este comercio.')
        }

        const tableNumber = parseTableNumber(body?.tableNumber, publicSettings.tableCount)
        if (tableNumber === null) {
          return errorResponse(
            `Número de mesa inválido. Debe estar entre 1 y ${publicSettings.tableCount}.`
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
          isClosed: false,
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

        const isAdmin = await hasValidAdminToken(request, env, tenant, settingsRow)
        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })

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

      // POST /api/:tenantId/club/campaign-email (Solo Admin Bearer — envío real de recuperación +30 días)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'campaign-email' &&
        request.method === 'POST'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const body = await readJsonBody<{
          subject?: unknown
          message?: unknown
          memberIds?: unknown
        }>(request)

        if (!body || typeof body !== 'object') {
          return errorResponse('Datos de la campaña inválidos.')
        }

        const subject = typeof body.subject === 'string' ? body.subject.trim() : ''
        const message = typeof body.message === 'string' ? body.message.trim() : ''

        if (subject.length < 3 || subject.length > 140) {
          return errorResponse('El asunto debe tener entre 3 y 140 caracteres.')
        }
        if (message.length < 10 || message.length > 3000) {
          return errorResponse('El mensaje debe tener entre 10 y 3.000 caracteres.')
        }

        let requestedMemberIds: Set<string> | null = null
        if (body.memberIds !== undefined) {
          if (!Array.isArray(body.memberIds)) {
            return errorResponse('memberIds debe ser una lista de identificadores de socios.')
          }
          const cleanIds = body.memberIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
          if (cleanIds.length > 0) {
            requestedMemberIds = new Set(cleanIds)
          }
        }

        const membersRes = await env.DB.prepare(
          'SELECT * FROM club_members WHERE tenant_id = ? ORDER BY last_visit_at ASC'
        )
          .bind(tenantId)
          .all<ClubMemberRow>()

        const allMembers = (membersRes.results ?? []).map(mapClubMemberRow)
        const inactiveMembers = allMembers.filter(
          (m) => m.daysSinceLastVisit >= CAMPAIGN_INACTIVE_DAYS
        )
        const allEligible = inactiveMembers.filter(
          (m) =>
            Boolean(m.verified) &&
            typeof m.email === 'string' &&
            EMAIL_REGEX.test(m.email.trim().toLowerCase())
        )
        const skippedCount = inactiveMembers.length - allEligible.length

        const eligible = (
          requestedMemberIds
            ? allEligible.filter((m) => requestedMemberIds.has(m.id))
            : allEligible
        ).slice(0, CAMPAIGN_MAX_RECIPIENTS)

        if (eligible.length === 0) {
          return jsonResponse({
            ok: true,
            sentCount: 0,
            failedCount: 0,
            skippedCount,
            totalEligible: 0,
            results: [],
            error: 'No hay socios inactivos (+30 días) con email verificado para enviar.',
          })
        }

        const mailCfg = getMailProviderConfig(env)
        if (!mailCfg.hasAnyProvider) {
          return jsonResponse(
            {
              ok: false,
              sentCount: 0,
              failedCount: eligible.length,
              skippedCount,
              totalEligible: eligible.length,
              provider: 'none' as const,
              error:
                'El servicio de correo (APPS_SCRIPT_MAIL_URL / APPS_SCRIPT_MAIL_SECRET) no está configurado en este entorno.',
            },
            503
          )
        }

        const results: ClubCampaignRecipientResult[] = []
        let sentCount = 0
        let failedCount = 0
        let providerUsed: 'apps_script' | 'resend' | 'none' = mailCfg.hasAppsScript
          ? 'apps_script'
          : 'resend'

        for (const member of eligible) {
          const recipientEmail = (member.email ?? '').trim().toLowerCase()
          const personalizedSubject = personalizeCampaignTemplate(subject, tenant, member)
          const personalizedMessage = personalizeCampaignTemplate(message, tenant, member)
          const html = buildCampaignEmailHtml(
            tenant,
            member,
            personalizedSubject,
            personalizedMessage
          )

          const dispatch = await sendTransactionalEmail(env, tenant, {
            to: recipientEmail,
            subject: personalizedSubject,
            html,
            senderName: `${tenant.name} · ${tenant.club.name}`,
          })

          providerUsed = dispatch.provider
          if (dispatch.ok) {
            sentCount += 1
            results.push({
              memberId: member.id,
              name: member.name,
              email: recipientEmail,
              status: 'sent',
            })
          } else {
            failedCount += 1
            results.push({
              memberId: member.id,
              name: member.name,
              email: recipientEmail,
              status: 'failed',
              error: dispatch.reason,
            })
          }
        }

        console.log(
          JSON.stringify({
            event: 'club_campaign_email_finished',
            tenantId,
            provider: providerUsed,
            sentCount,
            failedCount,
            skippedCount,
            totalEligible: eligible.length,
          })
        )

        return jsonResponse({
          ok: sentCount > 0,
          sentCount,
          failedCount,
          skippedCount,
          totalEligible: eligible.length,
          results,
          provider: providerUsed,
          ...(sentCount === 0 && failedCount > 0
            ? { error: 'No se pudo entregar ningún correo de la campaña.' }
            : {}),
        })
      }

      // GET /api/:tenantId/club/members (Solo Admin Bearer)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'members' &&
        request.method === 'GET'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const membersRes = await env.DB.prepare(
          'SELECT * FROM club_members WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200'
        )
          .bind(tenantId)
          .all<ClubMemberRow>()

        const members = (membersRes.results ?? []).map(mapClubMemberRow)
        return jsonResponse({ ok: true, members })
      }

      // POST /api/:tenantId/club/members/:memberId/points (Solo Admin Bearer)
      if (
        resource === 'club' &&
        segments.length === 6 &&
        segments[3] === 'members' &&
        segments[5] === 'points' &&
        request.method === 'POST'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const memberId = decodeURIComponent(segments[4])
        const body = await readJsonBody<{ pointsDelta?: unknown; reason?: string }>(request)
        if (
          typeof body?.pointsDelta !== 'number' ||
          !Number.isInteger(body.pointsDelta) ||
          body.pointsDelta === 0
        ) {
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

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
        return jsonResponse({
          ok: true,
          member: updatedRow ? mapClubMemberRow(updatedRow) : undefined,
          state,
        })
      }

      // DELETE /api/:tenantId/club/members/:memberId (Solo Admin Bearer)
      if (
        resource === 'club' &&
        segments.length === 5 &&
        segments[3] === 'members' &&
        request.method === 'DELETE'
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        await ensureTenantInitialized(env.DB, tenant, env)
        const memberId = decodeURIComponent(segments[4])

        const existing = await env.DB.prepare(
          'SELECT id, email FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<{ id: string; email: string | null }>()

        if (!existing) {
          return errorResponse('Socio no encontrado en este comercio.', 404)
        }

        const deleteStatements: D1PreparedStatement[] = [
          env.DB.prepare('DELETE FROM club_members WHERE id = ? AND tenant_id = ?').bind(
            memberId,
            tenantId
          ),
        ]

        if (existing.email && existing.email.trim().length > 0) {
          deleteStatements.push(
            env.DB.prepare(
              'DELETE FROM otp_codes WHERE tenant_id = ? AND lower(email) = ?'
            ).bind(tenantId, existing.email.trim().toLowerCase())
          )
        }

        await env.DB.batch(deleteStatements)

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
        return jsonResponse({
          ok: true,
          deletedMemberId: memberId,
          state,
        })
      }

      // GET / POST /api/:tenantId/ai/diagnose (Solo Admin Bearer — caché D1 + Gemini Flash + fallback Groq)
      if (
        resource === 'ai' &&
        segments.length === 4 &&
        segments[3] === 'diagnose' &&
        (request.method === 'GET' || request.method === 'POST')
      ) {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const nowMs = Date.now()
        const aiRateKey = `ai_diagnose:${tenantId}`

        const [cachedRow, rateCheck, metricsBundle] = await Promise.all([
          env.DB.prepare(
            `SELECT tenant_id, diagnosis_json, metrics_json, provider, model, generated_at
             FROM ai_diagnoses
             WHERE tenant_id = ?
             LIMIT 1`
          )
            .bind(tenantId)
            .first<AiDiagnosisCacheRow>()
            .catch(() => null),
          checkSlidingWindowLimit(
            env.DB,
            tenantId,
            aiRateKey,
            AI_DIAGNOSE_MAX_PER_HOUR,
            AI_DIAGNOSE_WINDOW_MS,
            nowMs
          ),
          collectAnonymousTenantMetrics(env.DB, tenant, publicSettings, nowMs),
        ])

        const withinHourWindow =
          rateCheck.currentRow !== null &&
          nowMs - Number(rateCheck.currentRow.window_start_ms) < AI_DIAGNOSE_WINDOW_MS
        const hitsThisHour = withinHourWindow ? Number(rateCheck.currentRow?.hits ?? 0) : 0
        const remainingPerHour = Math.max(0, AI_DIAGNOSE_MAX_PER_HOUR - hitsThisHour)

        const parseCachedDiagnosis = (
          row: AiDiagnosisCacheRow | null
        ): AIBusinessDiagnosis | null => {
          if (!row) return null
          const normalized = validateAndNormalizeDiagnosisJson(row.diagnosis_json)
          if (!normalized) return null
          let cachedMetrics: AIDiagnosisMetrics = metricsBundle.metrics
          try {
            const parsedM = JSON.parse(row.metrics_json) as AIDiagnosisMetrics
            if (parsedM && typeof parsedM === 'object' && parsedM.salon) {
              cachedMetrics = parsedM
            }
          } catch {
            // Usar métricas agregadas actuales si el JSON cacheado está incompleto
          }
          return {
            generatedAt: row.generated_at,
            provider: row.provider === 'groq' ? 'groq' : 'gemini',
            model: row.model,
            cached: true,
            ...normalized,
            metrics: cachedMetrics,
          }
        }

        const cachedDiagnosis = parseCachedDiagnosis(cachedRow)

        if (request.method === 'GET') {
          return jsonResponse({
            ok: true,
            cached: cachedDiagnosis !== null,
            diagnosis: cachedDiagnosis,
            metrics: metricsBundle.metrics,
            remainingPerHour,
          })
        }

        const body = await readJsonBody<{ forceRefresh?: boolean }>(request)
        const forceRefresh = body?.forceRefresh === true

        if (!forceRefresh && cachedDiagnosis) {
          const cachedMs = Date.parse(cachedDiagnosis.generatedAt)
          if (Number.isFinite(cachedMs) && nowMs - cachedMs < AI_DIAGNOSE_CACHE_TTL_MS) {
            return jsonResponse({
              ok: true,
              cached: true,
              diagnosis: cachedDiagnosis,
              metrics: metricsBundle.metrics,
              remainingPerHour,
            })
          }
        }

        if (!rateCheck.allowed) {
          const mins = Math.max(1, Math.ceil(rateCheck.retryAfterSeconds / 60))
          return jsonResponse(
            {
              ok: false,
              retryAfterSeconds: rateCheck.retryAfterSeconds,
              remainingPerHour: 0,
              diagnosis: cachedDiagnosis,
              metrics: metricsBundle.metrics,
              error: `Alcanzaste el límite de ${AI_DIAGNOSE_MAX_PER_HOUR} análisis IA por hora para este local. Probá nuevamente en ${mins} ${mins === 1 ? 'minuto' : 'minutos'}.`,
            },
            429,
            { 'Retry-After': String(rateCheck.retryAfterSeconds) }
          )
        }

        const aiRes = await generateRealAiDiagnosis(
          env,
          tenant,
          publicSettings,
          metricsBundle.metrics,
          metricsBundle.categoryPriceStats
        )

        if (!aiRes.ok) {
          return jsonResponse(
            {
              ok: false,
              diagnosis: cachedDiagnosis,
              metrics: metricsBundle.metrics,
              remainingPerHour,
              error: aiRes.error,
            },
            503
          )
        }

        const diagnosis = aiRes.diagnosis
        const diagnosisPayloadJson = JSON.stringify({
          resumenEjecutivo: diagnosis.resumenEjecutivo,
          fortalezas: diagnosis.fortalezas,
          alertasYCuellosDeBotella: diagnosis.alertasYCuellosDeBotella,
          accionesRecomendadas: diagnosis.accionesRecomendadas,
        })

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO ai_diagnoses
              (tenant_id, diagnosis_json, metrics_json, provider, model, generated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(tenant_id) DO UPDATE SET
              diagnosis_json = excluded.diagnosis_json,
              metrics_json = excluded.metrics_json,
              provider = excluded.provider,
              model = excluded.model,
              generated_at = excluded.generated_at`
          ).bind(
            tenantId,
            diagnosisPayloadJson,
            JSON.stringify(metricsBundle.metrics),
            diagnosis.provider,
            diagnosis.model,
            diagnosis.generatedAt
          ),
          buildSlidingWindowUpsert(
            env.DB,
            tenantId,
            aiRateKey,
            'ai_diagnose',
            rateCheck.currentRow,
            AI_DIAGNOSE_WINDOW_MS,
            nowMs
          ),
        ])

        return jsonResponse({
          ok: true,
          cached: false,
          diagnosis,
          metrics: metricsBundle.metrics,
          remainingPerHour: Math.max(0, remainingPerHour - 1),
        })
      }

      // POST /api/:tenantId/club (endpoint legacy compatible; add_points protegido con Admin Bearer)
      if (resource === 'club' && segments.length === 3 && request.method === 'POST') {
        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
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

          const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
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

        const isAdmin = await hasValidAdminToken(request, env, tenant, settingsRow)
        if (existing) {
          const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })
          return jsonResponse({ member: mapClubMemberRow(existing), state })
        }

        const memberId = `mem_${tenantId.slice(0, 3)}_${crypto.randomUUID().slice(0, 10)}`
        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `${cleanName} se sumó a ${tenant.club.name}`
        const favoriteItem = tenant.menu[0]?.name ?? 'Flat White'
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const welcomePoints = Math.max(
          0,
          Math.round(publicSettings.loyaltyConfig.welcomeBonusPoints)
        )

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

        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: isAdmin })
        return jsonResponse(
          { member: createdRow ? mapClubMemberRow(createdRow) : undefined, state },
          201
        )
      }

      // POST /api/:tenantId/alerts/ack (Admin Bearer o Mozo Bearer activo)
      if (
        resource === 'alerts' &&
        segments.length === 4 &&
        segments[3] === 'ack' &&
        request.method === 'POST'
      ) {
        const staffAuth = await resolveStaffAuth(request, env, tenant)
        if (!staffAuth.ok) return staffAuth.response

        const settingsRow = await ensureTenantInitialized(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        const body = await readJsonBody<{ tableNumber?: unknown; alertId?: unknown }>(request)
        const waiterName = staffAuth.role === 'waiter' ? staffAuth.waiter.name : null
        const tableNumber =
          body?.tableNumber !== undefined
            ? parseTableNumber(body.tableNumber, publicSettings.tableCount)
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

        const state = await loadTenantState(env.DB, tenant, env, {
          includeClubMembers: staffAuth.role === 'admin',
        })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/reset (Solo Admin Bearer)
      if (resource === 'reset' && segments.length === 3 && request.method === 'POST') {
        const authErr = await requireAdminAuth(request, env, tenant)
        if (authErr) return authErr

        const settingsRow = await ensureTenantCatalogAndSettings(env.DB, tenant, env)
        const publicSettings = parseTenantPublicSettings(settingsRow, tenant)
        await seedTenantDemo(env.DB, tenant, publicSettings.tableCount)
        const state = await loadTenantState(env.DB, tenant, env, { includeClubMembers: true })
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
