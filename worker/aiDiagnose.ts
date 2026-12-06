import type {
  AIActionImpact,
  AIBusinessDiagnosis,
  AIBusinessRecommendedAction,
  AIDiagnosisHourlyPoint,
  AIDiagnosisMetrics,
  CartItem,
  MenuCategoryId,
  OrderStatus,
  PaymentMethod,
  TableStatus,
  TenantConfig,
  TenantPublicSettings,
} from '../src/types/domain'

export interface AiProviderEnv {
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
  GROQ_API_KEY?: string
}

interface OrderAggregateRow {
  total: number
  status: OrderStatus
  items_json: string
  payment_method: PaymentMethod | null
  handled_by_waiter: string | null
  is_closed: number
  created_at: string
}

interface MenuAggregateRow {
  id: string
  name: string
  category: MenuCategoryId
  price: number
  in_stock: number
}

interface TableAggregateRow {
  table_number: number
  status: TableStatus
}

interface ClubAnonymousRow {
  verified: number
  last_visit_at: string
}

interface WaiterAggregateRow {
  name: string
  active: number
}

export interface ParsedAiDiagnosisPayload {
  resumenEjecutivo: string
  fortalezas: string[]
  alertasYCuellosDeBotella: string[]
  accionesRecomendadas: AIBusinessRecommendedAction[]
}

const AR_OFFSET_MS = -3 * 60 * 60_000 // UTC-3 (Argentina)
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60_000
const INACTIVE_DAYS_THRESHOLD = 30
const AI_REQUEST_TIMEOUT_MS = 18_000

const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const

const GROQ_FALLBACK_MODEL = 'llama-3.3-70b-versatile'

const CATEGORY_LABELS: Record<MenuCategoryId, string> = {
  cafeteria: 'Cafetería',
  jugos: 'Jugos y Bebidas',
  dulce: 'Pastelería / Dulce',
  salado: 'Cocina / Salado',
}

function toArgentinaDate(isoOrMs: string | number): Date {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs)
  const safeMs = Number.isFinite(ms) ? ms : Date.now()
  return new Date(safeMs + AR_OFFSET_MS)
}

function toArgentinaDateKey(isoOrMs: string | number): string {
  const d = toArgentinaDate(isoOrMs)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseOrderItems(raw: string): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CartItem[]) : []
  } catch {
    return []
  }
}

function formatHourBand(hour: number): string {
  const next = (hour + 2) % 24
  return `${String(hour).padStart(2, '0')}:00 a ${String(next).padStart(2, '0')}:00`
}

/**
 * Recopila métricas estrictamente agregadas y anónimas desde D1 para un tenant.
 * NUNCA selecciona emails, teléfonos ni nombres de clientes del Club (cero PII).
 */
export async function collectAnonymousTenantMetrics(
  db: D1Database,
  tenant: TenantConfig,
  settings: TenantPublicSettings,
  nowMs = Date.now()
): Promise<{ metrics: AIDiagnosisMetrics; categoryPriceStats: Record<string, { count: number; min: number; avg: number; max: number }> }> {
  const tenantId = tenant.id
  const nowIso = new Date(nowMs).toISOString()
  const sevenDaysAgoIso = new Date(nowMs - SEVEN_DAYS_MS).toISOString()
  const todayArKey = toArgentinaDateKey(nowMs)

  const [ordersRes, menuRes, tablesRes, clubRes, waitersRes] = await Promise.all([
    db
      .prepare(
        `SELECT total, status, items_json, payment_method, handled_by_waiter, is_closed, created_at
         FROM orders
         WHERE tenant_id = ? AND created_at >= ?
         ORDER BY created_at DESC
         LIMIT 1000`
      )
      .bind(tenantId, sevenDaysAgoIso)
      .all<OrderAggregateRow>(),
    db
      .prepare(
        `SELECT id, name, category, price, in_stock
         FROM menu_items
         WHERE tenant_id = ?
         ORDER BY sort_order ASC, name ASC`
      )
      .bind(tenantId)
      .all<MenuAggregateRow>(),
    db
      .prepare(
        `SELECT table_number, status
         FROM tables_state
         WHERE tenant_id = ? AND table_number <= ?`
      )
      .bind(tenantId, settings.tableCount)
      .all<TableAggregateRow>(),
    // ESTRICTAMENTE SIN PII: solo verified y last_visit_at
    db
      .prepare(
        `SELECT verified, last_visit_at
         FROM club_members
         WHERE tenant_id = ?`
      )
      .bind(tenantId)
      .all<ClubAnonymousRow>(),
    db
      .prepare(
        `SELECT name, active
         FROM waiters
         WHERE tenant_id = ?`
      )
      .bind(tenantId)
      .all<WaiterAggregateRow>(),
  ])

  const orders = ordersRes.results ?? []
  const menuRows = menuRes.results ?? []
  const tables = tablesRes.results ?? []
  const clubRows = clubRes.results ?? []
  const waiters = waitersRes.results ?? []

  let shiftRevenue = 0
  let shiftOrdersCount = 0
  let shiftPaidOrdersCount = 0

  let last7dRevenue = 0
  let last7dOrdersCount = 0
  let last7dPaidOrdersCount = 0

  let efectivo = 0
  let transferenciaTarjeta = 0
  let canjesClubCero = 0

  const productStats = new Map<string, { name: string; units: number; revenue: number }>()
  const soldIds = new Set<string>()
  const soldNamesLower = new Set<string>()
  const hourlyMap = new Map<number, { orders: number; revenue: number }>()
  const waiterMap = new Map<string, number>()

  for (const w of waiters) {
    if (w.active === 1) {
      waiterMap.set(w.name.trim(), 0)
    }
  }

  let pendingOrdersNow = 0

  for (const order of orders) {
    const total = Number(order.total) || 0
    const isRedemption = total === 0
    const isToday = toArgentinaDateKey(order.created_at) === todayArKey

    last7dOrdersCount += 1
    if (isRedemption) {
      canjesClubCero += 1
    } else {
      last7dRevenue += total
      last7dPaidOrdersCount += 1
      if (order.payment_method === 'transferencia' || order.payment_method === 'tarjeta') {
        transferenciaTarjeta += total
      } else if (order.payment_method === 'efectivo') {
        efectivo += total
      } else if (order.is_closed === 1) {
        efectivo += total
      }
    }

    if (isToday) {
      shiftOrdersCount += 1
      if (!isRedemption) {
        shiftRevenue += total
        shiftPaidOrdersCount += 1
      }
    }

    if (order.is_closed === 0 && order.status !== 'delivered') {
      pendingOrdersNow += 1
    }

    if (order.status === 'delivered' && order.handled_by_waiter) {
      const waiterKey = order.handled_by_waiter.trim()
      if (waiterKey) {
        waiterMap.set(waiterKey, (waiterMap.get(waiterKey) ?? 0) + 1)
      }
    }

    const arDate = toArgentinaDate(order.created_at)
    const hour = arDate.getUTCHours()
    const bucket = hourlyMap.get(hour) ?? { orders: 0, revenue: 0 }
    bucket.orders += 1
    bucket.revenue += total
    hourlyMap.set(hour, bucket)

    const items = parseOrderItems(order.items_json)
    for (const item of items) {
      if (!item || typeof item.name !== 'string') continue
      const qty = Math.max(1, Number(item.quantity) || 1)
      const unitPrice = Math.max(0, Number(item.unitPrice) || 0)
      if (!isRedemption) {
        if (typeof item.menuItemId === 'string' && item.menuItemId) {
          soldIds.add(item.menuItemId)
        }
        soldNamesLower.add(item.name.trim().toLowerCase())
        const key = item.name.trim()
        const existing = productStats.get(key) ?? { name: key, units: 0, revenue: 0 }
        existing.units += qty
        existing.revenue += qty * unitPrice
        productStats.set(key, existing)
      }
    }
  }

  const topProducts = Array.from(productStats.values())
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, 5)

  const outOfStockProducts = menuRows
    .filter((m) => Number(m.in_stock) === 0)
    .map((m) => m.name)

  const zeroRotationProducts = menuRows
    .filter(
      (m) =>
        Number(m.in_stock) === 1 &&
        !soldIds.has(m.id) &&
        !soldNamesLower.has(m.name.trim().toLowerCase())
    )
    .map((m) => m.name)
    .slice(0, 10)

  // Distribución horaria en bloques de 2 horas (08h a 22h)
  const bandHours = [8, 10, 12, 14, 16, 18, 20]
  const hourlyDistribution: AIDiagnosisHourlyPoint[] = bandHours.map((startHour) => {
    const b1 = hourlyMap.get(startHour) ?? { orders: 0, revenue: 0 }
    const b2 = hourlyMap.get(startHour + 1) ?? { orders: 0, revenue: 0 }
    return {
      hour: `${String(startHour).padStart(2, '0')}h`,
      orders: b1.orders + b2.orders,
      revenue: b1.revenue + b2.revenue,
    }
  })

  // Franja horaria pico
  let peakStartHour = -1
  let peakOrders = 0
  for (let h = 0; h < 24; h += 2) {
    const count = (hourlyMap.get(h)?.orders ?? 0) + (hourlyMap.get(h + 1)?.orders ?? 0)
    if (count > peakOrders) {
      peakOrders = count
      peakStartHour = h
    }
  }
  const peakHourBand =
    peakStartHour >= 0 && peakOrders > 0
      ? `${formatHourBand(peakStartHour)} (${peakOrders} ${peakOrders === 1 ? 'comanda' : 'comandas'})`
      : 'Sin suficientes comandas aún'

  const waiterDeliveries = Array.from(waiterMap.entries())
    .map(([waiter, delivered]) => ({ waiter, delivered }))
    .sort((a, b) => b.delivered - a.delivered)

  let verifiedMembers = 0
  let inactive30d = 0
  for (const row of clubRows) {
    if (Number(row.verified) === 1) verifiedMembers += 1
    const lastMs = Date.parse(row.last_visit_at)
    const daysSince = Number.isFinite(lastMs)
      ? Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000))
      : 0
    if (daysSince >= INACTIVE_DAYS_THRESHOLD) {
      inactive30d += 1
    }
  }

  const activeTablesNow = tables.filter((t) => t.status !== 'free').length

  const categoryPriceStats: Record<string, { count: number; min: number; avg: number; max: number }> = {}
  const catAccumulator = new Map<string, number[]>()
  let totalMenuPrice = 0
  for (const m of menuRows) {
    const p = Number(m.price) || 0
    totalMenuPrice += p
    const catLabel = CATEGORY_LABELS[m.category] ?? m.category
    const arr = catAccumulator.get(catLabel) ?? []
    arr.push(p)
    catAccumulator.set(catLabel, arr)
  }
  for (const [cat, prices] of catAccumulator.entries()) {
    const sum = prices.reduce((acc, v) => acc + v, 0)
    categoryPriceStats[cat] = {
      count: prices.length,
      min: Math.min(...prices),
      avg: Math.round(sum / Math.max(1, prices.length)),
      max: Math.max(...prices),
    }
  }

  const avgMenuPrice = menuRows.length > 0 ? Math.round(totalMenuPrice / menuRows.length) : 0

  const metrics: AIDiagnosisMetrics = {
    generatedAt: nowIso,
    shiftRevenue,
    shiftOrdersCount,
    shiftAverageTicket:
      shiftPaidOrdersCount > 0 ? Math.round(shiftRevenue / shiftPaidOrdersCount) : 0,
    last7dRevenue,
    last7dOrdersCount,
    last7dAverageTicket:
      last7dPaidOrdersCount > 0 ? Math.round(last7dRevenue / last7dPaidOrdersCount) : 0,
    paymentBreakdown: {
      efectivo,
      transferenciaTarjeta,
      canjesClubCero,
    },
    topProducts,
    zeroRotationProducts,
    outOfStockProducts,
    peakHourBand,
    hourlyDistribution,
    waiterDeliveries,
    clubAnonymous: {
      totalMembers: clubRows.length,
      verifiedMembers,
      inactive30d,
      redemptions7d: canjesClubCero,
      arsPerPoint: settings.loyaltyConfig.arsPerPoint,
      welcomeBonusPoints: settings.loyaltyConfig.welcomeBonusPoints,
      rewardsCount: settings.loyaltyConfig.rewards.length,
    },
    salon: {
      tableCount: settings.tableCount,
      activeTablesNow,
      pendingOrdersNow,
      catalogCount: menuRows.length,
      avgMenuPrice,
    },
  }

  return { metrics, categoryPriceStats }
}

function buildConsultantPrompts(
  tenant: TenantConfig,
  settings: TenantPublicSettings,
  metrics: AIDiagnosisMetrics,
  categoryPriceStats: Record<string, { count: number; min: number; avg: number; max: number }>
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `Sos un consultor gastronómico senior especializado en cafeterías de especialidad y pastelería artesanal en Argentina.
Hablás en español rioplatense profesional, directo, concreto y accionable — cero relleno, cero frases genéricas de marketing.
Basás cada observación estrictamente en los datos agregados y anónimos recibidos (precios en ARS).
Si todavía hay pocos o cero pedidos en el turno/semana, analizás en profundidad la estructura de precios de la carta por categoría, la relación de puntos/premios del Club de fidelización y la capacidad del salón (${settings.tableCount} mesas) para dar recomendaciones de arranque concretas.

DEVOLVÉ ÚNICAMENTE UN OBJETO JSON VÁLIDO con exactamente esta estructura:
{
  "resumenEjecutivo": "2 oraciones claras y concretas sobre el estado actual del salón, la caja y la oportunidad principal.",
  "fortalezas": ["Hallazgo positivo 1 con cifra real", "Hallazgo positivo 2 con cifra real"],
  "alertasYCuellosDeBotella": ["Riesgo o cuello de botella 1 con dato real", "Riesgo o cuello de botella 2 con dato real"],
  "accionesRecomendadas": [
    { "titulo": "Acción concreta 1", "detalle": "Cómo ejecutarla hoy en el bar con precios/datos reales.", "impacto": "Alto" },
    { "titulo": "Acción concreta 2", "detalle": "Cómo ejecutarla hoy en el bar.", "impacto": "Alto" },
    { "titulo": "Acción concreta 3", "detalle": "Cómo ejecutarla hoy en el bar.", "impacto": "Medio" }
  ]
}
Reglas estrictas:
- "fortalezas": entre 2 y 3 ítems.
- "alertasYCuellosDeBotella": entre 2 y 3 ítems.
- "accionesRecomendadas": exactamente 3 ítems, con "impacto" estrictamente "Alto" o "Medio".`

  const rewardsSummary = settings.loyaltyConfig.rewards.map((r) => ({
    premio: r.title,
    puntos: r.pointsCost,
    gastoEquivalenteARS: r.pointsCost * settings.loyaltyConfig.arsPerPoint,
  }))

  // Payload 100% anónimo (sin emails, sin teléfonos, sin nombres de clientes)
  const anonymousPayload = {
    comercio: {
      nombre: tenant.name,
      ciudad: tenant.city,
      mesasTotales: metrics.salon.tableCount,
      mesasOcupadasAhora: metrics.salon.activeTablesNow,
      comandasPendientesAhora: metrics.salon.pendingOrdersNow,
    },
    caja: {
      turnoHoy: {
        facturacionARS: metrics.shiftRevenue,
        comandas: metrics.shiftOrdersCount,
        ticketPromedioARS: metrics.shiftAverageTicket,
      },
      ultimos7Dias: {
        facturacionARS: metrics.last7dRevenue,
        comandas: metrics.last7dOrdersCount,
        ticketPromedioARS: metrics.last7dAverageTicket,
        mediosDePagoARS: {
          efectivo: metrics.paymentBreakdown.efectivo,
          transferenciaOTarjeta: metrics.paymentBreakdown.transferenciaTarjeta,
          canjesClubCeroCantidad: metrics.paymentBreakdown.canjesClubCero,
        },
      },
    },
    cartaYStock: {
      totalProductos: metrics.salon.catalogCount,
      precioPromedioCartaARS: metrics.salon.avgMenuPrice,
      estructuraPorCategoriaARS: categoryPriceStats,
      top5Vendidos7d: metrics.topProducts,
      productosSinRotacion7d: metrics.zeroRotationProducts,
      productosSinStockAhora: metrics.outOfStockProducts,
    },
    operacionSalon: {
      franjaPico7d: metrics.peakHourBand,
      distribucionHoraria7d: metrics.hourlyDistribution,
      entregasPorMozo7d: metrics.waiterDeliveries,
    },
    clubFidelizacionAnonimo: {
      nombreClub: tenant.club.name,
      sociosTotales: metrics.clubAnonymous.totalMembers,
      sociosVerificados: metrics.clubAnonymous.verifiedMembers,
      sociosInactivosMas30Dias: metrics.clubAnonymous.inactive30d,
      canjesUltimos7Dias: metrics.clubAnonymous.redemptions7d,
      pesosPorPuntoARS: metrics.clubAnonymous.arsPerPoint,
      puntosBienvenida: metrics.clubAnonymous.welcomeBonusPoints,
      premiosConfigurados: rewardsSummary,
    },
  }

  const userPrompt = `Analizá este resumen estadístico agregado y anónimo del local y devolvé el JSON de diagnóstico ejecutivo:\n${JSON.stringify(anonymousPayload, null, 2)}`

  return { systemPrompt, userPrompt }
}

function stripJsonFences(rawText: string): string {
  const trimmed = rawText.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fenced && fenced[1]) return fenced[1].trim()
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1)
  }
  return trimmed
}

export function validateAndNormalizeDiagnosisJson(rawText: string): ParsedAiDiagnosisPayload | null {
  try {
    const parsed = JSON.parse(stripJsonFences(rawText)) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null

    const resumen =
      typeof parsed.resumenEjecutivo === 'string' ? parsed.resumenEjecutivo.trim() : ''
    if (resumen.length < 20) return null

    const cleanStringList = (val: unknown, minLen: number, maxLen: number): string[] => {
      if (!Array.isArray(val)) return []
      return val
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => item.length >= 8)
        .slice(0, maxLen)
        .slice(0, Math.max(minLen, maxLen))
    }

    const fortalezas = cleanStringList(parsed.fortalezas, 2, 3)
    const alertas = cleanStringList(parsed.alertasYCuellosDeBotella, 2, 3)
    if (fortalezas.length < 1 || alertas.length < 1) return null

    const rawActions = Array.isArray(parsed.accionesRecomendadas)
      ? parsed.accionesRecomendadas
      : []

    const acciones: AIBusinessRecommendedAction[] = []
    for (const item of rawActions.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue
      const obj = item as Record<string, unknown>
      const titulo = typeof obj.titulo === 'string' ? obj.titulo.trim() : ''
      const detalle = typeof obj.detalle === 'string' ? obj.detalle.trim() : ''
      const rawImpacto = typeof obj.impacto === 'string' ? obj.impacto.trim().toLowerCase() : ''
      const impacto: AIActionImpact = rawImpacto.includes('alto') ? 'Alto' : 'Medio'
      if (titulo.length >= 4 && detalle.length >= 10) {
        acciones.push({ titulo, detalle, impacto })
      }
    }

    if (acciones.length < 1) return null

    return {
      resumenEjecutivo: resumen,
      fortalezas,
      alertasYCuellosDeBotella: alertas,
      accionesRecomendadas: acciones,
    }
  } catch {
    return null
  }
}

async function callGeminiStructured(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  preferredModel?: string
): Promise<{ payload: ParsedAiDiagnosisPayload; model: string } | null> {
  const candidates = Array.from(
    new Set(
      [preferredModel?.trim(), ...DEFAULT_GEMINI_MODELS].filter(
        (m): m is string => Boolean(m && m.length > 0)
      )
    )
  )

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 1600,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          resumenEjecutivo: { type: 'STRING' },
          fortalezas: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          alertasYCuellosDeBotella: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          accionesRecomendadas: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                titulo: { type: 'STRING' },
                detalle: { type: 'STRING' },
                impacto: { type: 'STRING', enum: ['Alto', 'Medio'] },
              },
              required: ['titulo', 'detalle', 'impacto'],
            },
          },
        },
        required: [
          'resumenEjecutivo',
          'fortalezas',
          'alertasYCuellosDeBotella',
          'accionesRecomendadas',
        ],
      },
    },
  })

  for (const model of candidates) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: requestBody,
        signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
      })

      if (!res.ok) {
        console.log(
          JSON.stringify({
            event: 'ai_gemini_model_skip',
            model,
            status: res.status,
          })
        )
        continue
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[]
      }
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) continue

      const normalized = validateAndNormalizeDiagnosisJson(text)
      if (normalized) {
        return { payload: normalized, model }
      }
    } catch (err) {
      console.log(
        JSON.stringify({
          event: 'ai_gemini_error',
          model,
          reason: err instanceof Error ? err.message.slice(0, 120) : 'unknown',
        })
      )
    }
  }

  return null
}

async function callGroqStructured(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string
): Promise<{ payload: ParsedAiDiagnosisPayload; model: string } | null> {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: GROQ_FALLBACK_MODEL,
        temperature: 0.35,
        max_tokens: 1400,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
    })

    if (!res.ok) {
      console.log(
        JSON.stringify({
          event: 'ai_groq_error',
          status: res.status,
        })
      )
      return null
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const text = data.choices?.[0]?.message?.content
    if (!text) return null

    const normalized = validateAndNormalizeDiagnosisJson(text)
    if (!normalized) return null
    return { payload: normalized, model: GROQ_FALLBACK_MODEL }
  } catch (err) {
    console.log(
      JSON.stringify({
        event: 'ai_groq_exception',
        reason: err instanceof Error ? err.message.slice(0, 120) : 'unknown',
      })
    )
    return null
  }
}

export async function generateRealAiDiagnosis(
  env: AiProviderEnv,
  tenant: TenantConfig,
  settings: TenantPublicSettings,
  metrics: AIDiagnosisMetrics,
  categoryPriceStats: Record<string, { count: number; min: number; avg: number; max: number }>
): Promise<
  | { ok: true; diagnosis: AIBusinessDiagnosis }
  | { ok: false; code: 'NO_PROVIDER_CONFIGURED' | 'PROVIDER_FAILED'; error: string }
> {
  const geminiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : ''
  const groqKey = typeof env.GROQ_API_KEY === 'string' ? env.GROQ_API_KEY.trim() : ''

  if (!geminiKey && !groqKey) {
    return {
      ok: false,
      code: 'NO_PROVIDER_CONFIGURED',
      error:
        'El motor de Diagnóstico IA todavía no tiene configurada la clave GEMINI_API_KEY (o GROQ_API_KEY) en el Worker.',
    }
  }

  const { systemPrompt, userPrompt } = buildConsultantPrompts(
    tenant,
    settings,
    metrics,
    categoryPriceStats
  )

  // 1. Motor principal: Google AI Studio (Gemini Flash)
  if (geminiKey) {
    const geminiResult = await callGeminiStructured(
      geminiKey,
      systemPrompt,
      userPrompt,
      env.GEMINI_MODEL
    )
    if (geminiResult) {
      return {
        ok: true,
        diagnosis: {
          generatedAt: new Date().toISOString(),
          provider: 'gemini',
          model: geminiResult.model,
          cached: false,
          ...geminiResult.payload,
          metrics,
        },
      }
    }
  }

  // 2. Fallback automático: Groq Llama 3.3 70B Versatile
  if (groqKey) {
    const groqResult = await callGroqStructured(groqKey, systemPrompt, userPrompt)
    if (groqResult) {
      return {
        ok: true,
        diagnosis: {
          generatedAt: new Date().toISOString(),
          provider: 'groq',
          model: groqResult.model,
          cached: false,
          ...groqResult.payload,
          metrics,
        },
      }
    }
  }

  return {
    ok: false,
    code: 'PROVIDER_FAILED',
    error:
      'No pudimos obtener respuesta del motor de IA en este momento. Intentá nuevamente en unos segundos.',
  }
}
