import { MotionConfig } from 'motion/react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DEFAULT_TENANT_ID } from '@/config/tenants'
import { AdminDashboardPage } from '@/pages/AdminDashboardPage'
import { ClientMenuPage } from '@/pages/ClientMenuPage'

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route
            path="/"
            element={<Navigate to={`/${DEFAULT_TENANT_ID}?mesa=4`} replace />}
          />
          <Route path="/:tenantId/admin" element={<AdminDashboardPage />} />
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
