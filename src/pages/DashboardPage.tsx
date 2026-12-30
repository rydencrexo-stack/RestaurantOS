import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  CheckCircle2,
  IndianRupee,
  Plus,
  ShoppingBag,
  Users,
  Armchair,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { formatCurrency, formatDateTime, parseTimestamp, toDateInputValue } from '@/src/lib/utils';
import { CountUp } from '@/src/components/ui/CountUp';
import { Button, Card, EmptyState, Input, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import { WaiterDashboardView } from '@/src/components/WaiterDashboardView';
import type { AttendanceRecord, DiningTable, Invoice, Order } from '@/src/types';

type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

function GlassChartTooltip({
  active,
  payload,
  label,
  symbol,
}: {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
  symbol: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-dropdown rounded-2xl px-4 py-2.5 text-xs space-y-0.5 animate-pop-in">
      <p className="text-[#6b5344] dark:text-stone-400 font-medium">{label}</p>
      <p className="text-base font-bold font-mono tabular-nums text-[#e8452e]">
        {formatCurrency(Number(payload[0].value), symbol)}
      </p>
    </div>
  );
}

export function DashboardPage() {
  const { role } = useAuth();
  if (role === 'waiter') {
    return <WaiterDashboardView />;
  }
  return <OwnerDashboardView />;
}

function OwnerDashboardView() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';
  const [preset, setPreset] = useState<DateRangePreset>('today');
  const [customStart, setCustomStart] = useState(toDateInputValue());
  const [customEnd, setCustomEnd] = useState(toDateInputValue());
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);

  useEffect(() => {
    if (!restaurant?.id) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const rid = restaurant.id;
        const [ordersSnap, invSnap, tablesSnap, attSnap] = await Promise.all([
          getDocs(query(collection(db, 'restaurants', rid, 'orders'), orderBy('createdAt', 'desc'), limit(200))),
          getDocs(query(collection(db, 'restaurants', rid, 'invoices'), orderBy('createdAt', 'desc'), limit(200))),
          getDocs(query(collection(db, 'restaurants', rid, 'tables'), limit(100))),
          getDocs(query(collection(db, 'restaurants', rid, 'attendance'), limit(100))),
        ]);
        if (!active) return;
        setOrders(ordersSnap.docs.map((d) => d.data() as Order));
        setInvoices(invSnap.docs.map((d) => d.data() as Invoice));
        setTables(tablesSnap.docs.map((d) => d.data() as DiningTable));
        setAttendance(attSnap.docs.map((d) => d.data() as AttendanceRecord));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `restaurants/${restaurant.id}`);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [restaurant?.id]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    if (preset === 'yesterday') {
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
    } else if (preset === '7d') {
      start.setDate(start.getDate() - 6);
    } else if (preset === '30d') {
      start.setDate(start.getDate() - 29);
    } else if (preset === 'custom') {
      return {
        start: new Date(`${customStart}T00:00:00`),
        end: new Date(`${customEnd}T23:59:59`),
      };
    }
    return { start, end };
  }, [preset, customStart, customEnd]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const d = parseTimestamp(o.createdAt);
      return d ? d >= dateBounds.start && d <= dateBounds.end : false;
    });
  }, [orders, dateBounds]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const d = parseTimestamp(inv.createdAt);
      return d ? d >= dateBounds.start && d <= dateBounds.end : false;
    });
  }, [invoices, dateBounds]);

  const metrics = useMemo(() => {
    const totalSales = filteredOrders
      .filter((o) => o.status !== 'cancelled')
      .reduce((acc, o) => acc + (Number(o.subtotal) || 0), 0);
    const totalIncome = filteredInvoices.reduce((acc, inv) => acc + (Number(inv.paidAmount) || 0), 0);
    const pendingBills = invoices.filter(
      (inv) => inv.paymentStatus === 'pending' || inv.paymentStatus === 'partial'
    ).length;
    const completedOrders = filteredOrders.filter(
      (o) => o.status === 'completed' || o.status === 'served'
    ).length;
    const cancelledOrders = filteredOrders.filter((o) => o.status === 'cancelled').length;
    const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
    const emptyTables = tables.filter((t) => t.status === 'empty').length;
    const reservedTables = tables.filter((t) => t.status === 'reserved').length;
    const todayStr = toDateInputValue();
    const presentToday = attendance.filter((a) => a.date === todayStr && a.status !== 'leave').length;
    return {
      totalSales,
      totalOrders: filteredOrders.length,
      totalIncome,
      pendingBills,
      completedOrders,
      cancelledOrders,
      occupiedTables,
      emptyTables,
      reservedTables,
      presentToday,
    };
  }, [filteredOrders, filteredInvoices, invoices, tables, attendance]);

  const bestSellers = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    filteredOrders
      .filter((o) => o.status !== 'cancelled')
      .forEach((o) => {
        (o.items || []).forEach((item) => {
          const prev = map.get(item.name) || { name: item.name, qty: 0, revenue: 0 };
          prev.qty += item.quantity;
          prev.revenue += item.lineTotal;
          map.set(item.name, prev);
        });
      });
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty).slice(0, 6);
  }, [filteredOrders]);

  const maxDishQty = bestSellers[0]?.qty || 1;

  const revenueChartData = useMemo(() => {
    const map = new Map<string, number>();
    filteredInvoices.forEach((inv) => {
      const d = parseTimestamp(inv.createdAt);
      if (!d) return;
      const key =
        preset === 'today' || preset === 'yesterday'
          ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
          : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      map.set(key, (map.get(key) || 0) + (Number(inv.paidAmount) || 0));
    });
    return Array.from(map.entries()).map(([label, revenue]) => ({ label, revenue }));
  }, [filteredInvoices, preset]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Live pulse across revenue, orders, tables, and kitchen service."
        actions={
          <>
            {/* Curved Glass Animated Filter Bar */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7d', label: '7 Days' },
                  { id: '30d', label: '30 Days' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((tab) => {
                const active = preset === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPreset(tab.id)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-2xl transition-all duration-200 whitespace-nowrap cursor-pointer active:scale-95 ${
                      active
                        ? 'bg-[#e8452e] text-white shadow-[0_8px_20px_-6px_rgba(232,69,46,0.7)]'
                        : 'glass-control hover:-translate-y-0.5 text-[#5e4637] dark:text-stone-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <Link to="/waiter">
              <Button size="sm">
                <Plus className="w-3.5 h-3.5" />
                New Order
              </Button>
            </Link>
          </>
        }
      />

      {preset === 'custom' && (
        <div className="animate-fade-up flex flex-wrap items-center gap-3">
          <div className="w-44">
            <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
          </div>
          <span className="text-xs font-semibold text-[#6b5344] dark:text-stone-400">to</span>
          <div className="w-44">
            <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
          </div>
        </div>
      )}

      {/* Alive Curved Glass KPI Cards with BIG 0 -> target CountUp Numbers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4" >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Total Sales</span>
            <span className="w-9 h-9 rounded-2xl bg-[#e8452e]/15 text-[#e8452e] flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.totalSales} prefix={sym} decimals={0} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              <CountUp value={metrics.totalOrders} duration={650} /> orders placed
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Collected Income</span>
            <span className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.totalIncome} prefix={sym} decimals={0} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              <CountUp value={metrics.pendingBills} duration={650} /> pending bills
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Orders Completed</span>
            <span className="w-9 h-9 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.completedOrders} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              <CountUp value={metrics.cancelledOrders} duration={650} /> cancelled
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Floor Live</span>
            <span className="w-9 h-9 rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Armchair className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : (
                <>
                  <CountUp value={metrics.occupiedTables} />
                  <span className="text-lg font-medium text-[#6b5344] dark:text-stone-500 ml-1.5">
                    / {tables.length} occ
                  </span>
                </>
              )}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              {metrics.emptyTables} free · {metrics.reservedTables} reserved · {metrics.presentToday} staff in
            </p>
          </div>
        </Card>
      </div>

      {/* Floor Quick Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 animate-fade-up">
        <Link to="/tables" className="glass-card glass-card-hover p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Occupied</p>
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400"><CountUp value={metrics.occupiedTables} /></p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#6b5344] dark:text-stone-500" />
        </Link>
        <Link to="/tables" className="glass-card glass-card-hover p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Empty</p>
            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400"><CountUp value={metrics.emptyTables} /></p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#6b5344] dark:text-stone-500" />
        </Link>
        <Link to="/reservations" className="glass-card glass-card-hover p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Reserved</p>
            <p className="text-2xl font-bold text-sky-600 dark:text-sky-400"><CountUp value={metrics.reservedTables} /></p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#6b5344] dark:text-stone-500" />
        </Link>
        <Link to="/attendance" className="glass-card glass-card-hover p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Staff Checked In</p>
            <p className="text-2xl font-bold text-[#241710] dark:text-white flex items-center gap-2">
              <CountUp value={metrics.presentToday} />
              <Users className="w-4 h-4 text-[#e8452e]" />
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#6b5344] dark:text-stone-500" />
        </Link>
      </div>

      {/* Main Unique Realistic Area Chart + Best Sellers */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2 space-y-5 animate-fade-up">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#241710] dark:text-white">Revenue Curve</h2>
              <p className="text-xs text-[#6b5344] dark:text-stone-400">Collected invoice cashflow over selected window</p>
            </div>
            <Link
              to="/analytics"
              className="text-xs font-semibold text-[#e8452e] hover:underline inline-flex items-center gap-1"
            >
              Analytics <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {revenueChartData.length === 0 ? (
            <EmptyState
              title="No revenue recorded for this period"
              description="As soon as bills are settled at the counter, your live revenue curve draws here."
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueChartData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="miseTomatoArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#e8452e" stopOpacity={0.48} />
                      <stop offset="55%" stopColor="#e8452e" stopOpacity={0.14} />
                      <stop offset="100%" stopColor="#e8452e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 6" stroke="currentColor" strokeOpacity={0.12} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.65 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.65 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${sym}${v}`}
                  />
                  <Tooltip content={<GlassChartTooltip symbol={sym} />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#e8452e"
                    strokeWidth={3}
                    fill="url(#miseTomatoArea)"
                    dot={{ r: 4, fill: '#e8452e', strokeWidth: 2, stroke: '#fff' }}
                    activeDot={{ r: 6, fill: '#e8452e', strokeWidth: 3, stroke: 'rgba(232,69,46,0.35)' }}
                    animationDuration={1100}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Best Selling Dishes with Animated Bars */}
        <Card className="p-6 space-y-5 animate-fade-up">
          <div>
            <h2 className="text-base font-bold text-[#241710] dark:text-white">Top Dishes</h2>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Highest volume orders in period</p>
          </div>
          {bestSellers.length === 0 ? (
            <p className="text-sm text-[#6b5344] dark:text-stone-400 py-10 text-center">
              No dish sales in this window yet.
            </p>
          ) : (
            <div className="space-y-4">
              {bestSellers.map((dish, idx) => (
                <div key={dish.name} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold text-[#241710] dark:text-white truncate">
                      {idx + 1}. {dish.name}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#6b5344] dark:text-stone-300 shrink-0">
                      {dish.qty} · {formatCurrency(dish.revenue, sym)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#cbb79e]/40 dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#e8452e] to-[#f47a66] transition-all duration-700"
                      style={{ width: `${Math.max(8, Math.round((dish.qty / maxDishQty) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Transactions */}
      <Card className="overflow-hidden animate-fade-up">
        <div className="px-6 py-4 border-b border-[#cbb79e]/40 dark:border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#241710] dark:text-white">Recent Transactions</h2>
          <Link to="/billing" className="text-xs font-semibold text-[#e8452e] hover:underline">
            Open Billing
          </Link>
        </div>
        {filteredInvoices.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6b5344] dark:text-stone-400">
            No invoices finalized in this date range.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400 border-b border-[#cbb79e]/30 dark:border-white/[0.06]">
                <tr>
                  <th className="px-6 py-3.5">Invoice</th>
                  <th className="px-6 py-3.5">Table</th>
                  <th className="px-6 py-3.5">Customer</th>
                  <th className="px-6 py-3.5">Date</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/30 dark:divide-white/[0.06]">
                {filteredInvoices.slice(0, 10).map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#e5d5c1]/40 dark:hover:bg-white/[0.04] transition-colors">
                    <td className="px-6 py-3.5 font-mono text-xs">{inv.invoiceNumber}</td>
                    <td className="px-6 py-3.5 tabular-nums font-medium">Table {inv.tableNumber}</td>
                    <td className="px-6 py-3.5">{inv.customerName}</td>
                    <td className="px-6 py-3.5 text-xs text-[#6b5344] dark:text-stone-400 tabular-nums">
                      {formatDateTime(inv.createdAt)}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusText
                        label={inv.paymentStatus}
                        tone={inv.paymentStatus === 'paid' ? 'emerald' : inv.paymentStatus === 'partial' ? 'amber' : 'slate'}
                      />
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums font-bold">
                      {formatCurrency(inv.totalAmount, sym)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
