import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Armchair,
  BookOpenCheck,
  CalendarDays,
  Clock3,
  Flame,
  Gauge,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  ReceiptText,
  ShoppingBag,
  SlidersHorizontal,
  Sun,
  UserRoundCog,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { ROLE_LABELS } from '@/src/lib/utils';
import type { PermissionKey } from '@/src/types';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Gauge;
  permission: PermissionKey;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: Gauge, permission: 'dashboard' },
  { to: '/tables', label: 'Tables & QR', icon: Armchair, permission: 'tables' },
  { to: '/waiter', label: 'Order Store', icon: ShoppingBag, permission: 'waiterOrders' },
  { to: '/orders', label: 'Orders', icon: BookOpenCheck, permission: 'orders' },
  { to: '/kitchen', label: 'Kitchen', icon: Flame, permission: 'kitchen' },
  { to: '/billing', label: 'Billing', icon: ReceiptText, permission: 'billing' },
  { to: '/menu', label: 'Menu', icon: UtensilsCrossed, permission: 'menu' },
  { to: '/reservations', label: 'Bookings', icon: CalendarDays, permission: 'reservations' },
  { to: '/inventory', label: 'Inventory', icon: PackageCheck, permission: 'inventory' },
  { to: '/employees', label: 'Staff', icon: UserRoundCog, permission: 'employees' },
  { to: '/attendance', label: 'Attendance', icon: Clock3, permission: 'attendance' },
  { to: '/analytics', label: 'Analytics', icon: Activity, permission: 'analytics' },
  { to: '/settings', label: 'Settings', icon: SlidersHorizontal, permission: 'settings' },
];

export function AppLayout({ children }: { children: ReactNode }) {
  const { restaurant, profile, role, hasPermission, signOut, isOnline, pendingOfflineCount } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  const allowedNav = NAV_ITEMS.filter((item) => hasPermission(item.permission));
  const isOrderStoreTable = /^\/waiter\/.+/.test(location.pathname);
  const currentLabel =
    allowedNav.find((n) => (n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)))?.label ||
    'Workspace';

  return (
    <div className="min-h-screen flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Floating Curved Glass Sidebar */}
      <aside
        className={`no-print glass-card overflow-hidden fixed lg:sticky top-3 bottom-3 left-3 lg:top-4 lg:bottom-auto lg:left-auto lg:my-4 lg:ml-4 lg:h-[calc(100vh-2rem)] z-40 w-56 shrink-0 flex flex-col transition-transform duration-300 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-[calc(100%+1.5rem)] lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 border-b border-[#cbb79e]/35 dark:border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#e8452e] text-white flex items-center justify-center shrink-0 shadow-[0_6px_16px_-4px_rgba(232,69,46,0.7)]">
              <UtensilsCrossed className="w-4 h-4" strokeWidth={2.2} />
            </span>
            <span className="text-base font-bold tracking-tight text-[#241710] dark:text-white truncate">
              {restaurant?.name || 'Mise'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-xl text-[#5e4637] dark:text-stone-400 hover:bg-[#e5d5c1]/70 dark:hover:bg-white/[0.08]"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-1">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `group flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-xl transition-all duration-200 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#e8452e] text-white font-semibold shadow-[0_8px_20px_-8px_rgba(232,69,46,0.75)]'
                      : 'text-[#5e4637] dark:text-stone-400 hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.07] hover:text-[#241710] dark:hover:text-white'
                  }`
                }
              >
                <Icon className="w-[17px] h-[17px] shrink-0 transition-transform duration-200 group-hover:scale-110" strokeWidth={1.9} />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-[#cbb79e]/35 dark:border-white/[0.08]">
          <div className="px-2.5 py-2 rounded-xl flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#241710] dark:text-white truncate">
                {profile?.displayName || 'Staff'}
              </p>
              <p className="text-[11px] text-[#6b5344] dark:text-stone-400">
                {role ? ROLE_LABELS[role] : 'Owner'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => signOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-xl text-[#5e4637] dark:text-stone-400 hover:text-white hover:bg-[#e8452e] transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!isOrderStoreTable && (
          <header className="no-print glass-card sticky top-3 lg:top-4 z-20 mx-3 sm:mx-5 lg:mx-6 mt-3 lg:mt-4 h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-2 rounded-xl glass-control"
                aria-label="Open sidebar"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 text-sm text-[#6b5344] dark:text-stone-400 truncate">
                <span className="hidden sm:inline">Mise</span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-semibold text-[#241710] dark:text-white truncate">{currentLabel}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {(!isOnline || pendingOfflineCount > 0) && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 px-3 py-1.5 rounded-xl glass-control">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">
                    {!isOnline ? 'Offline' : `${pendingOfflineCount} pending`}
                  </span>
                </div>
              )}

              {/* Clear UI Theme Toggle: Black / Off-White Brown */}
              <button
                type="button"
                onClick={toggleTheme}
                className="glass-control inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-semibold cursor-pointer hover:scale-[1.02] active:scale-[0.97]"
                aria-label={`Switch to ${theme === 'dark' ? 'Off-White' : 'Black'} UI`}
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-[#f2644f]" />
                    <span className="hidden sm:inline">Off-White UI</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#2a1c13]" />
                    <span className="hidden sm:inline">Black UI</span>
                  </>
                )}
              </button>
            </div>
          </header>
        )}

        <main
          className={`flex-1 px-3 sm:px-5 lg:px-6 max-w-[1440px] w-full mx-auto ${
            isOrderStoreTable ? 'py-3 lg:py-4' : 'py-5 lg:py-6'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
