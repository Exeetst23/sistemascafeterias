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
  points: number
  coupon: string
  visits: number
  favorite_item: string
  welcome_coupon_redeemed: number
  last_visit_at: string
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
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}

const VALID_ORDER_STATUSES = new Set<OrderStatus>(['new', 'preparing', 'delivered'])
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['efectivo', 'transferencia', 'tarjeta'])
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
  return jsonResponse({ error: message }, status)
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
            (id, tenant_id, name, whatsapp, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          m.id,
          tenantId,
          m.name,
          m.whatsapp,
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

async function loadTenantState(db: D1Database, rawTenantId: string): Promise<TenantRuntimeState> {
  const tenant = resolveTenant(rawTenantId)
  const tenantId = await ensureTenantInitialized(db, tenant.id)

  const [tablesRes, ordersRes, membersRes, alertsRes] = await db.batch([
    db
      .prepare('SELECT * FROM tables_state WHERE tenant_id = ? ORDER BY table_number ASC')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM orders WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 60')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM club_members WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM live_alerts WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20')
      .bind(tenantId),
  ])

  const tableRows = (tablesRes.results ?? []) as TableRow[]
  const orderRows = (ordersRes.results ?? []) as OrderRow[]
  const memberRows = (membersRes.results ?? []) as ClubMemberRow[]
  const alertRows = (alertsRes.results ?? []) as AlertRow[]

  const orders: Order[] = orderRows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    tableNumber: Number(row.table_number),
    items: parseCartItems(row.items_json),
    total: Number(row.total),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    customerName: row.customer_name ?? undefined,
  }))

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

  const clubMembers: ClubMember[] = memberRows.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    whatsapp: row.whatsapp,
    points: Number(row.points),
    visits: Number(row.visits),
    joinedAt: row.created_at,
    lastVisitAt: row.last_visit_at,
    daysSinceLastVisit: daysSince(row.last_visit_at),
    favoriteItem: row.favorite_item,
    welcomeCouponRedeemed: Number(row.welcome_coupon_redeemed) === 1,
  }))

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
      // GET /api/:tenantId/state
      if (resource === 'state' && segments.length === 3 && request.method === 'GET') {
        const state = await loadTenantState(env.DB, tenantId)
        return jsonResponse(state)
      }

      // POST /api/:tenantId/orders
      if (resource === 'orders' && segments.length === 3 && request.method === 'POST') {
        await ensureTenantInitialized(env.DB, tenantId)
        const body = await readJsonBody<{
          tableNumber?: number
          items?: CartItem[]
          customerName?: string
          id?: string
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

        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE tenant_id = ?')
          .bind(tenantId)
          .first<{ cnt: number }>()
        const nextNum = 101 + Number(countRow?.cnt ?? 0)
        const orderId =
          typeof body.id === 'string' && body.id.trim().length > 3
            ? body.id.trim().slice(0, 40)
            : `ORD-${tenantId.slice(0, 3).toUpperCase()}-${nextNum}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`

        const customerName =
          typeof body.customerName === 'string' && body.customerName.trim().length > 0
            ? body.customerName.trim().slice(0, 80)
            : null

        const existingTable = await env.DB.prepare(
          'SELECT status FROM tables_state WHERE tenant_id = ? AND table_number = ?'
        )
          .bind(tenantId, tableNumber)
          .first<{ status: TableStatus }>()

        const nextTableStatus: TableStatus =
          existingTable?.status === 'calling_waiter' || existingTable?.status === 'requesting_bill'
            ? existingTable.status
            : 'occupied'

        const alertId = `alert_${crypto.randomUUID()}`
        const alertMsg = `Mesa ${tableNumber} envió un pedido (${itemCount} ${itemCount === 1 ? 'ítem' : 'ítems'})`

        await env.DB.batch([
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
        ])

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
        }

        const state = await loadTenantState(env.DB, tenantId)
        return jsonResponse({ order, state }, 201)
      }

      // PATCH/POST/PUT /api/:tenantId/orders/:orderId/status
      if (
        resource === 'orders' &&
        segments.length === 5 &&
        segments[4] === 'status' &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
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

        const state = await loadTenantState(env.DB, tenantId)
        return jsonResponse({ ok: true, state })
      }

      // PATCH/POST/PUT /api/:tenantId/tables/:tableNumber
      if (
        resource === 'tables' &&
        segments.length === 4 &&
        (request.method === 'PATCH' || request.method === 'POST' || request.method === 'PUT')
      ) {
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

        const state = await loadTenantState(env.DB, tenantId)
        return jsonResponse({ ok: true, alert: createdAlert, state })
      }

      // POST /api/:tenantId/club  (registro de socio o suma de puntos)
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
          const delta = Math.max(1, Math.min(500, Math.round(Number(body.pointsDelta) || tenant.club.pointsPerOrder)))
          await env.DB.prepare(
            `UPDATE club_members
             SET points = points + ?, visits = visits + 1, last_visit_at = ?
             WHERE id = ? AND tenant_id = ?`
          )
            .bind(delta, now, body.memberId, tenantId)
            .run()

          const state = await loadTenantState(env.DB, tenantId)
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

        if (existing) {
          const state = await loadTenantState(env.DB, tenantId)
          const matched = state.clubMembers.find((m) => m.id === existing.id)
          return jsonResponse({ member: matched, state })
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
              (id, tenant_id, name, whatsapp, points, coupon, visits, favorite_item, welcome_coupon_redeemed, last_visit_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?)`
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

        const state = await loadTenantState(env.DB, tenantId)
        const member = state.clubMembers.find((m) => m.id === memberId)
        return jsonResponse({ member, state }, 201)
      }

      // POST /api/:tenantId/alerts/ack
      if (
        resource === 'alerts' &&
        segments.length === 4 &&
        segments[3] === 'ack' &&
        request.method === 'POST'
      ) {
        await env.DB.prepare('UPDATE live_alerts SET acknowledged = 1 WHERE tenant_id = ?')
          .bind(tenantId)
          .run()
        const state = await loadTenantState(env.DB, tenantId)
        return jsonResponse({ ok: true, state })
      }

      // POST /api/:tenantId/reset
      if (resource === 'reset' && segments.length === 3 && request.method === 'POST') {
        await seedTenantDemo(env.DB, tenantId)
        const state = await loadTenantState(env.DB, tenantId)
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
