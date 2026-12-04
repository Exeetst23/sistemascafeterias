import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-primary-soft text-primary',
        secondary: 'bg-secondary-soft text-foreground',
        accent: 'bg-accent-soft text-foreground',
        outline: 'border border-border bg-card text-muted-foreground',
        free: 'bg-free-soft text-status-free',
        waiter: 'bg-waiter-soft text-foreground border border-status-waiter/40',
        bill: 'bg-bill-soft text-status-bill border border-status-bill/35',
        occupied: 'bg-subtle text-status-occupied',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />
}
