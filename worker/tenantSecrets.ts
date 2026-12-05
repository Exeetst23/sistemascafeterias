/**
 * Módulo exclusivo del Worker (nunca importado desde `src/`).
 * Centraliza las contraseñas iniciales administrativas por comercio (>= 6 caracteres)
 * con soporte para sobreescritura vía secreto `TENANT_ADMIN_PASSWORDS_JSON` en Cloudflare Workers.
 */

const DEFAULT_TENANT_ADMIN_PASSWORDS: Readonly<Record<string, string>> = {
  bohemia: 'bohemia2026',
  origen: 'origen2026',
}

export function resolveTenantDefaultAdminPassword(
  tenantId: string,
  envPasswordsJson?: string | null
): string | null {
  const normalizedId = tenantId.trim().toLowerCase()
  if (!normalizedId) return null

  if (typeof envPasswordsJson === 'string' && envPasswordsJson.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(envPasswordsJson) as Record<string, unknown>
      const override = parsed[normalizedId]
      if (typeof override === 'string' && override.trim().length >= 6) {
        return override.trim()
      }
    } catch {
      // Si el JSON del secreto está malformado, caer al mapa por defecto sin romper disponibilidad
    }
  }

  return DEFAULT_TENANT_ADMIN_PASSWORDS[normalizedId] ?? null
}

/** Alias de compatibilidad hacia `resolveTenantDefaultAdminPassword`. */
export const resolveTenantAdminPin = resolveTenantDefaultAdminPassword
