import { useEffect, useRef, useState } from 'react'
import { applyTenantTheme, resolveTenant } from '@/config/tenants'
import { realtimeStore } from '@/services/realtimeStore'
import type { LiveAlert, TenantConfig, TenantRuntimeState } from '@/types/domain'

interface UseTenantRealtimeOptions {
  onIncomingAlert?: (alert: LiveAlert) => void
}

export function useTenantRealtime(
  tenantId: string | undefined,
  options?: UseTenantRealtimeOptions
): {
  tenant: TenantConfig
  state: TenantRuntimeState
} {
  const tenant = resolveTenant(tenantId)
  const [state, setState] = useState<TenantRuntimeState>(() =>
    realtimeStore.getState(tenant.id)
  )
  const alertCbRef = useRef(options?.onIncomingAlert)
  alertCbRef.current = options?.onIncomingAlert

  useEffect(() => {
    applyTenantTheme(tenant)
    setState(realtimeStore.getState(tenant.id))

    const unsubscribe = realtimeStore.subscribe(tenant.id, (nextState, alert) => {
      setState(nextState)
      if (alert && alertCbRef.current) {
        alertCbRef.current(alert)
      }
    })

    return unsubscribe
  }, [tenant.id])

  return { tenant, state }
}
