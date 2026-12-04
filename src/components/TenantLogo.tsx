import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import type { TenantConfig } from '@/types/domain'

interface TenantLogoProps {
  tenant: TenantConfig
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

const SIZE_MAP = {
  sm: 'size-9 text-base',
  md: 'size-11 text-lg',
  lg: 'size-14 text-2xl',
  xl: 'size-20 text-4xl',
}

export function TenantLogo({ tenant, size = 'md', className }: TenantLogoProps) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [tenant.id, tenant.logoUrl])

  const useImage =
    Boolean(tenant.logoUrl) &&
    (tenant.id === 'bohemia' || tenant.logoUrl !== '/brands/bohemia-logo.jpg') &&
    !imgFailed

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-full border border-secondary/35 bg-card flex items-center justify-center',
        SIZE_MAP[size],
        className
      )}
    >
      {useImage ? (
        <img
          src={tenant.logoUrl}
          alt={`Logo de ${tenant.name}`}
          className="size-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="font-editorial italic font-semibold text-primary">
          {tenant.shortName.slice(0, 1)}
        </span>
      )}
    </div>
  )
}
