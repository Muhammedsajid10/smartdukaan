import { NavLink } from 'react-router-dom'
import { navItems, type NavItem } from '@/data/navigation'
import { useAuth } from '@/context/auth-context'
import { useShopManagement } from '@/context/shop-context'
import { cn } from '@/lib/utils'

const sections: { label: string; routes: string[] }[] = [
  { label: 'Overview', routes: ['/'] },
  { label: 'Sales', routes: ['/pos', '/ai-inventory'] },
  { label: 'Inventory', routes: ['/products', '/purchases', '/suppliers', '/stock-count'] },
  { label: 'Counter', routes: ['/recharge', '/online-transfer', '/customers', '/services', '/members'] },
  { label: 'Books', routes: ['/expenses', '/daily-closing', '/reports', '/settings'] },
]

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-[13px] font-extrabold tracking-tight text-primary-foreground',
        className,
      )}
    >
      SD
    </span>
  )
}

export function Sidebar({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const { user } = useAuth()
  const { activeShopId, shops } = useShopManagement()
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role ?? user?.role
  const items = navItems.filter((item) => (activeRole ? item.roles.includes(activeRole) : false))
  const claimed = new Set(sections.flatMap((section) => section.routes))
  const grouped = sections
    .map((section) => ({
      label: section.label,
      items: section.routes
        .map((to) => items.find((item) => item.to === to))
        .filter((item): item is NavItem => Boolean(item)),
    }))
    .filter((section) => section.items.length > 0)
  const rest = items.filter((item) => !claimed.has(item.to))
  if (rest.length > 0) grouped.push({ label: 'More', items: rest })

  return (
    <aside className={cn('flex h-full w-[248px] shrink-0 flex-col border-r border-border bg-sidebar', className)}>
      <div className="flex items-center gap-2.5 px-4 py-5">
        <BrandMark />
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold tracking-[-0.02em]">SmartDukaan</p>
          <p className="truncate text-[12.5px] text-subtle">Mobile shop</p>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Main">
        {grouped.map((section) => (
          <div key={section.label}>
            <p className="px-2.5 pb-1.5 text-[11px] font-bold tracking-[0.08em] text-subtle uppercase">{section.label}</p>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        isActive
                          ? 'bg-accent-soft font-bold text-accent-strong'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )
                    }
                  >
                    <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                    {item.label}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  )
}
