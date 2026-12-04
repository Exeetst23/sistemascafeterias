import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  Gift,
  LayoutDashboard,
  MapPin,
  PawPrint,
  Plus,
  Receipt,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react'
import { TenantLogo } from '@/components/TenantLogo'
import { BillDrawer } from '@/components/client/BillDrawer'
import { CartDrawer } from '@/components/client/CartDrawer'
import { ClubBohemiaModal } from '@/components/client/ClubBohemiaModal'
import { ProductModal } from '@/components/client/ProductModal'
import { VirtualWaiterModal } from '@/components/client/VirtualWaiterModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTenantRealtime } from '@/hooks/useTenantRealtime'
import { cn, formatARS } from '@/lib/utils'
import { realtimeStore } from '@/services/realtimeStore'
import type {
  CartItem,
  MenuCategoryId,
  MenuItem,
  PaymentMethod,
} from '@/types/domain'

const WAITER_COOLDOWN_SECONDS = 30

export function ClientMenuPage() {
  const { tenantId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const { tenant, state } = useTenantRealtime(tenantId)

  const parsedMesa = Number(searchParams.get('mesa'))
  const tableNumber =
    Number.isInteger(parsedMesa) && parsedMesa >= 1 && parsedMesa <= tenant.tableCount
      ? parsedMesa
      : 4

  const [activeCategory, setActiveCategory] = useState<'all' | MenuCategoryId>('all')
  const [onlySinTacc, setOnlySinTacc] = useState(false)
  const [tableMenuOpen, setTableMenuOpen] = useState(false)

  const [cart, setCart] = useState<CartItem[]>([])
  const [selectedProduct, setSelectedProduct] = useState<MenuItem | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [billOpen, setBillOpen] = useState(false)
  const [waiterAiOpen, setWaiterAiOpen] = useState(false)
  const [clubOpen, setClubOpen] = useState(false)

  const [waiterCooldown, setWaiterCooldown] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  const memberStorageKey = `club_member_id_${tenant.id}`
  const [memberId, setMemberId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(memberStorageKey)
    } catch {
      return null
    }
  })

  const currentMember = useMemo(
    () => state.clubMembers.find((m) => m.id === memberId) ?? null,
    [state.clubMembers, memberId]
  )

  useEffect(() => {
    document.title = `${tenant.name} · Mesa ${tableNumber}`
  }, [tenant.name, tableNumber])

  useEffect(() => {
    if (waiterCooldown <= 0) return
    const timer = window.setInterval(() => {
      setWaiterCooldown((sec) => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [waiterCooldown])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const tableState = state.tables[tableNumber]
  const tableOrders = useMemo(
    () => state.orders.filter((o) => o.tableNumber === tableNumber),
    [state.orders, tableNumber]
  )

  const filteredMenu = useMemo(() => {
    return tenant.menu.filter((item) => {
      const catOk = activeCategory === 'all' || item.category === activeCategory
      const taccOk = !onlySinTacc || item.badges.includes('Sin TACC')
      return catOk && taccOk
    })
  }, [tenant.menu, activeCategory, onlySinTacc])

  const groupedSections = useMemo(() => {
    return tenant.categories
      .map((cat) => ({
        ...cat,
        items: filteredMenu.filter((item) => item.category === cat.id),
      }))
      .filter((sec) => sec.items.length > 0)
  }, [tenant.categories, filteredMenu])

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0)
  const cartTotal = cart.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)

  const handleAddToCart = (incoming: CartItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === incoming.cartKey)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = { ...next[idx], quantity: next[idx].quantity + incoming.quantity }
        return next
      }
      return [...prev, incoming]
    })
    setToast(`Sumamos ${incoming.name} a tu pedido`)
  }

  const handleQuickAdd = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation()
    if (item.customizationGroups && item.customizationGroups.length > 0) {
      setSelectedProduct(item)
      return
    }
    handleAddToCart({
      cartKey: `${item.id}::base::`,
      menuItemId: item.id,
      name: item.name,
      unitPrice: item.price,
      quantity: 1,
      image: item.image,
      options: [],
      notes: '',
    })
  }

  const handleUpdateQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    )
  }

  const handleRemoveItem = (cartKey: string) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey))
  }

  const handleSubmitOrder = (customerName?: string) => {
    if (cart.length === 0) return
    realtimeStore.submitOrder(
      tenant.id,
      tableNumber,
      cart,
      customerName || currentMember?.name
    )
    if (currentMember) {
      realtimeStore.addClubPoints(tenant.id, currentMember.id, tenant.club.pointsPerOrder)
    }
    setCart([])
    setCartOpen(false)
    setToast(`Pedido enviado a barra · Mesa ${tableNumber}`)
  }

  const handleCallWaiter = () => {
    if (waiterCooldown > 0) return
    realtimeStore.callWaiter(tenant.id, tableNumber)
    setWaiterCooldown(WAITER_COOLDOWN_SECONDS)
    setToast(`Mozo en camino a la Mesa ${tableNumber}`)
  }

  const handleRequestBill = (method: PaymentMethod) => {
    realtimeStore.requestBill(tenant.id, tableNumber, method)
    setBillOpen(false)
    setToast(`Cuenta solicitada · Mesa ${tableNumber}`)
  }

  const handleJoinClub = (name: string, whatsapp: string) => {
    const registered = realtimeStore.registerClubMember(tenant.id, name, whatsapp)
    setMemberId(registered.id)
    try {
      localStorage.setItem(memberStorageKey, registered.id)
    } catch {
      // Ignorar
    }
    setToast(`¡Bienvenido a ${tenant.club.name}, ${registered.name}!`)
  }

  const handleSelectTable = (num: number) => {
    setSearchParams({ mesa: String(num) }, { replace: true })
    setTableMenuOpen(false)
    setToast(`Cambiaste a Mesa ${num}`)
  }

  return (
    <div className="min-h-dvh bg-background paper-grain text-foreground pb-28">
      <div className="mx-auto w-full max-w-[480px] min-h-dvh bg-background sm:border-x sm:border-border/70">
        {/* Header Editorial de Marca */}
        <header className="px-4 pt-4 pb-3 border-b border-border bg-card/90">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <TenantLogo tenant={tenant} size="md" />
              <div className="min-w-0">
                <h1 className="font-editorial text-xl font-semibold leading-tight tracking-tight text-foreground truncate">
                  {tenant.name}
                </h1>
                <p className="text-xs text-muted-foreground flex items-center gap-1 min-w-0">
                  <MapPin className="size-3 shrink-0 text-secondary" />
                  <span className="truncate">
                    {tenant.address}, {tenant.city.split(',')[0]}
                  </span>
                </p>
              </div>
            </div>

            {/* Indicador Mesa + Selector discreto para demo */}
            <div className="relative flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTableMenuOpen((v) => !v)}
                aria-expanded={tableMenuOpen}
                aria-label="Cambiar número de mesa"
                className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3 py-1.5 text-xs font-semibold cursor-pointer hover:opacity-92 transition-opacity"
              >
                <span>Mesa {tableNumber}</span>
                <ChevronDown className="size-3.5 opacity-80" />
              </button>

              {tableMenuOpen && (
                <div className="absolute right-0 top-10 z-30 w-44 rounded-xl border border-border bg-card p-2 shadow-lg animate-pop-in">
                  <p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                    Probar otra mesa
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {Array.from({ length: tenant.tableCount }, (_, i) => i + 1).map(
                      (num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => handleSelectTable(num)}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-xs font-semibold text-left cursor-pointer transition-colors',
                            num === tableNumber
                              ? 'bg-primary text-primary-foreground'
                              : 'hover:bg-subtle text-foreground'
                          )}
                        >
                          Mesa {num}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Info real del local + acceso a Club y Caja */}
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              {tenant.bakeryPartner && (
                <span className="truncate">
                  Pastelería propia <strong className="text-foreground font-medium">{tenant.bakeryPartner}</strong>
                </span>
              )}
              {tenant.petFriendly && (
                <span className="inline-flex items-center gap-1 text-primary font-medium">
                  <PawPrint className="size-3" />
                  Pet friendly
                </span>
              )}
            </div>

            <Link
              to={`/${tenant.id}/admin`}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:text-primary hover:bg-primary-soft transition-colors shrink-0"
              title="Abrir panel de caja y salón"
            >
              <LayoutDashboard className="size-3.5" />
              Caja
            </Link>
          </div>
        </header>

        {/* Banner breve de mesa activa si ya pidió o llamó */}
        {(waiterCooldown > 0 || tableState?.status === 'calling_waiter') && (
          <div className="mx-4 mt-3 rounded-xl border border-status-waiter/45 bg-waiter-soft px-3.5 py-2.5 flex items-center justify-between gap-2 animate-fade-in">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <CheckCircle2 className="size-4 text-primary shrink-0" />
              <span>Mozo en camino a la Mesa {tableNumber}</span>
            </div>
            {waiterCooldown > 0 && (
              <span className="text-xs font-bold tabular-nums text-muted-foreground">
                {waiterCooldown}s
              </span>
            )}
          </div>
        )}

        {/* Acciones Rápidas de Salón + Club + Mozo IA */}
        <section className="px-4 pt-3.5 pb-2 space-y-2.5" aria-label="Acciones de salón">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCallWaiter}
              disabled={waiterCooldown > 0}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs sm:text-sm font-semibold transition-all cursor-pointer active:scale-[0.98]',
                waiterCooldown > 0
                  ? 'border-status-waiter/50 bg-waiter-soft text-foreground cursor-default'
                  : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-subtle/60'
              )}
            >
              <BellRing
                className={cn(
                  'size-4 shrink-0',
                  waiterCooldown > 0 ? 'text-primary' : 'text-secondary'
                )}
              />
              <span className="truncate">
                {waiterCooldown > 0 ? `Mozo en camino (${waiterCooldown}s)` : 'Llamar al mozo'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBillOpen(true)}
              className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-3 text-xs sm:text-sm font-semibold text-foreground hover:border-primary/40 hover:bg-subtle/60 transition-all cursor-pointer active:scale-[0.98]"
            >
              <Receipt className="size-4 shrink-0 text-primary" />
              <span className="truncate">
                {tableState?.status === 'requesting_bill'
                  ? 'Cuenta pedida'
                  : tableState?.currentTotal
                    ? `Cuenta · ${formatARS(tableState.currentTotal)}`
                    : 'Pedir la cuenta'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
            <button
              type="button"
              onClick={() => setWaiterAiOpen(true)}
              className="min-w-0 flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft px-3.5 py-2.5 text-left transition-colors hover:bg-primary/15 cursor-pointer active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="size-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                  <Sparkles className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground leading-tight truncate">
                    ¿Qué me recomendás?
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    Mozo Virtual IA sobre nuestra carta
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-primary shrink-0">
                Abrir
              </span>
            </button>

            <button
              type="button"
              data-testid="open-club-btn"
              onClick={() => setClubOpen(true)}
              className="shrink-0 flex flex-col items-center justify-center rounded-xl border border-accent/60 bg-accent-soft px-3 py-2 text-center hover:opacity-90 transition-opacity cursor-pointer active:scale-[0.98]"
            >
              <Gift className="size-4 text-foreground mb-0.5" />
              <span className="text-[11px] font-bold leading-tight text-foreground whitespace-nowrap">
                {currentMember ? `${currentMember.points} pts` : 'Club'}
              </span>
            </button>
          </div>
        </section>

        {/* Barra Sticky de Categorías y filtro Sin TACC */}
        <nav
          aria-label="Categorías de la carta"
          className="sticky top-0 z-20 mt-2 bg-background/95 backdrop-blur-sm border-y border-border px-4 py-2.5"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={cn(
                'shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                activeCategory === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-subtle text-foreground hover:bg-border/70'
              )}
            >
              Toda la carta
            </button>
            {tenant.categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  'shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  activeCategory === cat.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-subtle text-foreground hover:bg-border/70'
                )}
              >
                {cat.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlySinTacc((v) => !v)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                onlySinTacc
                  ? 'border-accent bg-accent text-accent-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              Sin TACC
            </button>
          </div>
        </nav>

        {/* Listado Editorial de Productos */}
        <main className="px-4 py-5 space-y-7">
          {groupedSections.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <UtensilsCrossed className="size-8 mx-auto text-muted-foreground/60" />
              <p className="text-sm font-semibold text-foreground">
                No hay platos en esta categoría con ese filtro
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveCategory('all')
                  setOnlySinTacc(false)
                }}
              >
                Ver toda la carta
              </Button>
            </div>
          ) : (
            groupedSections.map((section) => (
              <section key={section.id} className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-border pb-2">
                  <h2 className="font-editorial text-2xl font-semibold text-foreground">
                    {section.label}
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {section.items.length} opciones
                  </span>
                </div>

                <div className="divide-y divide-border/80">
                  {section.items.map((item) => (
                    <article
                      key={item.id}
                      onClick={() => setSelectedProduct(item)}
                      className="group py-4 first:pt-1 flex items-start gap-3.5 cursor-pointer"
                    >
                      <div className="flex-1 min-w-0 space-y-1.5">
                        {item.badges.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {item.badges.map((badge) => (
                              <Badge
                                key={badge}
                                variant={
                                  badge === 'Recomendado'
                                    ? 'default'
                                    : badge === 'Sin TACC'
                                      ? 'accent'
                                      : 'outline'
                                }
                              >
                                {badge}
                              </Badge>
                            ))}
                          </div>
                        )}

                        <h3 className="font-editorial text-[17px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors">
                          {item.name}
                        </h3>

                        <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
                          {item.description}
                        </p>

                        <div className="flex items-center justify-between pt-1.5">
                          <span className="text-base font-bold tabular-nums text-foreground">
                            {formatARS(item.price)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleQuickAdd(item, e)}
                            aria-label={`Agregar ${item.name}`}
                            className="inline-flex items-center gap-1 rounded-full bg-subtle px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
                          >
                            <Plus className="size-3.5" />
                            Agregar
                          </button>
                        </div>
                      </div>

                      <div className="relative size-24 sm:size-26 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-subtle">
                        <img
                          src={item.image}
                          alt={item.name}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))
          )}

          {/* Invitación a Club Bohemia al final de la carta */}
          <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-editorial text-xl font-semibold text-foreground">
                  {tenant.club.name}
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {currentMember
                    ? `Tenés ${currentMember.points} puntos acumulados. Mostrá tu tarjeta en caja cuando quieras canjear.`
                    : `Sumate en 10 segundos y recibí ${tenant.club.welcomeCouponBenefit}.`}
                </p>
              </div>
              <div className="size-11 rounded-full bg-accent-soft text-foreground flex items-center justify-center shrink-0">
                <Gift className="size-5" />
              </div>
            </div>
            <Button
              variant={currentMember ? 'outline' : 'default'}
              className="w-full"
              onClick={() => setClubOpen(true)}
            >
              {currentMember ? 'Ver mi tarjeta de puntos' : `Sumarme a ${tenant.club.name}`}
            </Button>
          </section>

          <footer className="pt-2 pb-4 text-center text-xs text-muted-foreground space-y-1">
            <p>{tenant.hours}</p>
            <p>
              {tenant.name} · {tenant.address} · {tenant.instagramHandle}
            </p>
          </footer>
        </main>
      </div>

      {/* Carrito flotante inferior */}
      {(cartCount > 0 || tableOrders.length > 0) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-[448px]">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full flex items-center justify-between gap-3 rounded-2xl bg-primary text-primary-foreground px-4 py-3.5 shadow-xl cursor-pointer hover:opacity-95 transition-all active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <span className="size-7 rounded-full bg-primary-foreground/15 text-xs font-bold tabular-nums flex items-center justify-center">
                {cartCount > 0 ? cartCount : tableOrders.length}
              </span>
              <span className="text-sm font-semibold">
                {cartCount > 0
                  ? 'Ver mi pedido'
                  : `Pedidos enviados (${tableOrders.length})`}
              </span>
            </div>
            <span className="flex items-center gap-1.5 text-sm font-bold tabular-nums">
              {cartCount > 0 ? formatARS(cartTotal) : formatARS(tableState?.currentTotal ?? 0)}
              <ShoppingBag className="size-4 opacity-90" />
            </span>
          </button>
        </div>
      )}

      {/* Toast discreto de confirmación */}
      {toast && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] rounded-full bg-foreground text-background px-4 py-2 text-xs font-semibold shadow-lg animate-pop-in"
        >
          {toast}
        </div>
      )}

      {/* Modales y Drawers */}
      <ProductModal
        item={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        open={cartOpen}
        tableNumber={tableNumber}
        items={cart}
        tableOrders={tableOrders}
        defaultCustomerName={currentMember?.name ?? ''}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onSubmitOrder={handleSubmitOrder}
      />

      <BillDrawer
        open={billOpen}
        tableNumber={tableNumber}
        accumulatedTotal={tableState?.currentTotal ?? 0}
        alreadyRequested={tableState?.status === 'requesting_bill'}
        activePaymentMethod={tableState?.paymentMethod}
        onClose={() => setBillOpen(false)}
        onRequestBill={handleRequestBill}
      />

      <VirtualWaiterModal
        open={waiterAiOpen}
        tenant={tenant}
        onClose={() => setWaiterAiOpen(false)}
        onSelectProduct={(item) => setSelectedProduct(item)}
      />

      <ClubBohemiaModal
        open={clubOpen}
        tenant={tenant}
        member={currentMember}
        onClose={() => setClubOpen(false)}
        onJoin={handleJoinClub}
      />
    </div>
  )
}
