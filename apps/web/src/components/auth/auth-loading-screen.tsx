import { ThemeToggle } from '@/components/layout/theme-toggle'

export function AuthLoadingScreen() {
  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div className="pointer-events-none absolute -top-40 -left-40 size-96 rounded-full bg-primary/15 blur-3xl" />
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="auth-page-enter relative w-full max-w-[28rem] rounded-card border border-border bg-card p-6 shadow-overlay sm:p-9" role="status" aria-live="polite">
        <span className="sr-only">Restoring your secure session</span>
        <div className="mb-8 flex items-center gap-3" aria-hidden="true">
          <div className="size-11 shrink-0 animate-pulse rounded-xl bg-muted" />
          <div className="grid gap-2">
            <div className="h-3 w-24 animate-pulse rounded-full bg-muted" />
            <div className="h-7 w-44 animate-pulse rounded-md bg-muted" />
          </div>
        </div>
        <div className="mb-6 grid gap-2" aria-hidden="true">
          <div className="h-4 w-full max-w-[19rem] animate-pulse rounded-full bg-muted" />
          <div className="h-4 w-2/3 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="grid gap-4" aria-hidden="true">
          <div className="grid gap-1.5">
            <div className="h-4 w-28 animate-pulse rounded-full bg-muted" />
            <div className="h-11 w-full animate-pulse rounded-md border border-border bg-muted/70" />
          </div>
          <div className="grid gap-1.5">
            <div className="h-4 w-20 animate-pulse rounded-full bg-muted" />
            <div className="h-11 w-full animate-pulse rounded-md border border-border bg-muted/70" />
          </div>
          <div className="h-11 w-full animate-pulse rounded-full bg-muted" />
        </div>
        <div className="mx-auto mt-6 h-4 w-52 animate-pulse rounded-full bg-muted" aria-hidden="true" />
      </div>
    </div>
  )
}
