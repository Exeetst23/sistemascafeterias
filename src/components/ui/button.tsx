import { cva, type VariantProps } from 'class-variance-authority'
import { motion, type HTMLMotionProps } from 'motion/react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[color,background-color,border-color,opacity,box-shadow] duration-150 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-ring-offset disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-xs hover:opacity-92 hover:shadow-sm',
        secondary:
          'bg-secondary text-secondary-foreground shadow-xs hover:opacity-92 hover:shadow-sm',
        accent:
          'bg-accent text-accent-foreground shadow-xs hover:opacity-92 hover:shadow-sm',
        outline:
          'border border-border bg-card text-foreground hover:bg-subtle hover:border-border',
        subtle: 'bg-subtle text-foreground hover:bg-border/70',
        ghost: 'text-foreground hover:bg-subtle',
        destructive:
          'bg-destructive text-destructive-foreground shadow-xs hover:opacity-92 hover:shadow-sm',
      },
      size: {
        sm: 'h-10 px-3.5 text-xs rounded-md',
        default: 'h-11 px-4 py-2',
        lg: 'h-12 px-6 text-base rounded-xl',
        icon: 'size-11 rounded-lg',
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
  disabled,
  ...props
}: ButtonProps) {
  const motionProps = props as Omit<
    HTMLMotionProps<'button'>,
    'ref' | 'type' | 'className' | 'disabled'
  >

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.6 }}
      className={cn(buttonVariants({ variant, size, className }))}
      {...motionProps}
    />
  )
}
