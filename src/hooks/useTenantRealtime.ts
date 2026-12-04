import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { resolveTenant } from '@/config/tenants'
import { applyTenantTheme } from '@/lib/theme'
import { realtimeStore, type SyncMode } from '@/services/realtimeStore'
import type { LiveAlert, TenantConfig, TenantRuntimeState } from '@/types/domain'

export interface UseTenantRealtimeOptions {
  onIncomingAlert?: (alert: LiveAlert) => void
  pollIntervalMs?: number
  adminPin?: string | null
}

export function useTenantRealtime(
  tenantId: string | undefined,
  options?: UseTenantRealtimeOptions
): {
  tenant: TenantConfig
  state: TenantRuntimeState
  syncMode: SyncMode
} {
  const tenant = resolveTenant(tenantId)
  const [state, setState] = useState<TenantRuntimeState>(() =>
    realtimeStore.getState(tenant.id)
  )
  const [syncMode, setSyncMode] = useState<SyncMode>(() =>
    realtimeStore.getSyncMode()
  )
  const alertCbRef = useRef(options?.onIncomingAlert)
  alertCbRef.current = options?.onIncomingAlert
  const pollIntervalMs = options?.pollIntervalMs ?? 5000
  const hasAdminPinOption = options !== undefined && 'adminPin' in options
  const adminPin = options?.adminPin

  useLayoutEffect(() => {
    applyTenantTheme(tenant)
  }, [tenant])

  useEffect(() => {
    setState(realtimeStore.getState(tenant.id))
  }, [tenant])

  useEffect(() => {
    const unsubscribe = realtimeStore.subscribe(
      tenant.id,
      (nextState, alert, mode) => {
        setState(nextState)
        if (mode) setSyncMode(mode)
        if (alert && alertCbRef.current) {
          alertCbRef.current(alert)
        }
      }
    )

    let active = true
    const pull = async () => {
      if (!active) return
      const res = await realtimeStore.syncFromCloud(
        tenant.id,
        hasAdminPinOption ? { adminPin: adminPin ?? null } : undefined
      )
      if (!active) return
      setSyncMode(res.connected ? 'cloud' : 'local')
    }

    // Sincronización inmediata al montar o cuando se desbloquea el PIN de Admin
    void pull()

    // Polling periódico (2.5s en Admin, 5s en Cliente)
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pull()
      }
    }, pollIntervalMs)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pull()
      }
    }

    const handleFocus = () => {
      void pull()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleFocus)

    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleFocus)
      unsubscribe()
    }
  }, [tenant.id, pollIntervalMs, hasAdminPinOption, adminPin])

  return { tenant, state, syncMode }
}
