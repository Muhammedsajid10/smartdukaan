import { Menu } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { mobileShortcuts, navItems } from '@/data/navigation'
import { cn } from '@/lib/utils'

export function MobileNav({ onMore }: { onMore: () => void }) {
  const shortcuts = navItems.filter((item) => mobileShortcuts.includes(item.to))
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] lg:hidden"
      aria-label="Shortcuts"
    >
      <ul className="grid grid-cols-4">
        {shortcuts.map((item) => {
          const Icon = item.icon
          return (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-14 flex-col items-center justify-center gap-1 text-[11px]',
                    isActive ? 'text-primary' : 'text-muted-foreground',
                  )
                }
              >
                <Icon className="size-4" />
                {item.label.split(' ')[0]}
              </NavLink>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            className="flex min-h-14 w-full flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground"
          >
            <Menu className="size-4" />
            More
          </button>
        </li>
      </ul>
    </nav>
  )
}
