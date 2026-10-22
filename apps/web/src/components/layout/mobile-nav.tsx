import { Menu } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { mobileShortcuts, navItems } from '@/data/navigation'
import { cn } from '@/lib/utils'

export function MobileNav({ onMore }: { onMore: () => void }) {
  const shortcuts = navItems.filter((item) => mobileShortcuts.includes(item.to))
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] min-[860px]:hidden"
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
                    'relative flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-[12.5px] transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    isActive ? 'font-bold text-accent-strong' : 'text-muted-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" /> : null}
                    <Icon className="size-[18px]" aria-hidden="true" />
                    {item.label.split(' ')[0]}
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            className="flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Menu className="size-4" />
            More
          </button>
        </li>
      </ul>
    </nav>
  )
}
