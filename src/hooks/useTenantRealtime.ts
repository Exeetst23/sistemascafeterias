import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { resolveTenant } from '@/config/tenants'
import { applyTenantTheme } from '@/lib/theme'
import { realtimeStore, type SyncMode } from '@/services/realtimeStore'
import type { LiveAlert, TenantConfig, TenantRuntimeState } from '@/types/domain'

export interface UseTenantRealtimeOptions {
  onIncomingAlert?: (alert: LiveAlert) => void
  onUnauthorized?: () => void
  pollIntervalMs?: number
  adminPin?: string | null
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
  const hasAdminPinOption = options !== undefined && 'adminPin' in options
  const adminPin = options?.adminPin
  const hasWaiterPinOption = options !== undefined && 'waiterPin' in options
  const waiterPin = options?.waiterPin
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
          hasAdminPinOption || hasWaiterPinOption
            ? {
                ...(hasAdminPinOption ? { adminPin: adminPin ?? null } : {}),
                ...(hasWaiterPinOption ? { waiterPin: waiterPin ?? null } : {}),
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
    hasAdminPinOption,
    adminPin,
    hasWaiterPinOption,
    waiterPin,
    enabled,
  ])

  return { tenant, state, syncMode }
}
