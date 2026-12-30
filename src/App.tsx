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

function AppRoutes() {
  const { user, profile, restaurant, authReady, loadingData } = useAuth();

  if (!authReady || loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f1ea] dark:bg-[#050505]">
        <p className="text-sm font-medium text-[#6b5344] dark:text-stone-400">Loading workspace...</p>
      </div>
    );
  }

  if (!user || !profile || !restaurant) {
    return <LoginPage />;
  }

  if (!restaurant.onboardingCompleted) {
    return (
      <Routes>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="*" element={<Navigate to="/onboarding" replace />} />
      </Routes>
    );
  }

  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/tables" element={<TablesPage />} />
        <Route path="/waiter" element={<WaiterOrderPage />} />
        <Route path="/waiter/:tableId" element={<WaiterOrderPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/kitchen" element={<KitchenPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/reservations" element={<ReservationsPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/employees" element={<EmployeesPage />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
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
