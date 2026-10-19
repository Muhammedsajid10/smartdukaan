import {
  ArrowLeftRight,
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  Package,
  Printer,
  Receipt,
  Settings,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/types/domain'

export type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  roles: Role[]
  end?: boolean
}

export const navItems: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['owner', 'employee'], end: true },
  { to: '/pos', label: 'POS / Sales', icon: ShoppingCart, roles: ['owner', 'employee'] },
  { to: '/ai-inventory', label: 'AI Inventory', icon: Sparkles, roles: ['owner', 'employee'] },
  { to: '/products', label: 'Products & Stock', icon: Package, roles: ['owner', 'employee'] },
  { to: '/purchases', label: 'Purchases', icon: Truck, roles: ['owner', 'employee'] },
  { to: '/stock-count', label: 'Stock Count', icon: ClipboardCheck, roles: ['owner', 'employee'] },
  { to: '/recharge', label: 'Recharge', icon: Smartphone, roles: ['owner', 'employee'] },
  { to: '/online-transfer', label: 'Online Transfer', icon: ArrowLeftRight, roles: ['owner', 'employee'] },
  { to: '/customers', label: 'Customers / Credit', icon: Users, roles: ['owner', 'employee'] },
  { to: '/services', label: 'Services / Print', icon: Printer, roles: ['owner', 'employee'] },
  { to: '/expenses', label: 'Expenses', icon: Receipt, roles: ['owner'] },
  { to: '/daily-closing', label: 'Daily Closing', icon: Wallet, roles: ['owner', 'employee'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['owner'] },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['owner'] },
]

export const mobileShortcuts = ['/', '/pos', '/ai-inventory']
