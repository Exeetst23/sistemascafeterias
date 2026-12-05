import { lazy, Suspense } from 'react'
import { MotionConfig } from 'motion/react'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { DEFAULT_TENANT_ID } from '@/config/tenants'
import { ClientMenuPage } from '@/pages/ClientMenuPage'

const AdminDashboardPage = lazy(() =>
  import('@/pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
)

const WaiterDashboardPage = lazy(() =>
  import('@/pages/WaiterDashboardPage').then((m) => ({ default: m.WaiterDashboardPage }))
)

function AdminRouteFallback() {
  return (
    <div className="min-h-dvh bg-background text-muted-foreground flex items-center justify-center text-sm font-medium">
      Cargando panel de gestión…
    </div>
  )
}

function WaiterRouteFallback() {
  return (
    <div className="min-h-dvh bg-background text-muted-foreground flex items-center justify-center text-sm font-medium">
      Cargando vista de salón para mozos…
    </div>
  )
}

function SilentAdminRedirect() {
  const { tenantId } = useParams()
  const targetTenant = tenantId?.trim() || DEFAULT_TENANT_ID
  return <Navigate to={`/${encodeURIComponent(targetTenant)}`} replace />
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route
            path="/"
            element={<Navigate to={`/${DEFAULT_TENANT_ID}?mesa=4`} replace />}
          />
          <Route
            path="/:tenantId/gestion"
            element={
              <Suspense fallback={<AdminRouteFallback />}>
                <AdminDashboardPage />
              </Suspense>
            }
          />
          <Route path="/:tenantId/admin" element={<SilentAdminRedirect />} />
          <Route path="/:tenantId/admin/*" element={<SilentAdminRedirect />} />
          <Route
            path="/:tenantId/mozo"
            element={
              <Suspense fallback={<WaiterRouteFallback />}>
                <WaiterDashboardPage />
              </Suspense>
            }
          />
          <Route path="/:tenantId" element={<ClientMenuPage />} />
          <Route
            path="*"
            element={<Navigate to={`/${DEFAULT_TENANT_ID}?mesa=4`} replace />}
          />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  )
}

export default App
