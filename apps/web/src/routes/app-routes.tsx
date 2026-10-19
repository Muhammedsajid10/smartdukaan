import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { useAuth } from '@/context/auth-context'
import { DemoStoreProvider } from '@/context/demo-store'
import { AppLayout } from '@/layouts/app-layout'
import { AiInventoryPage } from '@/pages/ai-inventory-page'
import { CustomerDetailPage } from '@/pages/customer-detail-page'
import { CustomersPage } from '@/pages/customers-page'
import { DailyClosingPage } from '@/pages/daily-closing-page'
import { DashboardPage } from '@/pages/dashboard-page'
import { DeniedPage } from '@/pages/denied-page'
import { ExpensesPage } from '@/pages/expenses-page'
import { LoginPage } from '@/pages/login-page'
import { NotFoundPage } from '@/pages/not-found-page'
import { OnlineTransferPage } from '@/pages/online-transfer-page'
import { PosPage } from '@/pages/pos-page'
import { ProductDetailPage } from '@/pages/product-detail-page'
import { ProductsPage } from '@/pages/products-page'
import { PurchasesPage } from '@/pages/purchases-page'
import { RechargePage } from '@/pages/recharge-page'
import { ReportsPage } from '@/pages/reports-page'
import { ServicesPage } from '@/pages/services-page'
import { SettingsPage } from '@/pages/settings-page'
import { StockCountPage } from '@/pages/stock-count-page'
import type { Role } from '@/types/domain'

function RequireAuth() {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  return <Outlet />
}

function RequireRole({ allow }: { allow: Role[] }) {
  const { user } = useAuth()
  if (!user || !allow.includes(user.role)) return <DeniedPage />
  return <Outlet />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<DemoStoreProvider />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="pos" element={<PosPage />} />
            <Route path="ai-inventory" element={<AiInventoryPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="products/:productId" element={<ProductDetailPage />} />
            <Route path="purchases" element={<PurchasesPage />} />
            <Route path="stock-count" element={<StockCountPage />} />
            <Route path="recharge" element={<RechargePage />} />
            <Route path="online-transfer" element={<OnlineTransferPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="customers/:customerId" element={<CustomerDetailPage />} />
            <Route path="services" element={<ServicesPage />} />
            <Route path="daily-closing" element={<DailyClosingPage />} />
            <Route element={<RequireRole allow={['owner']} />}>
              <Route path="expenses" element={<ExpensesPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  )
}
