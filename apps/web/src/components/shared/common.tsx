import { Link } from 'react-router-dom'
import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEMO_SAVE_NOTE } from '@/lib/constants'
import { formatDate, formatINR } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useDemoStore } from '@/context/demo-store'

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
}: {
  title: string
  description?: string
  actions?: ReactNode
  breadcrumbs?: { label: string; to?: string }[]
}) {
  useEffect(() => {
    document.title = `${title} · SmartDukaan`
  }, [title])

  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumbs ? (
          <nav aria-label="Breadcrumb" className="mb-2">
            <ol className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              {breadcrumbs.map((item, index) => (
                <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
                  {index > 0 ? <span aria-hidden="true">/</span> : null}
                  {item.to ? (
                    <Link className="transition-colors duration-150 hover:text-foreground" to={item.to}>
                      {item.label}
                    </Link>
                  ) : (
                    <span className="text-foreground">{item.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <h1 className="text-[34px] leading-none font-extrabold tracking-[-0.03em]">{title}</h1>
        {description ? <p className="mt-2 max-w-3xl text-[15px] leading-6 text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string
  htmlFor: string
  error?: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-[13px] leading-5 text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[13px] leading-5 text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export function TextField({
  id,
  label,
  error,
  hint,
  ...props
}: { id: string; label: string; error?: string; hint?: string } & ComponentProps<'input'>) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...props} />
    </Field>
  )
}

export function SelectField({
  id,
  label,
  value,
  onValueChange,
  options,
  placeholder = 'Select',
  disabled,
  error,
  hint,
}: {
  id: string
  label: string
  value: string
  onValueChange: (value: string) => void
  options: { value: string; label: string }[]
  placeholder?: string
  disabled?: boolean
  error?: string
  hint?: string
}) {
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger id={id} aria-invalid={error ? true : undefined}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

const statusMap = {
  verified: ['success', 'Verified'],
  successful: ['success', 'Successful'],
  pending: ['pending', 'Pending'],
  count_needed: ['warning', 'Count needed'],
  unknown: ['neutral', 'Unknown'],
  failed: ['danger', 'Failed'],
  paid: ['success', 'Paid'],
  partial: ['pending', 'Part-paid'],
  due: ['danger', 'Due'],
  received: ['neutral', 'Received'],
  in_progress: ['pending', 'In progress'],
  ready: ['warning', 'Ready'],
  delivered: ['success', 'Delivered'],
  demo: ['neutral', 'Demo'],
  active: ['success', 'Active'],
  inactive: ['neutral', 'Inactive'],
} as const

export function StatusBadge({ status }: { status: keyof typeof statusMap }) {
  const [variant, label] = statusMap[status]
  return <Badge variant={variant}>{label}</Badge>
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-card border border-dashed border-border bg-card px-6 py-12 text-center">
      <p className="text-sm font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm leading-5 text-muted-foreground">{body}</p>
    </div>
  )
}

export function ErrorState({ title, body }: { title: string; body: string }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-4">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-sm leading-5 text-muted-foreground">{body}</p>
    </div>
  )
}

export function LoadingBlock({ label = 'Loading sample data' }: { label?: string }) {
  return (
    <div role="status" className="grid gap-3" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="h-8 w-56 max-w-full animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-muted" />
      <div className="h-44 animate-pulse rounded-lg border border-border bg-card shadow-card" />
    </div>
  )
}

export function DemoNote({ children }: { children: ReactNode }) {
  const { data } = useDemoStore()
  if (!data.preferences.showDemoHints) return null
  return <p className="text-[13px] leading-5 text-muted-foreground">{children}</p>
}

export function ClosedDayBanner() {
  const { shop } = useDemoStore()
  if (!shop.cash.closed) return null
  return (
    <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm">
      This demo day is closed. Reopen it from Daily Closing before recording more money movement.
    </p>
  )
}

export function Money({ value }: { value: number }) {
  return <span className="tabular-nums tracking-tight">{formatINR(value)}</span>
}

export function PaginationBar({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number
  pageCount: number
  total: number
  onPage: (page: number) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[13px] text-muted-foreground">
        {total} item{total === 1 ? '' : 's'}
        {pageCount > 1 ? ` · page ${page} of ${pageCount}` : ''}
      </p>
      {pageCount > 1 ? (
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label={label}>
        {options.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                'min-h-9 rounded-md px-3 py-1.5 text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                selected ? 'bg-card font-medium text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pending,
  onConfirm,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  pending?: boolean
  onConfirm: () => void
  children?: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <p className="text-[13px] leading-5 text-muted-foreground">{DEMO_SAVE_NOTE}</p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={onConfirm} disabled={pending}>
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SalesChart({ days }: { days: { date: string; total: number }[] }) {
  const max = Math.max(...days.map((day) => day.total), 1)
  return (
    <div role="img" aria-label="Sample sales for the last seven shop days">
      <div className="flex h-32 items-end gap-2.5">
        {days.map((day) => (
          <div key={day.date} className="flex h-full min-w-0 flex-1 items-end">
            <div
              className="w-full rounded-t-md bg-primary/90"
              style={{ height: `${Math.max(6, (day.total / max) * 100)}%` }}
              title={`${formatDate(day.date)} ${formatINR(day.total)}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2.5">
        {days.map((day) => (
          <span key={day.date} className="min-w-0 flex-1 text-center text-xs tabular-nums text-muted-foreground">
            {day.date.slice(8)}
          </span>
        ))}
      </div>
    </div>
  )
}

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-h-40 flex-col rounded-card border border-border bg-card p-6">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-auto pt-3 text-[30px] leading-none font-extrabold tracking-[-0.03em] tabular-nums">{value}</p>
      {hint ? <p className="mt-2 text-[12.5px] leading-5 text-subtle">{hint}</p> : null}
    </div>
  )
}
