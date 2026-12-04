import { resolveTenant } from '@/config/tenants'
import type {
  CartItem,
  ClubMember,
  LiveAlert,
  Order,
  OrderStatus,
  PaymentMethod,
  TableState,
  TenantRuntimeState,
} from '@/types/domain'

/**
 * Interfaz abstraída del motor en tiempo real.
 * Implementación actual: BroadcastChannel + localStorage (cero backend requerido para demo).
 * Migración a Firebase Firestore: reemplazar por listeners `onSnapshot` sobre
 * `tenants/{tenantId}/tables`, `tenants/{tenantId}/orders` y `tenants/{tenantId}/clubMembers`.
 */
export interface RealtimeRepository {
  getState(tenantId: string): TenantRuntimeState
  subscribe(tenantId: string, listener: (state: TenantRuntimeState, alert?: LiveAlert) => void): () => void
  submitOrder(tenantId: string, tableNumber: number, items: CartItem[], customerName?: string): Order
  callWaiter(tenantId: string, tableNumber: number): LiveAlert
  requestBill(tenantId: string, tableNumber: number, paymentMethod: PaymentMethod): LiveAlert
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): void
  markTableAttended(tenantId: string, tableNumber: number): void
  closeTable(tenantId: string, tableNumber: number): void
  registerClubMember(tenantId: string, name: string, whatsapp: string): ClubMember
  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void
  acknowledgeAlerts(tenantId: string): void
  resetDemo(tenantId: string): TenantRuntimeState
}

const STORAGE_PREFIX = 'gastro_saas_v1_'
const CHANNEL_PREFIX = 'gastro_saas_rt_'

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

  // Semilla realista para que el panel /admin arranque vivo, dejando la Mesa 4 libre para la demo.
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
      id: 'mem-1',
      tenantId: tenant.id,
      name: 'Camila Pereyra',
      whatsapp: '+54 9 3482 541290',
      points: 80,
      visits: 7,
      joinedAt: daysAgoISO(95),
      lastVisitAt: daysAgoISO(3),
      daysSinceLastVisit: 3,
      favoriteItem: 'Flat White',
      welcomeCouponRedeemed: true,
    },
    {
      id: 'mem-2',
      tenantId: tenant.id,
      name: 'Luciano Benítez',
      whatsapp: '+54 9 3482 612044',
      points: 60,
      visits: 5,
      joinedAt: daysAgoISO(120),
      lastVisitAt: daysAgoISO(36),
      daysSinceLastVisit: 36,
      favoriteItem: 'Tostón de Palta y Huevo Revuelto',
      welcomeCouponRedeemed: true,
    },
    {
      id: 'mem-3',
      tenantId: tenant.id,
      name: 'Sofía Nardelli',
      whatsapp: '+54 9 3482 409812',
      points: 40,
      visits: 3,
      joinedAt: daysAgoISO(88),
      lastVisitAt: daysAgoISO(42),
      daysSinceLastVisit: 42,
      favoriteItem: 'Bowl de Yogur Griego con Frutas y Granola',
      welcomeCouponRedeemed: false,
    },
    {
      id: 'mem-4',
      tenantId: tenant.id,
      name: 'Martín Sponton',
      whatsapp: '+54 9 3482 587321',
      points: 100,
      visits: 9,
      joinedAt: daysAgoISO(140),
      lastVisitAt: daysAgoISO(1),
      daysSinceLastVisit: 1,
      favoriteItem: 'Capuchino Bohemia',
      welcomeCouponRedeemed: true,
    },
    {
      id: 'mem-5',
      tenantId: tenant.id,
      name: 'Valentina Cian',
      whatsapp: '+54 9 3482 663109',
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

class LocalRealtimeStore implements RealtimeRepository {
  private channels = new Map<string, BroadcastChannel>()
  private listeners = new Map<string, Set<(state: TenantRuntimeState, alert?: LiveAlert) => void>>()

  private getChannel(tenantId: string): BroadcastChannel | null {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null
    let ch = this.channels.get(tenantId)
    if (!ch) {
      ch = new BroadcastChannel(`${CHANNEL_PREFIX}${tenantId}`)
      ch.onmessage = (event: MessageEvent<BroadcastPayload>) => {
        const data = event.data
        if (!data || data.senderId === TAB_SENDER_ID) return
        this.emitLocal(tenantId, data.state, data.alert)
      }
      this.channels.set(tenantId, ch)
    }
    return ch
  }

  private emitLocal(tenantId: string, state: TenantRuntimeState, alert?: LiveAlert): void {
    const subs = this.listeners.get(tenantId)
    if (!subs) return
    subs.forEach((fn) => fn(state, alert))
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
    try {
      localStorage.setItem(storageKey(tenantId), JSON.stringify(stamped))
    } catch {
      // Ignorar cuota llena en modo privado
    }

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

  getState(tenantId: string): TenantRuntimeState {
    const resolved = resolveTenant(tenantId).id
    try {
      const raw = localStorage.getItem(storageKey(resolved))
      if (raw) {
        const parsed = JSON.parse(raw) as TenantRuntimeState
        if (parsed && parsed.tables && Array.isArray(parsed.orders)) {
          return parsed
        }
      }
    } catch {
      // Si el JSON está corrupto regeneramos semilla
    }
    const fresh = createInitialState(resolved)
    try {
      localStorage.setItem(storageKey(resolved), JSON.stringify(fresh))
    } catch {
      // Ignorar
    }
    return fresh
  }

  subscribe(
    tenantId: string,
    listener: (state: TenantRuntimeState, alert?: LiveAlert) => void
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
        const next = JSON.parse(e.newValue) as TenantRuntimeState
        const newestAlert = next.alerts[0]
        listener(next, newestAlert && !newestAlert.acknowledged ? newestAlert : undefined)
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

  submitOrder(
    tenantId: string,
    tableNumber: number,
    items: CartItem[],
    customerName?: string
  ): Order {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()
    const total = items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0)

    const orderNumber = 100 + state.orders.length + 1
    const order: Order = {
      id: `ORD-${resolved.slice(0, 3).toUpperCase()}-${orderNumber}`,
      tenantId: resolved,
      tableNumber,
      items,
      total,
      status: 'new',
      createdAt: now,
      updatedAt: now,
      customerName,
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
      id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: resolved,
      type: 'order',
      tableNumber,
      message: `Mesa ${tableNumber} envió un pedido (${items.reduce((s, i) => s + i.quantity, 0)} ítems)`,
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

    return order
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
  }

  markTableAttended(tenantId: string, tableNumber: number): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return

    const nextStatus = table.currentTotal > 0 || table.activeOrderIds.length > 0 ? 'occupied' : 'free'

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

    const member: ClubMember = {
      id: `mem_${Date.now()}`,
      tenantId: tenant.id,
      name: name.trim(),
      whatsapp: cleanWa,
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

    return member
  }

  addClubPoints(tenantId: string, memberId: string, pointsDelta: number): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const now = new Date().toISOString()

    this.saveAndBroadcast(resolved, {
      ...state,
      clubMembers: state.clubMembers.map((m) =>
        m.id === memberId
          ? {
              ...m,
              points: m.points + pointsDelta,
              visits: m.visits + 1,
              lastVisitAt: now,
              daysSinceLastVisit: 0,
            }
          : m
      ),
    })
  }

  acknowledgeAlerts(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    this.saveAndBroadcast(resolved, {
      ...state,
      alerts: state.alerts.map((a) => ({ ...a, acknowledged: true })),
    })
  }

  resetDemo(tenantId: string): TenantRuntimeState {
    const resolved = resolveTenant(tenantId).id
    const fresh = createInitialState(resolved)
    return this.saveAndBroadcast(resolved, fresh)
  }
}

export const realtimeStore: RealtimeRepository = new LocalRealtimeStore()
