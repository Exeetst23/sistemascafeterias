import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-all duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-ring-offset disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:opacity-92',
        secondary: 'bg-secondary text-secondary-foreground hover:opacity-92',
        accent: 'bg-accent text-accent-foreground hover:opacity-92',
        outline:
          'border border-border bg-card text-foreground hover:bg-subtle',
        subtle: 'bg-subtle text-foreground hover:bg-border/70',
        ghost: 'text-foreground hover:bg-subtle',
        destructive:
          'bg-destructive text-destructive-foreground hover:opacity-92',
      },
      size: {
        sm: 'h-9 px-3 text-xs rounded-md',
        default: 'h-11 px-4 py-2',
        lg: 'h-12 px-6 text-base rounded-xl',
        icon: 'size-10 rounded-lg',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  ref?: React.Ref<HTMLButtonElement>
}

export function Button({
  className,
  variant,
  size,
  ref,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}
