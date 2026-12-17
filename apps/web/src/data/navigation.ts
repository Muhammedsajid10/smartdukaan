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
  Building2,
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
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['owner', 'admin', 'manager', 'cashier', 'staff'], end: true },
  { to: '/pos', label: 'POS / Sales', icon: ShoppingCart, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/ai-inventory', label: 'AI Inventory', icon: Sparkles, roles: ['owner', 'admin', 'manager', 'staff'] },
  { to: '/products', label: 'Products & Stock', icon: Package, roles: ['owner', 'admin', 'manager', 'cashier', 'staff'] },
  { to: '/purchases', label: 'Purchases', icon: Truck, roles: ['owner', 'admin', 'manager'] },
  { to: '/suppliers', label: 'Suppliers', icon: Building2, roles: ['owner', 'admin', 'manager'] },
  { to: '/stock-count', label: 'Stock Count', icon: ClipboardCheck, roles: ['owner', 'admin', 'manager', 'staff'] },
  { to: '/recharge', label: 'Recharge', icon: Smartphone, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/online-transfer', label: 'Online Transfer', icon: ArrowLeftRight, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/customers', label: 'Customers / Credit', icon: Users, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/members', label: 'Members', icon: Users, roles: ['owner', 'admin', 'manager'] },
  { to: '/services', label: 'Services / Print', icon: Printer, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/expenses', label: 'Expenses', icon: Receipt, roles: ['owner'] },
  { to: '/daily-closing', label: 'Daily Closing', icon: Wallet, roles: ['owner', 'admin', 'manager', 'cashier'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['owner'] },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['owner'] },
]

export const mobileShortcuts = ['/', '/pos', '/ai-inventory']
