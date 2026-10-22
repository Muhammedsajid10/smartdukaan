import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeftRight,
  ChevronRight,
  Package,
  Plus,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadingBlock, Money, SalesChart, StatusBadge } from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useAuth } from '@/context/auth-context'
import { DEMO_TODAY, addIsoDays } from '@/lib/constants'
import { formatDate, formatINR, formatWhen, greeting } from '@/lib/format'
import { attentionItems, cashSummary, chartDays, isLowStock, recentActivity, todaySalesTotal, totalDues } from '@/lib/metrics'
import { useInitialLoad } from '@/hooks/use-initial-load'
import { cn } from '@/lib/utils'

const actions = [
  { to: '/pos', title: 'New sale', icon: ShoppingCart },
  { to: '/ai-inventory', title: 'AI add stock', icon: Sparkles },
  { to: '/recharge', title: 'Recharge', icon: Smartphone },
  { to: '/daily-closing', title: 'Close day', icon: Wallet },
]

const activityStatuses = [
  'verified',
  'successful',
  'pending',
  'count_needed',
  'unknown',
  'failed',
  'paid',
  'partial',
  'due',
  'received',
  'in_progress',
  'ready',
  'delivered',
  'demo',
] as const

type ActivityStatus = (typeof activityStatuses)[number]

const attentionTone: Record<string, string> = {
  dues: 'bg-accent-soft text-accent-strong',
  count: 'bg-accent-soft text-accent-strong',
  low: 'bg-danger-bg text-destructive',
  recharge: 'bg-warning-bg text-warning',
  transfer: 'bg-warning-bg text-warning',
  jobs: 'bg-success-bg text-success',
}

function activityIcon(to: string): LucideIcon {
  if (to === '/pos') return ShoppingCart
  if (to === '/recharge') return Smartphone
  if (to === '/online-transfer') return ArrowLeftRight
  return Wallet
}

function activityParts(detail: string): { status?: ActivityStatus; text: string } {
  const [head, ...rest] = detail.split(' · ')
  const key = head?.toLowerCase().replaceAll(' ', '_')
  if (rest.length > 0 && activityStatuses.includes(key as ActivityStatus)) {
    return { status: key as ActivityStatus, text: rest.join(' · ') }
  }
  return { text: detail }
}

function iconTone(status?: ActivityStatus) {
  if (status === 'failed' || status === 'due') return 'bg-danger-bg text-destructive'
  if (status === 'pending' || status === 'partial' || status === 'in_progress') return 'bg-warning-bg text-warning'
  if (status === 'successful' || status === 'verified' || status === 'paid' || status === 'delivered') {
    return 'bg-success-bg text-success'
  }
  return 'bg-accent-soft text-accent-strong'
}

export function DashboardPage() {
  const { user } = useAuth()
  const { shop, data } = useDemoStore()
  const loading = useInitialLoad()
  const threshold = data.preferences.lowStockThreshold
  const low = shop.products.filter((product) => isLowStock(product, threshold)).length
  const cash = cashSummary(shop)
  const attention = attentionItems(shop, threshold)
  const activity = recentActivity(shop).filter((row) => row.at.slice(0, 10) >= addIsoDays(DEMO_TODAY, -1))
  const firstName = user?.name.split(' ')[0] ?? 'there'
  const title = `${greeting()}, ${firstName}`

  useEffect(() => {
    document.title = `${title} · SmartDukaan`
  }, [title])

  if (loading) return <LoadingBlock />

  return (
    <>
      <header>
        <h1 className="text-[34px] leading-none font-extrabold tracking-[-0.03em]">{title}</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-muted-foreground">
          {shop.profile.name} · what needs attention on this sample shop day.
          {data.preferences.showDemoHints
            ? ' Figures come from the sample books. A refresh clears anything you add in this session.'
            : ''}
        </p>
      </header>
      <Button asChild className="w-fit px-4">
        <Link to="/pos">
          <Plus />
          New sale
        </Link>
      </Button>
      <section className="grid gap-4 min-[560px]:grid-cols-2 min-[1100px]:grid-cols-[1.7fr_1fr_1fr_1fr]" aria-label="Today">
        <div className="flex min-h-44 flex-col justify-between rounded-card bg-hero p-6 text-hero-foreground">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-semibold text-hero-muted">Today's sales</p>
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-semibold">{formatDate(DEMO_TODAY)}</span>
          </div>
          <div>
            <p className="text-[48px] leading-none font-extrabold tracking-[-0.03em] tabular-nums">{formatINR(todaySalesTotal(shop))}</p>
            <p className="mt-2 text-sm text-hero-muted">Product bills only</p>
          </div>
        </div>
        <MetricCard
          icon={Wallet}
          tone="bg-success-bg text-success"
          label="Cash in drawer"
          value={formatINR(cash.expected)}
          hint="Matches the daily closing check"
        />
        <MetricCard
          icon={Users}
          tone="bg-warning-bg text-warning"
          label="Customer dues"
          value={formatINR(totalDues(shop))}
          hint="Open credit, not a new sale"
        />
        <MetricCard
          icon={Package}
          tone="bg-danger-bg text-destructive"
          label="Low-stock items"
          value={String(low)}
          hint={`Verified quantity at or below ${threshold}`}
        />
      </section>
      <section className="grid gap-4 min-[560px]:grid-cols-2 min-[860px]:grid-cols-4" aria-label="Quick actions">
        {actions.map((action) => {
          const Icon = action.icon
          return (
            <Link
              key={action.to}
              to={action.to}
              className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-border bg-card px-4 text-sm font-semibold transition-colors duration-150 hover:border-primary hover:shadow-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
            >
              <Icon className="size-4 text-muted-foreground" />
              {action.title}
            </Link>
          )
        })}
      </section>
      <section className="grid gap-4 min-[1100px]:grid-cols-5">
        <Card className="min-[1100px]:col-span-3">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent className="grid">
            {activity.length === 0 ? <p className="text-sm text-muted-foreground">No recent sample activity.</p> : null}
            {activity.map((row) => {
              const Icon = activityIcon(row.to)
              const parts = activityParts(row.detail)
              return (
                <Link
                  key={row.id}
                  to={row.to}
                  className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm transition-colors duration-150 hover:bg-accent"
                >
                  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', iconTone(parts.status))}>
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{row.title}</span>
                      {parts.status ? <StatusBadge status={parts.status} /> : null}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {formatWhen(row.at)} · {parts.text}
                    </span>
                  </span>
                  <Money value={row.amount} />
                </Link>
              )
            })}
          </CardContent>
        </Card>
        <Card className="min-[1100px]:col-span-2">
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
          </CardHeader>
          <CardContent className="grid">
            {attention.length === 0 ? <p className="text-sm text-muted-foreground">Nothing is waiting.</p> : null}
            {attention.map((item) => {
              const match = /^(\d+)\s+([\s\S]+)$/.exec(item.text)
              const count = match?.[1] ?? ''
              const label = match?.[2] ?? item.text
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className="flex items-center gap-3 rounded-lg px-1 py-2.5 text-sm transition-colors duration-150 hover:bg-accent"
                >
                  {count ? (
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                        attentionTone[item.id] ?? 'bg-secondary text-foreground',
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1">{label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              )
            })}
          </CardContent>
        </Card>
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Last 7 sample days</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <SalesChart days={chartDays(shop)} />
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <StatusBadge status="verified" />
            <span>Today’s bar follows product sales in this session.</span>
          </div>
        </CardContent>
      </Card>
    </>
  )
}

function MetricCard({
  icon: Icon,
  tone,
  label,
  value,
  hint,
}: {
  icon: LucideIcon
  tone: string
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="flex min-h-44 flex-col rounded-card border border-border bg-card p-6">
      <span className={cn('flex size-9 items-center justify-center rounded-xl', tone)}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <p className="mt-4 text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-[30px] leading-none font-extrabold tracking-[-0.03em] tabular-nums">{value}</p>
      <p className="mt-2 text-[12.5px] leading-5 text-subtle">{hint}</p>
    </div>
  )
}
