import type { TenantConfig } from '@/types/domain'

export function applyTenantTheme(tenant: TenantConfig): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const t = tenant.theme
  root.style.setProperty('--brand-primary', t.brandPrimary)
  root.style.setProperty('--brand-primary-foreground', t.brandPrimaryForeground)
  root.style.setProperty('--brand-secondary', t.brandSecondary)
  root.style.setProperty('--brand-secondary-foreground', t.brandSecondaryForeground)
  root.style.setProperty('--brand-accent', t.brandAccent)
  root.style.setProperty('--brand-accent-foreground', t.brandAccentForeground)
  root.style.setProperty('--surface-base', t.surfaceBase)
  root.style.setProperty('--surface-card', t.surfaceCard)
  root.style.setProperty('--surface-subtle', t.surfaceSubtle)
  root.style.setProperty('--text-primary', t.textPrimary)
  root.style.setProperty('--text-muted', t.textMuted)
  root.style.setProperty('--border-subtle', t.borderSubtle)

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute('content', t.metaThemeColor)
  }
}
