import { ChevronDown, LogOut, Menu, Search } from 'lucide-react'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { useAuth } from '@/context/auth-context'
import { useShopManagement } from '@/context/shop-context'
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

export function Header({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth()
  const { shops, activeShop, activeShopId, setActiveShopId } = useShopManagement()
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
      {shops.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" className="max-w-[34vw] font-semibold sm:max-w-none">
               <span className="truncate">{activeShop?.name ?? 'Select shop'}</span>
              <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
             <DropdownMenuLabel>Your shops</DropdownMenuLabel>
             {shops.map(({ shop: profile }) => (
               <DropdownMenuItem key={profile._id} onSelect={() => setActiveShopId(profile._id)}>
                 {profile.name}
                 {profile._id === activeShopId ? ' · current' : ''}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
         <p className="hidden text-[12.5px] font-medium text-subtle md:block">{activeShop?.timezone ?? 'Asia/Kolkata'}</p>
        <span
          className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-1 text-[12.5px] font-semibold text-accent-strong"
           title="Shop settings and membership changes are saved to SmartDukaan."
        >
           <span className="sm:hidden">Live</span>
           <span className="hidden sm:inline">Connected to SmartDukaan</span>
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
