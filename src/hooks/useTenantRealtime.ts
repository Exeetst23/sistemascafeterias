import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { resolveTenant } from '@/config/tenants'
import { applyTenantTheme } from '@/lib/theme'
import { realtimeStore, type SyncMode } from '@/services/realtimeStore'
import type { LiveAlert, TenantConfig, TenantRuntimeState } from '@/types/domain'

export interface UseTenantRealtimeOptions {
  onIncomingAlert?: (alert: LiveAlert) => void
  onUnauthorized?: () => void
  pollIntervalMs?: number
  adminToken?: string | null
  waiterToken?: string | null
  /** @deprecated usar adminToken */
  adminPin?: string | null
  /** @deprecated usar waiterToken */
  waiterPin?: string | null
  enabled?: boolean
}

const MIN_FOCUS_PULL_COOLDOWN_MS = 1800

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
  const unauthorizedCbRef = useRef(options?.onUnauthorized)
  unauthorizedCbRef.current = options?.onUnauthorized
  const pollIntervalMs = options?.pollIntervalMs ?? 8000
  const hasAdminOption =
    options !== undefined && ('adminToken' in options || 'adminPin' in options)
  const adminToken =
    options && 'adminToken' in options ? options.adminToken : options?.adminPin
  const hasWaiterOption =
    options !== undefined && ('waiterToken' in options || 'waiterPin' in options)
  const waiterToken =
    options && 'waiterToken' in options ? options.waiterToken : options?.waiterPin
  const enabled = options?.enabled !== false

  const inFlightRef = useRef(false)
  const lastPullAtRef = useRef(0)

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

    if (!enabled) {
      return () => {
        unsubscribe()
      }
    }

    let active = true
    const pull = async (force = false) => {
      if (!active || inFlightRef.current) return
      const now = Date.now()
      if (!force && now - lastPullAtRef.current < MIN_FOCUS_PULL_COOLDOWN_MS) return

      inFlightRef.current = true
      lastPullAtRef.current = now
      try {
        const res = await realtimeStore.syncFromCloud(
          tenant.id,
          hasAdminOption || hasWaiterOption
            ? {
                ...(hasAdminOption ? { adminToken: adminToken ?? null } : {}),
                ...(hasWaiterOption ? { waiterToken: waiterToken ?? null } : {}),
              }
            : undefined
        )
        if (!active) return
        if (res.unauthorized && unauthorizedCbRef.current) {
          unauthorizedCbRef.current()
        }
        setSyncMode(res.connected ? 'cloud' : 'local')
      } finally {
        inFlightRef.current = false
      }
    }

    // Sincronización inmediata al montar o al desbloquear el PIN de Admin
    void pull(true)

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pull(false)
      }
    }, pollIntervalMs)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pull(false)
      }
    }

    const handleFocus = () => {
      void pull(false)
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
  }, [
    tenant.id,
    pollIntervalMs,
    hasAdminOption,
    adminToken,
    hasWaiterOption,
    waiterToken,
    enabled,
  ])

  return { tenant, state, syncMode }
}
