/**
 * Módulo exclusivo del Worker (nunca importado desde `src/`).
 * Centraliza los PINs administrativos por comercio con soporte para sobreescritura
 * en producción vía secreto `TENANT_ADMIN_PINS_JSON` en Cloudflare Workers.
 */

const DEFAULT_TENANT_ADMIN_PINS: Readonly<Record<string, string>> = {
  bohemia: '2026',
  origen: '1234',
}

export function resolveTenantAdminPin(
  tenantId: string,
  envPinsJson?: string | null
): string | null {
  const normalizedId = tenantId.trim().toLowerCase()
  if (!normalizedId) return null

  if (typeof envPinsJson === 'string' && envPinsJson.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(envPinsJson) as Record<string, unknown>
      const override = parsed[normalizedId]
      if (typeof override === 'string' && override.trim().length >= 4) {
        return override.trim()
      }
    } catch {
      // Si el JSON del secreto está malformado, caer al mapa por defecto sin romper disponibilidad
    }
  }

  return DEFAULT_TENANT_ADMIN_PINS[normalizedId] ?? null
}
