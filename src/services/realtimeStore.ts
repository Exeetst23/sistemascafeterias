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

export type SyncMode = 'cloud' | 'local'

/**
 * Motor en tiempo real multi-dispositivo respaldado por Cloudflare D1 (`/api/:tenantId/*`).
 * Mantiene caché optimista local + BroadcastChannel para 0 ms de latencia en el mismo navegador
 * y fallback transparente si el entorno corre sin backend Worker.
 */
export interface RealtimeRepository {
  getState(tenantId: string): TenantRuntimeState
  getSyncMode(): SyncMode
  syncFromCloud(tenantId: string): Promise<{ state: TenantRuntimeState; connected: boolean }>
  subscribe(
    tenantId: string,
    listener: (state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void
  ): () => void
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
      points: 80,
      visits: 7,
      joinedAt: daysAgoISO(95),
      lastVisitAt: daysAgoISO(3),
      daysSinceLastVisit: 3,
      favoriteItem: 'Flat White',
      welcomeCouponRedeemed: true,
    },
    {
      id: `${tenant.id}-mem-2`,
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
      id: `${tenant.id}-mem-3`,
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
      id: `${tenant.id}-mem-4`,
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
      id: `${tenant.id}-mem-5`,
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

class CloudRealtimeStore implements RealtimeRepository {
  private channels = new Map<string, BroadcastChannel>()
  private listeners = new Map<
    string,
    Set<(state: TenantRuntimeState, alert?: LiveAlert, mode?: SyncMode) => void>
  >()
  private seenAlertIds = new Map<string, Set<string>>()
  private initializedCloudTenants = new Set<string>()
  private pendingMutations = new Map<string, number>()
  private syncMode: SyncMode = 'local'

  getSyncMode(): SyncMode {
    return this.syncMode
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
        this.emitLocal(tenantId, data.state, data.alert)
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
    options?: { suppressAlerts?: boolean }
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
    this.emitLocal(tenantId, remoteState, newlyArrivedAlert)
    return remoteState
  }

  private async runCloudMutation(
    tenantId: string,
    path: string,
    method: 'POST' | 'PATCH' | 'PUT',
    body: unknown,
    options?: { clearSeenAlerts?: boolean }
  ): Promise<void> {
    if (typeof fetch === 'undefined') return
    const currentPending = this.pendingMutations.get(tenantId) ?? 0
    this.pendingMutations.set(tenantId, currentPending + 1)

    try {
      const res = await fetch(`${apiBase(tenantId)}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!res.ok) return
      const payload = (await res.json()) as { state?: TenantRuntimeState }
      if (options?.clearSeenAlerts) {
        this.getSeenSet(tenantId).clear()
      }
      if (isValidState(payload.state)) {
        // Las alertas originadas por esta misma pestaña no deben volver a sonar aquí.
        this.applyCloudState(tenantId, payload.state, { suppressAlerts: true })
      }
    } catch {
      this.syncMode = 'local'
    } finally {
      const remaining = Math.max(0, (this.pendingMutations.get(tenantId) ?? 1) - 1)
      this.pendingMutations.set(tenantId, remaining)
    }
  }

  async syncFromCloud(
    tenantId: string
  ): Promise<{ state: TenantRuntimeState; connected: boolean }> {
    const resolved = resolveTenant(tenantId).id
    if (typeof fetch === 'undefined') {
      return { state: this.getState(resolved), connected: false }
    }

    // Evitar pisar un cambio optimista mientras la mutación todavía viaja a D1.
    if ((this.pendingMutations.get(resolved) ?? 0) > 0) {
      return { state: this.getState(resolved), connected: this.syncMode === 'cloud' }
    }

    try {
      const res = await fetch(`${apiBase(resolved)}/state`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      })

      if (!res.ok) {
        this.syncMode = 'local'
        return { state: this.getState(resolved), connected: false }
      }

      const contentType = res.headers.get('content-type') ?? ''
      if (!contentType.includes('application/json')) {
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
      // Si el JSON está corrupto regeneramos semilla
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
    const itemCount = items.reduce((s, i) => s + i.quantity, 0)

    const orderNumber = 101 + state.orders.length
    const suffix =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().slice(0, 4).toUpperCase()
        : Math.random().toString(36).slice(2, 6).toUpperCase()

    const order: Order = {
      id: `ORD-${resolved.slice(0, 3).toUpperCase()}-${orderNumber}-${suffix}`,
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
      id: `alert_${Date.now()}_${suffix}`,
      tenantId: resolved,
      type: 'order',
      tableNumber,
      message: `Mesa ${tableNumber} envió un pedido (${itemCount} ${itemCount === 1 ? 'ítem' : 'ítems'})`,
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

    void this.runCloudMutation(resolved, '/orders', 'POST', {
      id: order.id,
      tableNumber,
      items,
      customerName,
    })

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

    void this.runCloudMutation(resolved, `/tables/${tableNumber}`, 'PATCH', {
      action: 'call_waiter',
      status: 'calling_waiter',
    })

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

    void this.runCloudMutation(resolved, `/tables/${tableNumber}`, 'PATCH', {
      action: 'request_bill',
      status: 'requesting_bill',
      paymentMethod,
    })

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

    void this.runCloudMutation(
      resolved,
      `/orders/${encodeURIComponent(orderId)}/status`,
      'PATCH',
      { status }
    )
  }

  markTableAttended(tenantId: string, tableNumber: number): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    const table = state.tables[tableNumber]
    if (!table) return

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

    void this.runCloudMutation(resolved, `/tables/${tableNumber}`, 'PATCH', {
      action: 'mark_attended',
      status: nextStatus,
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

    void this.runCloudMutation(resolved, `/tables/${tableNumber}`, 'PATCH', {
      action: 'close_table',
      status: 'free',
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

    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? `mem_${crypto.randomUUID().slice(0, 12)}`
        : `mem_${Date.now()}`

    const member: ClubMember = {
      id,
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

    void this.runCloudMutation(tenant.id, '/club', 'POST', {
      action: 'register',
      id: member.id,
      name: member.name,
      whatsapp: member.whatsapp,
    })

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

    void this.runCloudMutation(resolved, '/club', 'POST', {
      action: 'add_points',
      memberId,
      pointsDelta,
    })
  }

  acknowledgeAlerts(tenantId: string): void {
    const resolved = resolveTenant(tenantId).id
    const state = this.getState(resolved)
    this.saveAndBroadcast(resolved, {
      ...state,
      alerts: state.alerts.map((a) => ({ ...a, acknowledged: true })),
    })

    void this.runCloudMutation(resolved, '/alerts/ack', 'POST', {})
  }

  resetDemo(tenantId: string): TenantRuntimeState {
    const resolved = resolveTenant(tenantId).id
    this.getSeenSet(resolved).clear()
    const fresh = createInitialState(resolved)
    const result = this.saveAndBroadcast(resolved, fresh)

    void this.runCloudMutation(resolved, '/reset', 'POST', {}, { clearSeenAlerts: true })

    return result
  }
}

export const realtimeStore: RealtimeRepository = new CloudRealtimeStore()
