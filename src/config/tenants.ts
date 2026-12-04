import type { CustomizationGroup, TenantConfig } from '@/types/domain'

const MILK_OPTIONS: CustomizationGroup = {
  id: 'milk',
  label: 'Tipo de leche',
  required: true,
  options: [
    { id: 'entera', label: 'Leche entera', priceDelta: 0 },
    { id: 'descremada', label: 'Leche descremada', priceDelta: 0 },
    { id: 'almendras', label: 'Leche de almendras', priceDelta: 850 },
    { id: 'avena', label: 'Leche de avena', priceDelta: 850 },
  ],
}

const BREAD_GLUTEN_OPTION: CustomizationGroup = {
  id: 'bread',
  label: 'Tipo de pan',
  required: true,
  options: [
    { id: 'campo', label: 'Pan de campo artesanal', priceDelta: 0 },
    { id: 'sin-tacc', label: 'Pan Sin TACC', priceDelta: 600 },
  ],
}

const SMOOTHIE_BASE_OPTION: CustomizationGroup = {
  id: 'base',
  label: 'Base del licuado',
  required: true,
  options: [
    { id: 'agua', label: 'Con agua bien fría', priceDelta: 0 },
    { id: 'leche', label: 'Con leche', priceDelta: 400 },
    { id: 'jugo-naranja', label: 'Con jugo de naranja exprimido', priceDelta: 700 },
  ],
}

const CAKE_FLAVOR_OPTION: CustomizationGroup = {
  id: 'torta-vitrina',
  label: 'Variedad de hoy',
  required: true,
  options: [
    { id: 'cheesecake', label: 'Cheesecake de frutos rojos', priceDelta: 0 },
    { id: 'chocotorta', label: 'Chocotorta clásica', priceDelta: 0 },
    { id: 'brownie', label: 'Brownie con dulce de leche y merengue', priceDelta: 0 },
  ],
}

export const TENANTS: Record<string, TenantConfig> = {
  bohemia: {
    id: 'bohemia',
    name: 'Bohemia Café',
    shortName: 'Bohemia',
    tagline: 'Café de especialidad y pastelería propia en el centro de Reconquista.',
    address: 'Gral. Obligado 825',
    city: 'Reconquista, Santa Fe',
    instagramHandle: '@bohemia_cafe_',
    instagramUrl: 'https://www.instagram.com/bohemia_cafe_/',
    whatsappPhone: '5493482297010',
    hours: 'Lun a sáb 7:30 a 21:30 · Dom y feriados 9:00 a 21:30',
    bakeryPartner: '@sucresale.rqta',
    petFriendly: true,
    logoUrl: '/brands/bohemia-logo.jpg',
    heroImageUrl:
      'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
    tableCount: 10,
    // Paleta extraída de la identidad real de @bohemia_cafe_:
    // sillones verde botella, monograma "B" kraft tostado, sillas mostaza y paredes claras.
    theme: {
      brandPrimary: 'oklch(35% 0.065 162)',
      brandPrimaryForeground: 'oklch(98% 0.008 82)',
      brandSecondary: 'oklch(58% 0.068 68)',
      brandSecondaryForeground: 'oklch(99% 0.005 82)',
      brandAccent: 'oklch(69% 0.135 78)',
      brandAccentForeground: 'oklch(22% 0.02 55)',
      surfaceBase: 'oklch(97.5% 0.01 82)',
      surfaceCard: 'oklch(99.4% 0.004 82)',
      surfaceSubtle: 'oklch(93.8% 0.017 78)',
      textPrimary: 'oklch(22% 0.02 55)',
      textMuted: 'oklch(46% 0.024 62)',
      borderSubtle: 'oklch(88% 0.018 76)',
      metaThemeColor: '#FAF7F2',
    },
    categories: [
      { id: 'cafeteria', label: 'Cafetería' },
      { id: 'jugos', label: 'Jugos & Frescos' },
      { id: 'dulce', label: 'Dulce & Pastelería' },
      { id: 'salado', label: 'Salado & Brunch' },
    ],
    loyaltyConfig: {
      arsPerPoint: 1000,
      welcomeBonusPoints: 5,
      rewards: [
        {
          id: 'reward-cookie',
          title: 'Cookie de Chocolate & Nuez o Alfajor Artesanal',
          pointsCost: 35,
          description: 'Cookie tibia o alfajor artesanal de Sucré Salé (~4-5 visitas)',
        },
        {
          id: 'reward-flat-white',
          title: 'Flat White / Café de Especialidad a elección',
          pointsCost: 60,
          description: 'Espresso doble de especialidad con leche a elección (~7-8 visitas)',
        },
        {
          id: 'reward-brunch',
          title: 'Desayuno o Merienda Bohemia Completa',
          pointsCost: 120,
          description: 'Café de especialidad, tostón o bowl y jugo natural (~14-15 visitas)',
        },
      ],
    },
    club: {
      name: 'Club Bohemia',
      rewardTitle: 'Desayuno o Merienda Bohemia Completa',
      pointsRequired: 120,
      welcomeCouponCode: 'BOHEMIA15',
      welcomeCouponBenefit: '15% off en tu próxima merienda',
    },
    menu: [
      {
        id: 'flat-white',
        name: 'Flat White',
        category: 'cafeteria',
        price: 4800,
        description:
          'Doble shot de espresso de especialidad con leche texturizada bien fina. Taza de 180 ml, intenso y sedoso.',
        image:
          'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Sin TACC'],
        popularScore: 98,
        prepMinutes: 4,
        customizationGroups: [MILK_OPTIONS],
        tags: ['cafe', 'caliente', 'intenso', 'flat white', 'especialidad', 'sin tacc'],
      },
      {
        id: 'capuchino-bohemia',
        name: 'Capuchino Bohemia',
        category: 'cafeteria',
        price: 6200,
        description:
          'Doble carga de espresso, espuma cremosa en taza grande y un toque de cacao amargo con canela.',
        image:
          'https://images.unsplash.com/photo-1534778101976-62847782c213?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado'],
        popularScore: 91,
        prepMinutes: 5,
        customizationGroups: [MILK_OPTIONS],
        tags: ['cafe', 'caliente', 'cremoso', 'cacao', 'capuchino', 'merienda'],
      },
      {
        id: 'latte-frio',
        name: 'Latte Frío',
        category: 'cafeteria',
        price: 5400,
        description:
          'Espresso doble recién extraído sobre hielo cristalino y leche fresca. El favorito para las tardes de Reconquista.',
        image:
          'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=640&q=80',
        badges: ['Veggie', 'Sin TACC'],
        popularScore: 88,
        prepMinutes: 4,
        customizationGroups: [MILK_OPTIONS],
        tags: ['cafe', 'frio', 'fresco', 'hielo', 'verano', 'merienda', 'sin tacc'],
      },
      {
        id: 'jugo-zanahoria-naranja',
        name: 'Jugo Natural de Zanahoria y Naranja',
        category: 'jugos',
        price: 7000,
        description:
          'Exprimido y prensado en el momento con naranjas de estación y zanahoria fresca, sin azúcar agregada.',
        image:
          'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Sin TACC', 'Veggie'],
        popularScore: 94,
        prepMinutes: 5,
        tags: ['jugo', 'fresco', 'natural', 'detox', 'zanahoria', 'naranja', 'sin tacc', 'veggie', 'sin cafe'],
      },
      {
        id: 'licuado-frutos-rojos',
        name: 'Licuado de Frutos Rojos',
        category: 'jugos',
        price: 6500,
        description:
          'Frutillas, arándanos y frambuesas procesados al instante, bien fríos y frutales.',
        image:
          'https://images.unsplash.com/photo-1553530666-ba11a7da3888?auto=format&fit=crop&w=640&q=80',
        badges: ['Sin TACC', 'Veggie'],
        popularScore: 84,
        prepMinutes: 5,
        customizationGroups: [SMOOTHIE_BASE_OPTION],
        tags: ['licuado', 'fresco', 'frutas', 'frio', 'merienda', 'sin tacc', 'veggie', 'sin cafe'],
      },
      {
        id: 'bowl-yogur-frutas',
        name: 'Bowl de Yogur Griego con Frutas y Granola',
        category: 'jugos',
        price: 9800,
        description:
          'Yogur griego natural bien cremoso, frutas frescas de estación, granola tostada artesanal y miel pura.',
        image:
          'https://images.unsplash.com/photo-1511690743698-d9d85f2fbf38?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Sin TACC', 'Veggie'],
        popularScore: 95,
        prepMinutes: 6,
        tags: ['yogur', 'fresco', 'liviano', 'frutas', 'granola', 'desayuno', 'merienda', 'brunch', 'sin tacc', 'veggie'],
      },
      {
        id: 'cookie-chocolate-nuez',
        name: 'Cookie de Chocolate y Nuez',
        category: 'dulce',
        price: 4000,
        description:
          'Horneada en nuestra pastelería Sucré Salé: bordes crocantes, centro tibio, chocolate semiamargo y nueces.',
        image:
          'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Veggie'],
        popularScore: 96,
        prepMinutes: 2,
        tags: ['dulce', 'cookie', 'chocolate', 'pasteleria', 'acompanar', 'flat white', 'merienda'],
      },
      {
        id: 'porcion-torta-dia',
        name: 'Porción de Torta de Vitrina',
        category: 'dulce',
        price: 10500,
        description:
          'Elaboración diaria de Sucré Salé. Porción generosa ideal para compartir o acompañar un café intenso.',
        image:
          'https://images.unsplash.com/photo-1565958011703-44f9829ba187?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Veggie'],
        popularScore: 93,
        prepMinutes: 3,
        customizationGroups: [CAKE_FLAVOR_OPTION],
        tags: ['dulce', 'torta', 'cheesecake', 'chocotorta', 'brownie', 'pasteleria', 'flat white', 'compartir'],
      },
      {
        id: 'alfajor-maicena-stacc',
        name: 'Alfajor de Maicena Sin TACC',
        category: 'dulce',
        price: 5000,
        description:
          'Tapitas artesanales aptas celíacos que se deshacen, con abundante dulce de leche repostero y coco.',
        image:
          'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=640&q=80',
        badges: ['Sin TACC', 'Veggie'],
        popularScore: 86,
        prepMinutes: 2,
        tags: ['dulce', 'alfajor', 'sin tacc', 'celiaco', 'dulce de leche', 'flat white', 'merienda'],
      },
      {
        id: 'toston-palta-huevo',
        name: 'Tostón de Palta y Huevo Revuelto',
        category: 'salado',
        price: 9200,
        description:
          'Rodaja gruesa de pan tostado, palta pisada con lima, huevos revueltos suaves y tomates cherry asados.',
        image:
          'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Veggie', 'Sin TACC'],
        popularScore: 95,
        prepMinutes: 9,
        customizationGroups: [BREAD_GLUTEN_OPTION],
        tags: ['salado', 'brunch', 'palta', 'huevo', 'desayuno', 'veggie', 'sin tacc'],
      },
      {
        id: 'tostado-masa-madre',
        name: 'Tostado de Jamón y Queso',
        category: 'salado',
        price: 7400,
        description:
          'Pan de masa madre dorado a la plancha con manteca, jamón cocido natural y queso tybo fundido.',
        image:
          'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado'],
        popularScore: 92,
        prepMinutes: 8,
        customizationGroups: [BREAD_GLUTEN_OPTION],
        tags: ['salado', 'tostado', 'clasico', 'jamon', 'queso', 'brunch', 'almuerzo'],
      },
      {
        id: 'chipacitos-calentitos',
        name: 'Chipacitos Calentitos (x3)',
        category: 'salado',
        price: 4900,
        description:
          'Receta litoraleña con fécula de mandioca y queso estacionado, horneados en el momento.',
        image:
          'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=640&q=80',
        badges: ['Sin TACC', 'Veggie'],
        popularScore: 90,
        prepMinutes: 6,
        tags: ['salado', 'chipa', 'sin tacc', 'veggie', 'flat white', 'litoral', 'caliente'],
      },
    ],
  },

  /*
   * Segundo comercio de demostración (escalabilidad multi-tenant en segundos).
   * Probá abrir /origen?mesa=2 o /origen/admin para ver el cambio total de paleta OKLCH y carta.
   */
  origen: {
    id: 'origen',
    name: 'Origen Tostadores',
    shortName: 'Origen',
    tagline: 'Tostadero urbano de filtro y panadería de fermentación lenta.',
    address: 'Bv. Gálvez 1420',
    city: 'Santa Fe',
    instagramHandle: '@origen_tostadores',
    instagramUrl: 'https://www.instagram.com/',
    whatsappPhone: '5493425550199',
    hours: 'Mar a dom 8:00 a 20:30',
    petFriendly: true,
    logoUrl: '/brands/bohemia-logo.jpg',
    heroImageUrl:
      'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
    tableCount: 8,
    theme: {
      brandPrimary: 'oklch(34% 0.082 252)',
      brandPrimaryForeground: 'oklch(98% 0.005 240)',
      brandSecondary: 'oklch(54% 0.088 38)',
      brandSecondaryForeground: 'oklch(99% 0.004 82)',
      brandAccent: 'oklch(72% 0.115 142)',
      brandAccentForeground: 'oklch(20% 0.02 240)',
      surfaceBase: 'oklch(97.8% 0.006 240)',
      surfaceCard: 'oklch(99.6% 0.002 240)',
      surfaceSubtle: 'oklch(93.5% 0.012 245)',
      textPrimary: 'oklch(20% 0.02 252)',
      textMuted: 'oklch(46% 0.02 248)',
      borderSubtle: 'oklch(88% 0.012 245)',
      metaThemeColor: '#F6F8FB',
    },
    categories: [
      { id: 'cafeteria', label: 'Cafetería' },
      { id: 'jugos', label: 'Jugos & Frescos' },
      { id: 'dulce', label: 'Dulce & Pastelería' },
      { id: 'salado', label: 'Salado & Brunch' },
    ],
    loyaltyConfig: {
      arsPerPoint: 1000,
      welcomeBonusPoints: 5,
      rewards: [
        {
          id: 'reward-origen-cookie',
          title: 'Cookie de Avellanas o Pieza de Panadería',
          pointsCost: 35,
          description: 'Chocolate al 70% y avellanas tostadas con sal marina (~4-5 visitas)',
        },
        {
          id: 'reward-origen-v60',
          title: 'Filtrado V60 / Café de Especialidad a elección',
          pointsCost: 60,
          description: 'Tueste claro de especialidad recién filtrado (~7-8 visitas)',
        },
        {
          id: 'reward-origen-brunch',
          title: 'Desayuno o Merienda Origen Completa',
          pointsCost: 120,
          description: 'Filtrado V60, focaccia con palta y prensado cítrico (~14-15 visitas)',
        },
      ],
    },
    club: {
      name: 'Club Origen',
      rewardTitle: 'Desayuno o Merienda Origen Completa',
      pointsRequired: 120,
      welcomeCouponCode: 'ORIGEN15',
      welcomeCouponBenefit: '15% off en bolsa de café en grano',
    },
    menu: [
      {
        id: 'origen-v60',
        name: 'Filtrado V60 Colombia',
        category: 'cafeteria',
        price: 5600,
        description: 'Tueste claro con notas a durazno, miel y cacao suave. 250 ml.',
        image:
          'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Sin TACC', 'Veggie'],
        popularScore: 95,
        prepMinutes: 6,
        tags: ['cafe', 'filtrado', 'sin tacc'],
      },
      {
        id: 'origen-toston',
        name: 'Focaccia con Palta y Huevo',
        category: 'salado',
        price: 9400,
        description: 'Focaccia tibia de romero con palta, huevo cremoso y oliva virgen.',
        image:
          'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Veggie'],
        popularScore: 92,
        prepMinutes: 8,
        tags: ['salado', 'brunch', 'veggie'],
      },
      {
        id: 'origen-jugo',
        name: 'Prensado Cítrico',
        category: 'jugos',
        price: 6800,
        description: 'Naranja, zanahoria y un punto de jengibre fresco.',
        image:
          'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=640&q=80',
        badges: ['Sin TACC', 'Veggie'],
        popularScore: 89,
        prepMinutes: 4,
        tags: ['jugo', 'fresco', 'sin tacc'],
      },
      {
        id: 'origen-cookie',
        name: 'Cookie de Avellanas',
        category: 'dulce',
        price: 4200,
        description: 'Chocolate al 70% y avellanas tostadas con escamas de sal marina.',
        image:
          'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?auto=format&fit=crop&w=640&q=80',
        badges: ['Recomendado', 'Veggie'],
        popularScore: 90,
        prepMinutes: 2,
        tags: ['dulce', 'cookie'],
      },
    ],
  },
}

export const DEFAULT_TENANT_ID = 'bohemia'

export function getTenantExact(tenantId?: string): TenantConfig | null {
  if (!tenantId) return null
  return TENANTS[tenantId.trim().toLowerCase()] ?? null
}

export function resolveTenant(tenantId?: string): TenantConfig {
  return getTenantExact(tenantId) ?? TENANTS[DEFAULT_TENANT_ID]
}

export function getMaxRewardPoints(tenant: TenantConfig): number {
  const costs = tenant.loyaltyConfig.rewards.map((r) => r.pointsCost)
  return costs.length > 0 ? Math.max(...costs) : tenant.club.pointsRequired
}
