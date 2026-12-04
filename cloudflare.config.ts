import { defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'bohemia-cafe',
    compatibilityDate: '2026-12-03',
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      notFoundHandling: 'single-page-application',
    },
  },
})
