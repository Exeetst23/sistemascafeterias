import { formatARS } from '@/lib/utils'
import type {
  AIBusinessDiagnosis,
  AIWaiterMessage,
  MenuItem,
  TenantConfig,
  TenantRuntimeState,
} from '@/types/domain'

const AI_API_KEY = import.meta.env.VITE_AI_API_KEY as string | undefined
const AI_PROVIDER = (import.meta.env.VITE_AI_PROVIDER as string | undefined) || 'gemini'

async function callExternalAI(systemPrompt: string, userPrompt: string): Promise<string | null> {
  if (!AI_API_KEY || AI_API_KEY.trim().length < 8) return null

  try {
    if (AI_PROVIDER === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${AI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'llama-3.1-8b-instant',
          temperature: 0.5,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[]
      }
      return data.choices?.[0]?.message?.content ?? null
    }

    // Default: Gemini REST API
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(AI_API_KEY)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\nConsulta del cliente:\n${userPrompt}` }],
          },
        ],
        generationConfig: { temperature: 0.5, maxOutputTokens: 450 },
      }),
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null
  } catch {
    return null
  }
}

function pickLocalRecommendations(
  query: string,
  tenant: TenantConfig
): { text: string; items: MenuItem[]; comboNote?: string } {
  const q = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  const menu = tenant.menu
  const findById = (id: string) => menu.find((m) => m.id === id)
  const filterBy = (fn: (m: MenuItem) => boolean) =>
    menu.filter(fn).sort((a, b) => b.popularScore - a.popularScore)

  // 1. Opciones Sin TACC
  if (q.includes('tacc') || q.includes('celiac') || q.includes('gluten')) {
    const items = filterBy((m) => m.badges.includes('Sin TACC')).slice(0, 3)
    return {
      text: `En ${tenant.shortName} tenemos varias opciones aptas Sin TACC preparadas con cuidado. Para arrancar te recomiendo esta combinación:`,
      items,
      comboNote: 'Tip: el Tostón de Palta también sale en pan Sin TACC si lo elegís al agregar.',
    }
  }

  // 2. Para acompañar un Flat White o café
  if (q.includes('flat white') || q.includes('acompanar') || q.includes('con un cafe') || q.includes('marid')) {
    const coffee = filterBy((m) => m.category === 'cafeteria')[0]
    const sweet = filterBy((m) => m.category === 'dulce')[0]
    const savory = filterBy((m) => m.category === 'salado')[0]
    const picks = [sweet, savory, ...filterBy((m) => m.category === 'dulce').slice(1, 2)].filter(
      (x, idx, arr): x is MenuItem => Boolean(x) && arr.findIndex((i) => i?.id === x?.id) === idx
    )
    const fallback = picks.length > 0 ? picks : filterBy((m) => m.category === 'dulce' || m.category === 'salado').slice(0, 2)
    const bakeryNote = tenant.bakeryPartner ? ` de ${tenant.bakeryPartner}` : ' artesanal'
    return {
      text: `Para acompañar un buen café de especialidad, ${sweet ? `${sweet.name}${bakeryNote}` : 'nuestra pastelería'} va bárbaro; si preferís algo salado, ${savory ? savory.name : 'nuestras opciones de cocina'} nunca fallan.`,
      items: fallback,
      comboNote:
        coffee && sweet
          ? `Combo clásico de ${tenant.shortName}: ${coffee.name} + ${sweet.name} (${formatARS(coffee.price + sweet.price)}).`
          : undefined,
    }
  }

  // 3. Algo fresco / calor / merienda liviana / sin café
  if (
    q.includes('fresc') ||
    q.includes('calor') ||
    q.includes('frio') ||
    q.includes('livian') ||
    q.includes('jugo') ||
    q.includes('saludab') ||
    q.includes('sin cafe')
  ) {
    const items = filterBy(
      (m) => m.category === 'jugos' || m.id === 'latte-frio'
    ).slice(0, 3)
    const cityShort = tenant.city.split(',')[0]
    const leadFresh = items[0]?.name ?? 'nuestras opciones frescas'
    return {
      text: `Para cortar el calor de ${cityShort} y merendar liviano, ${leadFresh} es de lo que más sale a la tarde en ${tenant.shortName}.`,
      items,
      comboNote: findById('latte-frio')
        ? 'Si igual querés café, el Latte Frío con leche de almendras queda súper suave.'
        : 'Todo se prepara al momento con ingredientes frescos de estación.',
    }
  }

  // 4. Salado / brunch / almuerzo / hambre
  if (q.includes('salad') || q.includes('brunch') || q.includes('hambre') || q.includes('almuerz') || q.includes('tostad') || q.includes('palta')) {
    const items = filterBy((m) => m.category === 'salado').slice(0, 3)
    const leadSavory = items[0]?.name ?? 'nuestros platos salados'
    return {
      text: `Si venís con ganas de algo salado y completo, ${leadSavory} es de los más pedidos del mediodía y la tarde.`,
      items,
      comboNote: 'Podés sumarle un jugo natural o tu café preferido para armar el brunch completo.',
    }
  }

  // 5. Veggie / vegetariano
  if (q.includes('veggie') || q.includes('vegetar') || q.includes('sin carne')) {
    const items = filterBy((m) => m.badges.includes('Veggie')).slice(0, 3)
    return {
      text: `Casi toda nuestra carta tiene opciones vegetarianas. Te separé las tres más pedidas para elegir entre fresco, brunch o pastelería:`,
      items,
    }
  }

  // 6. Dulce / torta / pastelería
  if (q.includes('dulc') || q.includes('torta') || q.includes('postre') || q.includes('cookie') || q.includes('alfajor')) {
    const items = filterBy((m) => m.category === 'dulce').slice(0, 3)
    const bakerySource = tenant.bakeryPartner
      ? `Nuestra pastelería sale todos los días desde ${tenant.bakeryPartner}.`
      : `Nuestra pastelería se hornea fresca todos los días en ${tenant.shortName}.`
    return {
      text: `${bakerySource} Estas son las opciones dulces favoritas de la casa:`,
      items,
    }
  }

  // 7. Económico / barato
  if (q.includes('barat') || q.includes('econom') || q.includes('menos de')) {
    const items = [...menu].sort((a, b) => a.price - b.price).slice(0, 3)
    return {
      text: `Estas son las opciones más accesibles de hoy sin resignar calidad:`,
      items,
    }
  }

  // Default: Best-sellers balanced combo (1 café + 1 fresco/brunch + 1 dulce)
  const topCoffee = filterBy((m) => m.category === 'cafeteria')[0]
  const topBrunch = filterBy((m) => m.category === 'salado' || m.category === 'jugos')[0]
  const topSweet = filterBy((m) => m.category === 'dulce')[0]
  const picks = [topCoffee, topBrunch, topSweet].filter((x): x is MenuItem => Boolean(x))

  return {
    text: `Si es tu primera vez en ${tenant.name}, te armo el trío que mejor representa la casa: nuestro café insignia, algo fresco de cocina y un clásico de pastelería.`,
    items: picks,
    comboNote: 'Tocá cualquiera de los platos abajo para sumarlo directo a tu mesa.',
  }
}

export async function askVirtualWaiter(
  query: string,
  tenant: TenantConfig
): Promise<AIWaiterMessage> {
  const local = pickLocalRecommendations(query, tenant)

  const menuCatalogText = tenant.menu
    .map(
      (m) =>
        `- [${m.id}] ${m.name} (${formatARS(m.price)}) | Categoría: ${m.category} | Badges: ${m.badges.join(', ') || 'ninguno'} | ${m.description}`
    )
    .join('\n')

  const systemPrompt = `Sos el mozo virtual de ${tenant.name} (${tenant.address}, ${tenant.city}).
Hablás en español rioplatense natural, cálido y breve (máximo 3 frases). Nada de clichés ni palabras exageradas.
REGLA ESTRICTA: recomendá ÚNICAMENTE productos de esta carta real y devolvé primero una respuesta breve y al final una línea exacta con "IDS: id1, id2".
Carta:
${menuCatalogText}`

  const apiText = await callExternalAI(systemPrompt, query)

  if (apiText) {
    const idMatch = apiText.match(/IDS:\s*([a-z0-9\-,\s]+)/i)
    const parsedIds = idMatch
      ? idMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter((id) => tenant.menu.some((m) => m.id === id))
      : []

    const cleanText = apiText.replace(/IDS:.*$/im, '').trim()

    return {
      id: `msg_${Date.now()}`,
      role: 'assistant',
      text: cleanText || local.text,
      recommendedItemIds:
        parsedIds.length > 0 ? parsedIds.slice(0, 3) : local.items.map((i) => i.id),
      source: 'api',
    }
  }

  return {
    id: `msg_${Date.now()}`,
    role: 'assistant',
    text: local.text,
    recommendedItemIds: local.items.map((i) => i.id),
    comboNote: local.comboNote,
    source: 'local',
  }
}

export async function generateBusinessDiagnosis(
  tenant: TenantConfig,
  state: TenantRuntimeState
): Promise<AIBusinessDiagnosis> {
  // Métricas en vivo + base operativa semanal del local
  const liveOrderCount = state.orders.length
  const liveRevenue = state.orders.reduce((sum, o) => sum + o.total, 0)
  const averageTicket = liveOrderCount > 0 ? Math.round(liveRevenue / liveOrderCount) : 11400

  const itemCounts = new Map<string, number>()
  state.orders.forEach((order) => {
    order.items.forEach((item) => {
      itemCounts.set(item.name, (itemCounts.get(item.name) ?? 0) + item.quantity)
    })
  })

  let starProduct = tenant.menu[0]?.name ?? 'Flat White'
  let topQty = 0
  itemCounts.forEach((qty, name) => {
    if (qty > topQty) {
      topQty = qty
      starProduct = name
    }
  })

  const dormantMembers = state.clubMembers.filter((m) => m.daysSinceLastVisit >= 30).length
  const sinTaccItems = tenant.menu.filter((m) => m.badges.includes('Sin TACC')).length

  const prompt = `Analizá brevemente estos datos de ${tenant.name} (${tenant.city}):
- Pedidos en el turno actual: ${liveOrderCount} (facturación parcial ${formatARS(liveRevenue)}, ticket promedio ${formatARS(averageTicket)}).
- Producto más pedido hoy: ${starProduct}.
- Franja pico habitual: 16:30 a 19:30 (meriendas) y 9:00 a 11:00 (desayunos).
- Socios en ${tenant.club.name}: ${state.clubMembers.length} (${dormantMembers} sin volver hace +30 días).
- Oferta Sin TACC disponible: ${sinTaccItems} productos.
Devolvé un diagnóstico corto en español rioplatense con 3 acciones concretas para subir rentabilidad.`

  const apiSummary = await callExternalAI(
    'Sos un consultor gastronómico experto en cafeterías de especialidad en Argentina. Hablá claro, concreto y con números.',
    prompt
  )

  return {
    generatedAt: new Date().toISOString(),
    source: apiSummary ? 'api' : 'local',
    summary:
      apiSummary ??
      `Hoy el salón opera con un ticket promedio de ${formatARS(averageTicket)} y ${starProduct} liderando las comandas. La mayor oportunidad inmediata está en empujar combos de pastelería entre las 15:00 y las 17:00 y reactivar a los ${dormantMembers} clientes dormidos del club.`,
    peakHours: '09:15 a 11:00 · 17:00 a 19:45',
    averageTicket,
    starProduct,
    actions: [
      {
        title: `Combo sugerido con ${starProduct} en horario valle (14:30 a 16:30)`,
        impact: '+18% en ticket promedio',
        detail: `Ofrecé ${starProduct} + ${tenant.menu.find((m) => m.category === 'dulce')?.name ?? 'pastelería artesanal'} con 10% menos en la carta digital. Ese combo suma margen alto sin recargar la cocina.`,
        metricBasis: `Ticket actual ${formatARS(averageTicket)} vs. objetivo ${formatARS(Math.round(averageTicket * 1.18))}`,
      },
      {
        title: `Disparar recuperación por WhatsApp a ${dormantMembers} socios inactivos`,
        impact: `${Math.max(2, Math.round(dormantMembers * 0.45))} visitas recuperadas esta semana`,
        detail: `Ya tenés ${dormantMembers} clientes de ${tenant.club.name} con más de 30 días sin venir. Enviarles una cookie o jugo de cortesía con su próximo café cuesta menos del 12% del ticket recuperado.`,
        metricBasis: `${dormantMembers} de ${state.clubMembers.length} socios en ventana +30 días`,
      },
      {
        title: 'Destacar el filtro "Sin TACC" en la mesa y el Mozo Virtual',
        impact: '+12% en pedidos de grupos y meriendas',
        detail: `Contás con ${sinTaccItems} platos aptos Sin TACC (incluyendo Tostón de Palta, Bowl de Yogur y Chipacitos). Hacerlos visibles al abrir la carta atrae mesas de 3 a 4 personas donde uno es celíaco.`,
        metricBasis: `${sinTaccItems} ítems Sin TACC con margen bruto superior al 62%`,
      },
    ],
  }
}
