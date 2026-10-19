import { ChevronDown, LogOut, Menu } from 'lucide-react'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { shopProfiles } from '@/data/shops'
import { useAuth } from '@/context/auth-context'
import { useDemoStore } from '@/context/demo-store'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { formatDate } from '@/lib/format'
import { DEMO_TODAY } from '@/lib/constants'

export function Header({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth()
  const { shop, shopId, setShopId } = useDemoStore()
  const choices = shopProfiles.filter((profile) => user?.shopIds.includes(profile.id))
  const initials = (user?.name ?? 'Account')
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase()

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur lg:px-5">
      <Button type="button" variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open navigation">
        <Menu />
      </Button>
      {choices.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="max-w-[46vw] sm:max-w-none">
              <span className="truncate">{shop.profile.name}</span>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Sample shops</DropdownMenuLabel>
            {choices.map((profile) => (
              <DropdownMenuItem key={profile.id} onSelect={() => setShopId(profile.id)}>
                {profile.name}
                {profile.id === shopId ? ' · current' : ''}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <p className="truncate text-sm font-medium">{shop.profile.name}</p>
      )}
      <div className="ml-auto flex items-center gap-2">
        <p className="hidden text-xs text-muted-foreground md:block">Shop day {formatDate(DEMO_TODAY)}</p>
        <span
          className="rounded-full border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-primary"
          title="Sample data only. Actions stay in this browser session and reset on refresh. Nothing is saved to a database."
        >
          <span className="sm:hidden">Demo</span>
          <span className="hidden sm:inline">Demo session · not a live shop</span>
        </span>
        <ThemeToggle />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" className="max-w-40 px-2 sm:px-4" aria-label={`Account menu for ${user?.name ?? 'current user'}`}>
            <span className="sm:hidden">{initials}</span>
            <span className="hidden truncate sm:inline">{user?.name}</span>
            <ChevronDown className="hidden sm:block" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>
            <span className="block text-foreground">{user?.name}</span>
            <span className="block">{user?.role === 'owner' ? 'Owner' : 'Employee'}</span>
            <span className="block">{user?.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={logout}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
