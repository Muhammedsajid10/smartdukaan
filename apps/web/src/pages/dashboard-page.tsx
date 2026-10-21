import { Link } from 'react-router-dom'
import { Sparkles, ShoppingCart, Smartphone, Wallet } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DemoNote,
  LoadingBlock,
  Money,
  PageHeader,
  SalesChart,
  StatCard,
  StatusBadge,
} from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useAuth } from '@/context/auth-context'
import { DEMO_TODAY, addIsoDays } from '@/lib/constants'
import { formatINR, formatWhen, greeting } from '@/lib/format'
import { attentionItems, cashSummary, chartDays, isLowStock, recentActivity, todaySalesTotal, totalDues } from '@/lib/metrics'
import { useInitialLoad } from '@/hooks/use-initial-load'

const actions = [
  { to: '/pos', title: 'New sale', icon: ShoppingCart },
  { to: '/ai-inventory', title: 'AI add stock', icon: Sparkles },
  { to: '/recharge', title: 'Recharge', icon: Smartphone },
  { to: '/daily-closing', title: 'Close day', icon: Wallet },
]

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

  if (loading) return <LoadingBlock />

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={`${shop.profile.name} · what needs attention on this sample shop day.`}
      />
      <DemoNote>Figures come from the sample books. A refresh clears anything you add in this session.</DemoNote>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Today">
        <StatCard label="Today's sales" value={formatINR(todaySalesTotal(shop))} hint="Product bills only" />
        <StatCard label="Cash in drawer" value={formatINR(cash.expected)} hint="Matches the daily closing check" />
        <StatCard label="Customer dues" value={formatINR(totalDues(shop))} hint="Open credit, not a new sale" />
        <StatCard label="Low-stock items" value={String(low)} hint={`Verified quantity at or below ${threshold}`} />
      </section>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Quick actions">
        {actions.map((action) => {
          const Icon = action.icon
          return (
            <Link
              key={action.to}
              to={action.to}
              className="flex items-center gap-3 rounded-lg border border-border bg-card p-4 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-4 text-primary" />
              {action.title}
            </Link>
          )
        })}
      </section>
      <section className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {activity.length === 0 ? <p className="text-sm text-muted-foreground">No recent sample activity.</p> : null}
            {activity.map((row) => (
              <Link key={row.id} to={row.to} className="flex items-center justify-between gap-3 text-sm hover:text-primary">
                <span>
                  <span className="block font-medium">{row.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatWhen(row.at)} · {row.detail}
                  </span>
                </span>
                <Money value={row.amount} />
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {attention.length === 0 ? <p className="text-sm text-muted-foreground">Nothing is waiting.</p> : null}
            {attention.map((item) => (
              <Link key={item.id} to={item.to} className="rounded-md border border-border px-3 py-2 text-sm hover:bg-accent">
                {item.text}
              </Link>
            ))}
          </CardContent>
        </Card>
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Last 7 sample days</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <SalesChart days={chartDays(shop)} />
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <StatusBadge status="verified" />
            <span>Today’s bar follows product sales in this session.</span>
          </div>
        </CardContent>
      </Card>
    </>
  )
}
