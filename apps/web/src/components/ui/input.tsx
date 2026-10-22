import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const controlClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground shadow-none outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/25'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn('flex', controlClass, className)} {...props} />
}
