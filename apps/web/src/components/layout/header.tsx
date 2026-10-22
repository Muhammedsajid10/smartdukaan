import { ChevronDown, LogOut, Menu, Search } from 'lucide-react'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { shopProfiles } from '@/data/shops'
import { useAuth } from '@/context/auth-context'
import { useDemoStore } from '@/context/demo-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur-md min-[860px]:gap-4 min-[860px]:px-8">
      <Button type="button" variant="ghost" size="icon" className="min-[860px]:hidden" onClick={onMenu} aria-label="Open navigation">
        <Menu />
      </Button>
      <label className="relative hidden min-w-0 flex-1 max-w-md min-[560px]:block">
        <span className="sr-only">Search products, bills, customers</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
        <Input className="rounded-full pl-9" placeholder="Search products, bills, customers" />
      </label>
      {choices.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="max-w-[34vw] font-semibold sm:max-w-none">
              <span className="truncate">{shop.profile.name}</span>
              <ChevronDown className="text-muted-foreground" />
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
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <p className="hidden text-[12.5px] font-medium text-subtle md:block">Shop day {formatDate(DEMO_TODAY)}</p>
        <span
          className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-1 text-[12.5px] font-semibold text-accent-strong"
          title="Sample data only. Actions stay in this browser session and reset on refresh. Nothing is saved to a database."
        >
          <span className="sm:hidden">Demo</span>
          <span className="hidden sm:inline">Demo session · not a live shop</span>
        </span>
        <ThemeToggle />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-11 max-w-48 gap-2 rounded-full px-1.5"
            aria-label={`Account menu for ${user?.name ?? 'current user'}`}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-extrabold text-accent-strong">
              {initials}
            </span>
            <span className="hidden truncate text-sm font-semibold sm:inline">{user?.name}</span>
            <ChevronDown className="hidden size-4 text-muted-foreground sm:block" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>
            <span className="block text-sm text-foreground">{user?.name}</span>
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
