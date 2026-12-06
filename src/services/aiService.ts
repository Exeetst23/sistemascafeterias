import { formatARS } from '@/lib/utils'
import type {
  AIWaiterMessage,
  MenuItem,
  TenantConfig,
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
