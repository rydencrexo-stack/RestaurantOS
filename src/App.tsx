import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { ThemeProvider } from '@/src/context/ThemeContext';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { AppLayout } from '@/src/layouts/AppLayout';
import { LoginPage } from '@/src/pages/LoginPage';
import { OnboardingPage } from '@/src/pages/OnboardingPage';
import { DashboardPage } from '@/src/pages/DashboardPage';
import { TablesPage } from '@/src/pages/TablesPage';
import { WaiterOrderPage } from '@/src/pages/WaiterOrderPage';
import { OrdersPage } from '@/src/pages/OrdersPage';
import { KitchenPage } from '@/src/pages/KitchenPage';
import { BillingPage } from '@/src/pages/BillingPage';
import { MenuPage } from '@/src/pages/MenuPage';
import { EmployeesPage } from '@/src/pages/EmployeesPage';
import { AttendancePage } from '@/src/pages/AttendancePage';
import { ReservationsPage } from '@/src/pages/ReservationsPage';
import { InventoryPage } from '@/src/pages/InventoryPage';
import { AnalyticsPage } from '@/src/pages/AnalyticsPage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import { Button } from '@/src/components/ui/Primitives';
import type { PermissionKey } from '@/src/types';

const LANDING_ROUTES: Array<{ permission: PermissionKey; path: string }> = [
  { permission: 'dashboard', path: '/' },
  { permission: 'waiterOrders', path: '/waiter' },
  { permission: 'attendance', path: '/attendance' },
  { permission: 'orders', path: '/orders' },
  { permission: 'kitchen', path: '/kitchen' },
  { permission: 'tables', path: '/tables' },
  { permission: 'billing', path: '/billing' },
  { permission: 'menu', path: '/menu' },
  { permission: 'reservations', path: '/reservations' },
  { permission: 'inventory', path: '/inventory' },
  { permission: 'employees', path: '/employees' },
  { permission: 'analytics', path: '/analytics' },
  { permission: 'settings', path: '/settings' },
];

function RequirePermission({ permission, children }: { permission: PermissionKey; children: ReactNode }) {
  const { hasPermission } = useAuth();
  if (hasPermission(permission)) return <>{children}</>;
  const fallback = LANDING_ROUTES.find((r) => hasPermission(r.permission))?.path || '/attendance';
  return <Navigate to={fallback} replace />;
}

function AppRoutes() {
  const { user, profile, restaurant, authReady, loadingData, signOut, hasPermission } = useAuth();

  if (!authReady || loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EEE5D4] dark:bg-[#050505]">
        <p className="text-sm font-medium text-[#6b5344] dark:text-stone-400">Loading workspace...</p>
      </div>
    );
  }

  if (!user || !profile || !restaurant) {
    return <LoginPage />;
  }

  if (!profile.isActive) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#EEE5D4] dark:bg-[#050505]">
        <div className="glass-card max-w-md w-full p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-[#241710] dark:text-white">Account Deactivated</h1>
          <p className="text-sm text-[#6b5344] dark:text-stone-400">
            Your access to <span className="font-semibold">{restaurant.name}</span> has been paused by the restaurant owner.
          </p>
          <Button onClick={() => signOut()} className="w-full">
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  if (!restaurant.onboardingCompleted && profile.role === 'owner') {
    return (
      <Routes>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="*" element={<Navigate to="/onboarding" replace />} />
      </Routes>
    );
  }

  const defaultPath = LANDING_ROUTES.find((r) => hasPermission(r.permission))?.path || '/attendance';

  return (
    <AppLayout>
      <Routes>
        <Route
          path="/"
          element={
            hasPermission('dashboard') ? (
              <DashboardPage />
            ) : (
              <Navigate to={defaultPath === '/' ? '/attendance' : defaultPath} replace />
            )
          }
        />
        <Route path="/onboarding" element={<RequirePermission permission="settings"><OnboardingPage /></RequirePermission>} />
        <Route path="/tables" element={<RequirePermission permission="tables"><TablesPage /></RequirePermission>} />
        <Route path="/waiter" element={<RequirePermission permission="waiterOrders"><WaiterOrderPage /></RequirePermission>} />
        <Route path="/waiter/:tableId" element={<RequirePermission permission="waiterOrders"><WaiterOrderPage /></RequirePermission>} />
        <Route path="/orders" element={<RequirePermission permission="orders"><OrdersPage /></RequirePermission>} />
        <Route path="/kitchen" element={<RequirePermission permission="kitchen"><KitchenPage /></RequirePermission>} />
        <Route path="/billing" element={<RequirePermission permission="billing"><BillingPage /></RequirePermission>} />
        <Route path="/menu" element={<RequirePermission permission="menu"><MenuPage /></RequirePermission>} />
        <Route path="/reservations" element={<RequirePermission permission="reservations"><ReservationsPage /></RequirePermission>} />
        <Route path="/inventory" element={<RequirePermission permission="inventory"><InventoryPage /></RequirePermission>} />
        <Route path="/employees" element={<RequirePermission permission="employees"><EmployeesPage /></RequirePermission>} />
        <Route path="/attendance" element={<RequirePermission permission="attendance"><AttendancePage /></RequirePermission>} />
        <Route path="/analytics" element={<RequirePermission permission="analytics"><AnalyticsPage /></RequirePermission>} />
        <Route path="/settings" element={<RequirePermission permission="settings"><SettingsPage /></RequirePermission>} />
        <Route path="*" element={<Navigate to={defaultPath} replace />} />
      </Routes>
    </AppLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
