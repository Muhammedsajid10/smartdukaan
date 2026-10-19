import { NavLink } from 'react-router-dom'
import { navItems } from '@/data/navigation'
import { useAuth } from '@/context/auth-context'
import { cn } from '@/lib/utils'

export function Sidebar({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const { user } = useAuth()
  const items = navItems.filter((item) => (user ? item.roles.includes(user.role) : false))

  return (
    <aside className={cn('flex h-full w-64 shrink-0 flex-col border-r border-border bg-sidebar', className)}>
      <div className="flex items-center gap-2 px-4 py-4">
        <span className="flex size-8 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">
          SD
        </span>
        <div>
          <p className="text-sm font-semibold">SmartDukaan</p>
          <p className="text-xs text-muted-foreground">Mobile shop</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-4" aria-label="Main">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring',
                  isActive ? 'bg-primary/15 font-medium text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                )
              }
            >
              <Icon className="size-4" />
              {item.label}
            </NavLink>
          )
        })}
      </nav>
    </aside>
  )
}
