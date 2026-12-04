import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'bohemia-cafe',
    compatibilityDate: '2026-12-04',
    entrypoint: './worker/index.ts',
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({
        id: '7baa1a83-5d16-4526-a5b2-8423866599b8',
        name: 'sistemascafeterias-db',
      }),
      RESEND_API_KEY: bindings.secret(),
      APPS_SCRIPT_MAIL_URL: bindings.secret(),
    },
  },
})
