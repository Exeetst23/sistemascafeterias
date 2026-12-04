import { resolveTenant } from '../src/config/tenants'
import type {
  CartItem,
  ClubMember,
  LiveAlert,
  Order,
  OrderStatus,
  PaymentMethod,
  TableState,
  TableStatus,
  TenantConfig,
  TenantRuntimeState,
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
  created_at: string
}

interface AlertRow {
  id: string
  tenant_id: string
  type: LiveAlert['type']
  table_number: number | null
  message: string
  acknowledged: number
  created_at: string
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Pin, X-Club-Session',
  'Cache-Control': 'no-store',
}

const VALID_ORDER_STATUSES = new Set<OrderStatus>(['new', 'preparing', 'delivered'])
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['efectivo', 'transferencia', 'tarjeta'])
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const OTP_EXPIRY_MINUTES = 10

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia / QR',
  tarjeta: 'Tarjeta Débito/Crédito',
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  })
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ ok: false, error: message }, status)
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

async function verifyAdminPinValue(
  provided: string | null | undefined,
  expectedPin: string
): Promise<boolean> {
  if (typeof provided !== 'string') return false
  const trimmed = provided.trim()
  if (trimmed.length === 0) return false
  return timingSafeEqualString(trimmed, expectedPin)
}

async function hasValidAdminHeader(request: Request, tenant: TenantConfig): Promise<boolean> {
  return verifyAdminPinValue(request.headers.get('X-Admin-Pin'), tenant.adminPin)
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

async function seedTenantDemo(db: D1Database, rawTenantId: string): Promise<void> {
  const tenant = resolveTenant(rawTenantId)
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
      points: 80,
      visits: 7,
      joinedDaysAgo: 95,
      lastVisitDaysAgo: 3,
      favoriteItem: 'Flat White',
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-2`,
      name: 'Luciano Benítez',
      whatsapp: '+54 9 3482 612044',
      email: 'luciano.benitez@gmail.com',
      points: 60,
      visits: 5,
      joinedDaysAgo: 120,
      lastVisitDaysAgo: 36,
      favoriteItem: 'Tostón de Palta y Huevo Revuelto',
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-3`,
      name: 'Sofía Nardelli',
      whatsapp: '+54 9 3482 409812',
      email: 'sofia.nardelli@gmail.com',
      points: 40,
      visits: 3,
      joinedDaysAgo: 88,
      lastVisitDaysAgo: 42,
      favoriteItem: 'Bowl de Yogur Griego con Frutas y Granola',
      redeemed: 0,
    },
    {
      id: `${tenantId}-mem-4`,
      name: 'Martín Sponton',
      whatsapp: '+54 9 3482 587321',
      email: 'martin.sponton@gmail.com',
      points: 100,
      visits: 9,
      joinedDaysAgo: 140,
      lastVisitDaysAgo: 1,
      favoriteItem: 'Capuchino Bohemia',
      redeemed: 1,
    },
    {
      id: `${tenantId}-mem-5`,
      name: 'Valentina Cian',
      whatsapp: '+54 9 3482 663109',
      email: 'valentina.cian@gmail.com',
      points: 20,
      visits: 2,
      joinedDaysAgo: 64,
      lastVisitDaysAgo: 33,
      favoriteItem: 'Jugo Natural de Zanahoria y Naranja',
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

async function ensureTenantInitialized(db: D1Database, rawTenantId: string): Promise<string> {
  const tenant = resolveTenant(rawTenantId)
  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM tables_state WHERE tenant_id = ?')
    .bind(tenant.id)
    .first<{ cnt: number }>()

  if (!countRow || Number(countRow.cnt) === 0) {
    await seedTenantDemo(db, tenant.id)
  }
  return tenant.id
}

async function loadTenantState(
  db: D1Database,
  rawTenantId: string,
  options?: { includeClubMembers?: boolean }
): Promise<TenantRuntimeState> {
  const tenant = resolveTenant(rawTenantId)
  const tenantId = await ensureTenantInitialized(db, tenant.id)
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
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const url = new URL(request.url)
    const segments = url.pathname.split('/').filter(Boolean)

    if (segments[0] !== 'api' || segments.length < 3) {
      return errorResponse('Ruta de API no encontrada', 404)
    }

    const rawTenantId = decodeURIComponent(segments[1]).toLowerCase()
    const tenant = resolveTenant(rawTenantId)
    const tenantId = tenant.id
    const resource = segments[2]

    try {
      // POST /api/:tenantId/admin/verify-pin
      if (
        resource === 'admin' &&
        segments.length === 4 &&
        segments[3] === 'verify-pin' &&
        request.method === 'POST'
      ) {
        const body = await readJsonBody<{ pin?: string }>(request)
        const candidatePin =
          typeof body?.pin === 'string' && body.pin.trim().length > 0
            ? body.pin
            : request.headers.get('X-Admin-Pin')

        const valid = await verifyAdminPinValue(candidatePin, tenant.adminPin)
        if (!valid) {
          return jsonResponse({ ok: false, error: 'PIN incorrecto' }, 401)
        }
        return jsonResponse({ ok: true })
      }

      // GET /api/:tenantId/state
      if (resource === 'state' && segments.length === 3 && request.method === 'GET') {
        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse(state)
      }

      // POST /api/:tenantId/orders (público; suma puntos automáticos si hay sesión verificada)
      if (resource === 'orders' && segments.length === 3 && request.method === 'POST') {
        await ensureTenantInitialized(env.DB, tenantId)
        const body = await readJsonBody<{
          tableNumber?: number
          items?: CartItem[]
          customerName?: string
          id?: string
          clubSessionToken?: string
        }>(request)

        if (!body || !Array.isArray(body.items) || body.items.length === 0) {
          return errorResponse('El pedido debe incluir al menos un producto.')
        }

        const tableNumber = Number(body.tableNumber)
        if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 30) {
          return errorResponse('Número de mesa inválido.')
        }

        const sanitizedItems: CartItem[] = body.items
          .filter((item) => item && typeof item.name === 'string' && Number(item.quantity) > 0)
          .map((item) => ({
            cartKey: String(item.cartKey || item.menuItemId || crypto.randomUUID()),
            menuItemId: String(item.menuItemId || ''),
            name: item.name.trim().slice(0, 140),
            unitPrice: Math.max(0, Math.round(Number(item.unitPrice) || 0)),
            quantity: Math.min(50, Math.max(1, Math.round(Number(item.quantity) || 1))),
            image: typeof item.image === 'string' ? item.image : '',
            options: Array.isArray(item.options) ? item.options : [],
            notes: typeof item.notes === 'string' ? item.notes.trim().slice(0, 240) : '',
          }))

        if (sanitizedItems.length === 0) {
          return errorResponse('Los productos del pedido no son válidos.')
        }

        const total = sanitizedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
        const itemCount = sanitizedItems.reduce((sum, item) => sum + item.quantity, 0)
        const now = new Date().toISOString()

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
        const orderId =
          typeof body.id === 'string' && body.id.trim().length > 3
            ? body.id.trim().slice(0, 40)
            : `ORD-${tenantId.slice(0, 3).toUpperCase()}-${nextNum}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`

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
        const alertMsg = `Mesa ${tableNumber} envió un pedido (${itemCount} ${itemCount === 1 ? 'ítem' : 'ítems'})`

        const batchStatements: D1PreparedStatement[] = [
          env.DB.prepare(
            `INSERT INTO orders (id, tenant_id, table_number, items_json, total, status, customer_name, is_closed, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'new', ?, 0, ?, ?)`
          ).bind(
            orderId,
            tenantId,
            tableNumber,
            JSON.stringify(sanitizedItems),
            total,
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
        ]

        let pointsEarned: number | undefined
        let updatedMember: ClubMember | undefined

        if (matchedMemberRow) {
          pointsEarned = total >= 1000 ? Math.floor(total / 1000) : 0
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
          items: sanitizedItems,
          total,
          status: 'new',
          createdAt: now,
          updatedAt: now,
          customerName: customerName ?? undefined,
          ...(pointsEarned !== undefined ? { pointsEarned } : {}),
        }

        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse(
          {
            order,
            ...(pointsEarned !== undefined ? { pointsEarned } : {}),
            ...(updatedMember ? { member: updatedMember } : {}),
            state,
          },
          201
        )
      }

      // PATCH/POST/PUT /api/:tenantId/orders/:orderId/status (Protegido con X-Admin-Pin)
      if (
        resource === 'orders' &&
        segments.length === 5 &&
        segments[4] === 'status' &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        const orderId = decodeURIComponent(segments[3])
        const body = await readJsonBody<{ status?: OrderStatus }>(request)
        if (!body?.status || !VALID_ORDER_STATUSES.has(body.status)) {
          return errorResponse('Estado de comanda inválido.')
        }

        const now = new Date().toISOString()
        await env.DB.prepare(
          'UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?'
        )
          .bind(body.status, now, orderId, tenantId)
          .run()

        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/salon/:tableNumber/call-waiter (Público, sin PIN)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'call-waiter' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenantId)
        const tableNumber = Number(segments[3])
        if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 30) {
          return errorResponse('Número de mesa inválido.')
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

        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // POST /api/:tenantId/salon/:tableNumber/request-bill (Público, sin PIN)
      if (
        resource === 'salon' &&
        segments.length === 5 &&
        segments[4] === 'request-bill' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenantId)
        const tableNumber = Number(segments[3])
        if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 30) {
          return errorResponse('Número de mesa inválido.')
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

        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // PATCH/POST/PUT /api/:tenantId/tables/:tableNumber (100% Protegido con X-Admin-Pin)
      if (
        resource === 'tables' &&
        segments.length === 4 &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        await ensureTenantInitialized(env.DB, tenantId)
        const tableNumber = Number(segments[3])
        if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 30) {
          return errorResponse('Número de mesa inválido.')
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

        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // POST /api/:tenantId/club/send-code (2FA por Email via Google Apps Script / Resend + Smart Fallback)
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

        const code = generateSixDigitOtp()
        const now = new Date().toISOString()
        const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60_000).toISOString()
        const otpId = `otp_${crypto.randomUUID()}`

        await env.DB.prepare(
          `INSERT INTO otp_codes (id, tenant_id, email, name, whatsapp, code, expires_at, consumed, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
        )
          .bind(otpId, tenantId, normalizedEmail, cleanName, cleanWhatsapp || null, code, expiresAt, now)
          .run()

        const emailHtml = buildOtpEmailHtml(tenant, cleanName, code)
        const appsScriptUrl =
          typeof env.APPS_SCRIPT_MAIL_URL === 'string' ? env.APPS_SCRIPT_MAIL_URL.trim() : ''

        if (appsScriptUrl) {
          try {
            const scriptRes = await fetch(appsScriptUrl, {
              method: 'POST',
              redirect: 'follow',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                secret: 'BOHEMIA_2026_SECRET',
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
                from: 'Bohemia Café <onboarding@resend.dev>',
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
            event: 'resend_fallback',
            status: 0,
            reason: 'no_api_key',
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

      // POST /api/:tenantId/club/verify-code
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'verify-code' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenantId)
        const body = await readJsonBody<{ email?: string; code?: string }>(request)
        const normalizedEmail = (body?.email ?? '').trim().toLowerCase()
        const cleanCode = (body?.code ?? '').replace(/\D/g, '').trim()

        if (!EMAIL_REGEX.test(normalizedEmail) || cleanCode.length !== 6) {
          return errorResponse('Ingresá tu email y el código de 6 dígitos.')
        }

        const otpRow = await env.DB.prepare(
          `SELECT * FROM otp_codes
           WHERE tenant_id = ? AND lower(email) = ? AND code = ? AND consumed = 0
           ORDER BY created_at DESC
           LIMIT 1`
        )
          .bind(tenantId, normalizedEmail, cleanCode)
          .first<OtpCodeRow>()

        if (!otpRow) {
          return errorResponse('El código ingresado es incorrecto o ya fue utilizado.')
        }

        if (new Date(otpRow.expires_at).getTime() < Date.now()) {
          return errorResponse('El código venció. Pedí un código nuevo para continuar.')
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
          statements.push(
            env.DB.prepare(
              `INSERT INTO club_members
                (id, tenant_id, name, whatsapp, email, session_token, verified, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 1, 20, ?, 1, ?, 0, ?, ?)`
            ).bind(
              memberId,
              tenantId,
              finalName,
              finalWhatsapp,
              normalizedEmail,
              sessionToken,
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

        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse({
          ok: true,
          sessionToken,
          member: mapClubMemberRow(refreshedRow),
          state,
        })
      }

      // GET /api/:tenantId/club/me (Autenticado vía X-Club-Session)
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

      // POST /api/:tenantId/club/redeem (Canje real de premios a comanda $0 en D1)
      if (
        resource === 'club' &&
        segments.length === 4 &&
        segments[3] === 'redeem' &&
        request.method === 'POST'
      ) {
        await ensureTenantInitialized(env.DB, tenantId)
        const body = await readJsonBody<{
          sessionToken?: string
          rewardId?: string
          tableNumber?: number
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

        const reward = tenant.club.rewards.find((r) => r.id === body?.rewardId)
        if (!reward) {
          return errorResponse('Premio no encontrado.')
        }

        if (Number(memberRow.points) < reward.pointsCost) {
          return errorResponse('Te faltan puntos para canjear este premio')
        }

        const parsedTable = Number(body?.tableNumber)
        const tableNumber =
          Number.isInteger(parsedTable) && parsedTable >= 1 && parsedTable <= 30 ? parsedTable : 4

        const now = new Date().toISOString()

        // Descuento atómico con guarda points >= pointsCost para evitar doble canje concurrente
        const deductRes = await env.DB.prepare(
          `UPDATE club_members
           SET points = points - ?, last_visit_at = ?
           WHERE id = ? AND tenant_id = ? AND points >= ?`
        )
          .bind(reward.pointsCost, now, memberRow.id, tenantId, reward.pointsCost)
          .run()

        if (!deductRes.meta || Number(deductRes.meta.changes) === 0) {
          return errorResponse('Te faltan puntos para canjear este premio')
        }

        const existingTable = await env.DB.prepare(
          'SELECT status FROM tables_state WHERE tenant_id = ? AND table_number = ?'
        )
          .bind(tenantId, tableNumber)
          .first<{ status: TableStatus }>()

        const nextTableStatus: TableStatus =
          !existingTable || existingTable.status === 'free' ? 'occupied' : existingTable.status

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
        ])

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

        const isAdmin = await hasValidAdminHeader(request, tenant)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse(
          {
            ok: true,
            order,
            member: updatedMemberRow
              ? mapClubMemberRow(updatedMemberRow)
              : mapClubMemberRow({
                  ...memberRow,
                  points: Number(memberRow.points) - reward.pointsCost,
                  last_visit_at: now,
                }),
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
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        await ensureTenantInitialized(env.DB, tenantId)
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
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        await ensureTenantInitialized(env.DB, tenantId)
        const memberId = decodeURIComponent(segments[4])
        const body = await readJsonBody<{ pointsDelta?: number; reason?: string }>(request)
        const rawDelta = Math.round(Number(body?.pointsDelta))

        if (!Number.isFinite(rawDelta) || rawDelta === 0) {
          return errorResponse('Indicá una cantidad válida de puntos para ajustar.')
        }

        const delta = Math.max(-1000, Math.min(1000, rawDelta))

        const existing = await env.DB.prepare(
          'SELECT * FROM club_members WHERE id = ? AND tenant_id = ? LIMIT 1'
        )
          .bind(memberId, tenantId)
          .first<ClubMemberRow>()

        if (!existing) {
          return errorResponse('Socio no encontrado.', 404)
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

        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
        return jsonResponse({
          ok: true,
          member: updatedRow ? mapClubMemberRow(updatedRow) : undefined,
          state,
        })
      }

      // POST /api/:tenantId/club (endpoint legacy compatible; add_points protegido con X-Admin-Pin)
      if (resource === 'club' && segments.length === 3 && request.method === 'POST') {
        await ensureTenantInitialized(env.DB, tenantId)
        const body = await readJsonBody<{
          action?: 'register' | 'add_points'
          id?: string
          name?: string
          whatsapp?: string
          memberId?: string
          pointsDelta?: number
        }>(request)

        if (!body) {
          return errorResponse('Datos de Club inválidos.')
        }

        const now = new Date().toISOString()

        if (body.action === 'add_points' && body.memberId) {
          if (!(await hasValidAdminHeader(request, tenant))) {
            return unauthorizedAdminResponse()
          }
          const delta = Math.max(
            1,
            Math.min(500, Math.round(Number(body.pointsDelta) || tenant.club.pointsPerOrder))
          )
          await env.DB.prepare(
            `UPDATE club_members
             SET points = points + ?, visits = visits + 1, last_visit_at = ?
             WHERE id = ? AND tenant_id = ?`
          )
            .bind(delta, now, body.memberId, tenantId)
            .run()

          const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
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

        const isAdmin = await hasValidAdminHeader(request, tenant)
        if (existing) {
          const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
          return jsonResponse({ member: mapClubMemberRow(existing), state })
        }

        const memberId =
          typeof body.id === 'string' && body.id.trim().length > 3
            ? body.id.trim().slice(0, 40)
            : `mem_${crypto.randomUUID().slice(0, 12)}`
        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `${cleanName} se sumó a ${tenant.club.name}`
        const favoriteItem = tenant.menu[0]?.name ?? 'Flat White'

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
            tenant.club.pointsPerOrder,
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

        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: isAdmin })
        return jsonResponse(
          { member: createdRow ? mapClubMemberRow(createdRow) : undefined, state },
          201
        )
      }

      // POST /api/:tenantId/alerts/ack (Protegido con X-Admin-Pin)
      if (
        resource === 'alerts' &&
        segments.length === 4 &&
        segments[3] === 'ack' &&
        request.method === 'POST'
      ) {
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        await env.DB.prepare('UPDATE live_alerts SET acknowledged = 1 WHERE tenant_id = ?')
          .bind(tenantId)
          .run()
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/reset (Protegido con X-Admin-Pin)
      if (resource === 'reset' && segments.length === 3 && request.method === 'POST') {
        if (!(await hasValidAdminHeader(request, tenant))) {
          return unauthorizedAdminResponse()
        }

        await seedTenantDemo(env.DB, tenantId)
        const state = await loadTenantState(env.DB, tenantId, { includeClubMembers: true })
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
