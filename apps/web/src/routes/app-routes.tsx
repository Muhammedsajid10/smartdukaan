import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { LoadingBlock } from '@/components/shared/common'
import { AuthLoadingScreen } from '@/components/auth/auth-loading-screen'
import { useAuth } from '@/context/auth-context'
import { DemoStoreProvider } from '@/context/demo-store'
import { ShopProvider, useShopManagement } from '@/context/shop-context'
import { AppLayout } from '@/layouts/app-layout'
import type { Role } from '@/types/domain'

const AiInventoryPage = lazy(() => import('@/pages/ai-inventory-page').then((module) => ({ default: module.AiInventoryPage })))
const CustomerDetailPage = lazy(() => import('@/pages/customer-detail-page').then((module) => ({ default: module.CustomerDetailPage })))
const CustomersPage = lazy(() => import('@/pages/customers-page').then((module) => ({ default: module.CustomersPage })))
const DailyClosingPage = lazy(() => import('@/pages/daily-closing-page').then((module) => ({ default: module.DailyClosingPage })))
const DashboardPage = lazy(() => import('@/pages/dashboard-page').then((module) => ({ default: module.DashboardPage })))
const DeniedPage = lazy(() => import('@/pages/denied-page').then((module) => ({ default: module.DeniedPage })))
const ExpensesPage = lazy(() => import('@/pages/expenses-page').then((module) => ({ default: module.ExpensesPage })))
const LoginPage = lazy(() => import('@/pages/login-page').then((module) => ({ default: module.LoginPage })))
const MemberManagementPage = lazy(() => import('@/pages/member-management-page').then((module) => ({ default: module.MemberManagementPage })))
const RegisterPage = lazy(() => import('@/pages/register-page').then((module) => ({ default: module.RegisterPage })))
const NotFoundPage = lazy(() => import('@/pages/not-found-page').then((module) => ({ default: module.NotFoundPage })))
const OnlineTransferPage = lazy(() => import('@/pages/online-transfer-page').then((module) => ({ default: module.OnlineTransferPage })))
const OnboardingPage = lazy(() => import('@/pages/onboarding-page').then((module) => ({ default: module.OnboardingPage })))
const PosPage = lazy(() => import('@/pages/pos-page').then((module) => ({ default: module.PosPage })))
const ProductDetailPage = lazy(() => import('@/pages/product-detail-page').then((module) => ({ default: module.ProductDetailPage })))
const ProductsPage = lazy(() => import('@/pages/products-page').then((module) => ({ default: module.ProductsPage })))
const PurchasesPage = lazy(() => import('@/pages/purchases-page').then((module) => ({ default: module.PurchasesPage })))
const SuppliersPage = lazy(() => import('@/pages/suppliers-page').then((module) => ({ default: module.SuppliersPage })))
const RechargePage = lazy(() => import('@/pages/recharge-page').then((module) => ({ default: module.RechargePage })))
const ReportsPage = lazy(() => import('@/pages/reports-page').then((module) => ({ default: module.ReportsPage })))
const ServicesPage = lazy(() => import('@/pages/services-page').then((module) => ({ default: module.ServicesPage })))
const SettingsPage = lazy(() => import('@/pages/settings-page').then((module) => ({ default: module.SettingsPage })))
const StockCountPage = lazy(() => import('@/pages/stock-count-page').then((module) => ({ default: module.StockCountPage })))

function RouteSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingBlock />}>{children}</Suspense>
}

function AuthRouteSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<AuthLoadingScreen />}>{children}</Suspense>
}

function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingBlock label="Restoring your session" />
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  return <Outlet />
}

function RequireRole({ allow }: { allow: Role[] }) {
  const { user } = useAuth()
  if (!user || !allow.includes(user.role)) return <DeniedPage />
  return <Outlet />
}

/**
 * Verified-empty redirect (DEF-2): only a current session whose active
 * memberships were successfully verified as empty is sent to first-shop
 * onboarding. Loading, failed verification (membershipValid=false or a
 * recorded error), and stale snapshots never trigger the redirect, and the
 * onboarding route itself is exempt to avoid loops. Suspended/removed
 * memberships do not appear in the active shop list, so such accounts are
 * treated as zero-membership here — matching the backend's active filter.
 */
function VerifiedEmptyRedirect() {
  const { user, loading: authLoading } = useAuth()
  const { membershipValid, loading: shopLoading, shops, error } = useShopManagement()
  const location = useLocation()
  const verifiedEmpty = Boolean(user) && !authLoading && !shopLoading && membershipValid && shops.length === 0 && !error
  if (verifiedEmpty && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" state={{ from: location }} replace />
  }
  return <Outlet />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <AuthRouteSuspense>
            <LoginPage />
          </AuthRouteSuspense>
        }
      />
      <Route
        path="/register"
        element={
          <AuthRouteSuspense>
            <RegisterPage />
          </AuthRouteSuspense>
        }
      />
      <Route element={<RequireAuth />}>
        <Route element={<DemoStoreProvider />}>
          <Route element={<ShopProvider />}>
            <Route element={<AppLayout />}>
            <Route element={<VerifiedEmptyRedirect />}>
            <Route
              element={
                <RouteSuspense>
                  <Outlet />
                </RouteSuspense>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="onboarding" element={<OnboardingPage />} />
              <Route path="pos" element={<PosPage />} />
              <Route path="ai-inventory" element={<AiInventoryPage />} />
              <Route path="products" element={<ProductsPage />} />
              <Route path="products/:productId" element={<ProductDetailPage />} />
              <Route path="purchases" element={<PurchasesPage />} />
              <Route path="purchases/:purchaseId" element={<PurchasesPage />} />
              <Route path="suppliers" element={<SuppliersPage />} />
              <Route path="stock-count" element={<StockCountPage />} />
              <Route path="recharge" element={<RechargePage />} />
              <Route path="online-transfer" element={<OnlineTransferPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="customers/:customerId" element={<CustomerDetailPage />} />
              <Route path="members" element={<MemberManagementPage />} />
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
          </Route>
        </Route>
      </Route>
    </Routes>
  )
}
