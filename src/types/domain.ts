export type MenuCategoryId =
  | 'cafeteria'
  | 'jugos'
  | 'dulce'
  | 'salado'

export type ItemBadge = 'Recomendado' | 'Sin TACC' | 'Veggie'

export interface CustomizationGroup {
  id: string
  label: string
  required?: boolean
  options: {
    id: string
    label: string
    priceDelta: number
  }[]
}

export interface MenuItem {
  id: string
  name: string
  category: MenuCategoryId
  price: number
  description: string
  image: string
  badges: ItemBadge[]
  popularScore: number
  prepMinutes: number
  customizationGroups?: CustomizationGroup[]
  tags: string[]
  inStock?: boolean
  sortOrder?: number
}

export interface TenantLocation {
  lat: number
  lng: number
  radiusMeters: number
}

export interface GeoCoords {
  lat: number
  lng: number
  accuracy?: number
}

export interface TenantPublicSettings {
  requireGeofence: boolean
  location: TenantLocation
  tableCount: number
  loyaltyConfig: LoyaltyConfig
  updatedAt?: string
}

export interface TenantSettingsUpdatePayload {
  requireGeofence?: boolean
  tableCount?: number
  loyaltyConfig?: LoyaltyConfig
}

export interface WaiterUpdatePayload {
  name?: string
  pin?: string
  active?: boolean
}

export interface ClubCampaignEmailPayload {
  subject: string
  message: string
  memberIds?: string[]
}

export interface ClubCampaignRecipientResult {
  memberId: string
  name: string
  email: string
  status: 'sent' | 'failed'
  error?: string
}

export interface ClubCampaignEmailResult {
  ok: boolean
  sentCount: number
  failedCount: number
  skippedCount: number
  totalEligible: number
  results?: ClubCampaignRecipientResult[]
  provider?: 'apps_script' | 'resend' | 'none'
  error?: string
}

export interface MenuItemUpsertPayload {
  name: string
  category: MenuCategoryId
  description: string
  price: number
  image: string
  inStock?: boolean
  sortOrder?: number
  customizationGroups?: CustomizationGroup[]
  badges?: ItemBadge[]
  tags?: string[]
  prepMinutes?: number
  popularScore?: number
}

export interface MenuMutationResult {
  ok: boolean
  item?: MenuItem
  deletedId?: string
  menu?: MenuItem[]
  state?: TenantRuntimeState
  error?: string
}

export interface TenantThemeTokens {
  brandPrimary: string
  brandPrimaryForeground: string
  brandSecondary: string
  brandSecondaryForeground: string
  brandAccent: string
  brandAccentForeground: string
  surfaceBase: string
  surfaceCard: string
  surfaceSubtle: string
  textPrimary: string
  textMuted: string
  borderSubtle: string
  metaThemeColor: string
}

export interface ClubReward {
  id: string
  title: string
  pointsCost: number
  description: string
}

export interface LoyaltyConfig {
  arsPerPoint: number
  welcomeBonusPoints: number
  rewards: ClubReward[]
}

export interface ClubConfig {
  name: string
  rewardTitle: string
  pointsRequired: number
  welcomeCouponCode: string
  welcomeCouponBenefit: string
}

export interface TenantConfig {
  id: string
  name: string
  shortName: string
  tagline: string
  address: string
  city: string
  instagramHandle: string
  instagramUrl: string
  whatsappPhone: string
  hours: string
  bakeryPartner?: string
  bakeryPartnerUrl?: string
  petFriendly?: boolean
  logoUrl: string
  heroImageUrl: string
  tableCount: number
  location: TenantLocation
  theme: TenantThemeTokens
  categories: { id: MenuCategoryId; label: string }[]
  menu: MenuItem[]
  loyaltyConfig: LoyaltyConfig
  club: ClubConfig
}

export interface SelectedOption {
  groupId: string
  groupLabel: string
  optionId: string
  optionLabel: string
  priceDelta: number
}

export interface CartItem {
  cartKey: string
  menuItemId: string
  name: string
  unitPrice: number
  quantity: number
  image: string
  options: SelectedOption[]
  notes: string
}

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'delivered'

export interface Order {
  id: string
  tenantId: string
  tableNumber: number
  items: CartItem[]
  total: number
  status: OrderStatus
  createdAt: string
  updatedAt: string
  customerName?: string
  handledByWaiter?: string
  paymentMethod?: PaymentMethod
  isClosed?: boolean
  pointsEarned?: number
  isRewardRedemption?: boolean
}

export type PaymentMethod = 'efectivo' | 'transferencia' | 'tarjeta'

export type TableStatus = 'free' | 'occupied' | 'calling_waiter' | 'requesting_bill'

export interface TableState {
  tableNumber: number
  status: TableStatus
  currentTotal: number
  activeOrderIds: string[]
  lastEventAt?: string
  waiterCalledAt?: string
  billRequestedAt?: string
  paymentMethod?: PaymentMethod
}

export interface ClubMember {
  id: string
  tenantId: string
  name: string
  whatsapp: string
  email?: string
  verified?: boolean
  coupon?: string
  points: number
  visits: number
  joinedAt: string
  lastVisitAt: string
  daysSinceLastVisit: number
  favoriteItem: string
  welcomeCouponRedeemed: boolean
}

export interface ClubSession {
  member: ClubMember
  sessionToken: string
}

export interface SendOtpResult {
  ok: boolean
  sent: boolean
  demoCode?: string
  expiresInMinutes?: number
  fallbackReason?: string
  retryAfterSeconds?: number
  error?: string
}

export interface VerifyOtpResult {
  ok: boolean
  sessionToken?: string
  member?: ClubMember
  state?: TenantRuntimeState
  attemptsRemaining?: number
  error?: string
}

export interface RedeemRewardResult {
  ok: boolean
  order?: Order
  member?: ClubMember
  state?: TenantRuntimeState
  duplicate?: boolean
  code?: 'OUT_OF_GEOFENCE'
  distanceMeters?: number
  radiusMeters?: number
  error?: string
}

export interface OrderSubmitResult {
  ok: boolean
  order?: Order
  pointsEarned?: number
  member?: ClubMember
  duplicate?: boolean
  code?: 'OUT_OF_GEOFENCE' | 'OUT_OF_STOCK'
  distanceMeters?: number
  radiusMeters?: number
  outOfStockItemIds?: string[]
  error?: string
}

export interface AdminLoginResult {
  ok: boolean
  token?: string
  expiresAt?: string
  role?: 'admin'
  error?: string
  retryAfterSeconds?: number
  attemptsRemaining?: number
}

export type VerifyAdminPinResult = AdminLoginResult

export interface WaiterSummary {
  id: string
  name: string
}

export interface WaiterProfile {
  id: string
  tenantId: string
  name: string
  active: boolean
  createdAt: string
  deliveredToday: number
  deliveredTotal: number
  alertsHandled: number
}

export interface WaiterSession {
  waiter: WaiterSummary
  token: string
  expiresAt?: string
}

export interface WaiterAuthResult {
  ok: boolean
  waiter?: WaiterSummary
  token?: string
  expiresAt?: string
  error?: string
  retryAfterSeconds?: number
  attemptsRemaining?: number
}

export interface LiveAlert {
  id: string
  tenantId: string
  type: 'order' | 'waiter' | 'bill' | 'club'
  tableNumber?: number
  message: string
  createdAt: string
  acknowledged: boolean
  handledByWaiter?: string
}

export interface TenantRuntimeState {
  tenantId: string
  tables: Record<number, TableState>
  orders: Order[]
  clubMembers: ClubMember[]
  alerts: LiveAlert[]
  menu: MenuItem[]
  settings: TenantPublicSettings
  updatedAt: string
}

export interface AIWaiterMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  recommendedItemIds?: string[]
  comboNote?: string
  source?: 'api' | 'local'
}

export type AIActionImpact = 'Alto' | 'Medio'

export interface AIBusinessRecommendedAction {
  titulo: string
  detalle: string
  impacto: AIActionImpact
}

export interface AIDiagnosisHourlyPoint {
  hour: string
  orders: number
  revenue: number
}

export interface AIDiagnosisMetrics {
  generatedAt: string
  shiftRevenue: number
  shiftOrdersCount: number
  shiftAverageTicket: number
  last7dRevenue: number
  last7dOrdersCount: number
  last7dAverageTicket: number
  paymentBreakdown: {
    efectivo: number
    transferenciaTarjeta: number
    canjesClubCero: number
  }
  topProducts: { name: string; units: number; revenue: number }[]
  zeroRotationProducts: string[]
  outOfStockProducts: string[]
  peakHourBand: string
  hourlyDistribution: AIDiagnosisHourlyPoint[]
  waiterDeliveries: { waiter: string; delivered: number }[]
  clubAnonymous: {
    totalMembers: number
    verifiedMembers: number
    inactive30d: number
    redemptions7d: number
    arsPerPoint: number
    welcomeBonusPoints: number
    rewardsCount: number
  }
  salon: {
    tableCount: number
    activeTablesNow: number
    pendingOrdersNow: number
    catalogCount: number
    avgMenuPrice: number
  }
}

export interface AIBusinessDiagnosis {
  generatedAt: string
  provider: 'gemini' | 'groq'
  model: string
  cached: boolean
  resumenEjecutivo: string
  fortalezas: string[]
  alertasYCuellosDeBotella: string[]
  accionesRecomendadas: AIBusinessRecommendedAction[]
  metrics: AIDiagnosisMetrics
}

export interface AIDiagnoseResponse {
  ok: boolean
  cached?: boolean
  diagnosis?: AIBusinessDiagnosis | null
  metrics?: AIDiagnosisMetrics
  remainingPerHour?: number
  retryAfterSeconds?: number
  error?: string
}
