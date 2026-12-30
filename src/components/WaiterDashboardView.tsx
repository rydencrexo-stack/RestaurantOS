import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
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
  Armchair,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  IndianRupee,
  LogIn,
  LogOut,
  Plus,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { formatCurrency, formatDateTime, generateId, parseTimestamp, toDateInputValue } from '@/src/lib/utils';
import { CountUp } from '@/src/components/ui/CountUp';
import { Button, Card, EmptyState, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import type { AttendanceRecord, Order } from '@/src/types';

type WaiterDatePreset = 'today' | 'yesterday' | '7d' | '30d';

function WaiterTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-dropdown rounded-2xl px-4 py-2.5 text-xs space-y-0.5 animate-pop-in">
      <p className="text-[#6b5344] dark:text-stone-400 font-medium">{label}</p>
      <p className="text-base font-bold font-mono tabular-nums text-[#e8452e]">
        {payload[0].value} order{payload[0].value === 1 ? '' : 's'}
      </p>
    </div>
  );
}

export function WaiterDashboardView() {
  const { restaurant, user, profile, hasPermission } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';
  const today = toDateInputValue();

  const [preset, setPreset] = useState<WaiterDatePreset>('today');
  const [loading, setLoading] = useState(true);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myAttendance, setMyAttendance] = useState<AttendanceRecord[]>([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!restaurant?.id || !user?.uid) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const rid = restaurant.id;
        const [ordersSnap, attSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'restaurants', rid, 'orders'),
              where('createdBy', '==', user.uid),
              limit(250)
            )
          ),
          getDocs(
            query(
              collection(db, 'restaurants', rid, 'attendance'),
              where('employeeUid', '==', user.uid),
              limit(60)
            )
          ),
        ]);
        if (!active) return;
        const ordList = ordersSnap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => {
            const ta = parseTimestamp(a.createdAt)?.getTime() || 0;
            const tb = parseTimestamp(b.createdAt)?.getTime() || 0;
            return tb - ta;
          });
        setMyOrders(ordList);
        setMyAttendance(attSnap.docs.map((d) => d.data() as AttendanceRecord));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `restaurants/${restaurant.id}/orders`);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [restaurant?.id, user?.uid]);

  const myTodayAttendance = useMemo(
    () => myAttendance.find((a) => a.date === today) || null,
    [myAttendance, today]
  );

  const handleCheckIn = async () => {
    if (!restaurant?.id || !user) return;
    setChecking(true);
    try {
      const now = new Date();
      const isLate = now.getHours() >= 10;
      const id = generateId('att');
      const newRec: AttendanceRecord = {
        id,
        restaurantId: restaurant.id,
        employeeUid: user.uid,
        employeeName: profile?.displayName || user.displayName || 'Waiter',
        date: today,
        checkInTime: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        status: isLate ? 'late' : 'present',
      };
      await setDoc(doc(db, 'restaurants', restaurant.id, 'attendance', id), {
        ...newRec,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMyAttendance((prev) => [newRec, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `restaurants/${restaurant.id}/attendance`);
    } finally {
      setChecking(false);
    }
  };

  const handleCheckOut = async () => {
    if (!restaurant?.id || !myTodayAttendance) return;
    setChecking(true);
    try {
      const outTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'attendance', myTodayAttendance.id), {
        checkOutTime: outTime,
        status: 'checked_out',
        updatedAt: serverTimestamp(),
      });
      setMyAttendance((prev) =>
        prev.map((a) => (a.id === myTodayAttendance.id ? { ...a, checkOutTime: outTime, status: 'checked_out' } : a))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/attendance/${myTodayAttendance.id}`);
    } finally {
      setChecking(false);
    }
  };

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
    }
    return { start, end };
  }, [preset]);

  const filteredOrders = useMemo(() => {
    return myOrders.filter((o) => {
      const d = parseTimestamp(o.createdAt);
      return d ? d >= dateBounds.start && d <= dateBounds.end : false;
    });
  }, [myOrders, dateBounds]);

  const metrics = useMemo(() => {
    const activeValid = filteredOrders.filter((o) => o.status !== 'cancelled');
    const totalValue = activeValid.reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0);
    const completed = activeValid.filter((o) => o.status === 'served' || o.status === 'completed').length;
    const inProgress = activeValid.filter((o) => ['new', 'accepted', 'preparing', 'ready'].includes(o.status)).length;
    const uniqueTables = new Set(activeValid.map((o) => o.tableId)).size;
    return {
      totalPlaced: activeValid.length,
      cancelled: filteredOrders.length - activeValid.length,
      totalValue,
      completed,
      inProgress,
      uniqueTables,
    };
  }, [filteredOrders]);

  const chartData = useMemo(() => {
    const map = new Map<string, number>();
    filteredOrders
      .filter((o) => o.status !== 'cancelled')
      .slice()
      .reverse()
      .forEach((o) => {
        const d = parseTimestamp(o.createdAt);
        if (!d) return;
        const key =
          preset === 'today' || preset === 'yesterday'
            ? d.toLocaleTimeString('en-IN', { hour: '2-digit', hour12: true })
            : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        map.set(key, (map.get(key) || 0) + 1);
      });
    return Array.from(map.entries()).map(([label, count]) => ({ label, count }));
  }, [filteredOrders, preset]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Hi, ${profile?.displayName || 'Waiter'}`}
        subtitle="Your personal order count, shift attendance, and quick order store access."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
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
            {hasPermission('waiterOrders') && (
              <Link to="/waiter">
                <Button size="sm">
                  <Plus className="w-3.5 h-3.5" />
                  Order Store
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Quick Attendance Check-In / Check-Out Card */}
      {hasPermission('attendance') && (
        <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-up">
          <div className="flex items-center gap-3.5">
            <span className="w-11 h-11 rounded-2xl bg-[#e8452e]/15 text-[#e8452e] flex items-center justify-center shrink-0">
              <Clock3 className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#241710] dark:text-white">
                {!myTodayAttendance
                  ? 'You have not checked in today'
                  : myTodayAttendance.status === 'checked_out'
                  ? `Shift completed (${myTodayAttendance.checkInTime} – ${myTodayAttendance.checkOutTime})`
                  : `Checked in at ${myTodayAttendance.checkInTime}`}
              </p>
              <p className="text-xs text-[#6b5344] dark:text-stone-400">
                {today} · {myTodayAttendance ? myTodayAttendance.status.replace('_', ' ') : 'Ready to start shift'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!myTodayAttendance ? (
              <Button size="sm" onClick={handleCheckIn} disabled={checking}>
                <LogIn className="w-3.5 h-3.5" />
                {checking ? 'Checking in...' : 'Check In Now'}
              </Button>
            ) : myTodayAttendance.status !== 'checked_out' ? (
              <Button size="sm" variant="secondary" onClick={handleCheckOut} disabled={checking}>
                <LogOut className="w-3.5 h-3.5" />
                {checking ? 'Checking out...' : 'Check Out'}
              </Button>
            ) : (
              <StatusText label="Checked Out" tone="emerald" />
            )}
          </div>
        </Card>
      )}

      {/* Personal Waiter KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Orders Placed by You</span>
            <span className="w-9 h-9 rounded-2xl bg-[#e8452e]/15 text-[#e8452e] flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.totalPlaced} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              {metrics.cancelled} cancelled · {myOrders.length} all-time
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Order Value</span>
            <span className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.totalValue} prefix={sym} decimals={0} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5">
              Generated from your orders
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Tables Served</span>
            <span className="w-9 h-9 rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Armchair className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.uniqueTables} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5">
              Distinct tables handled
            </p>
          </div>
        </Card>

        <Card hover className="p-6 animate-fade-up flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5e4637] dark:text-stone-400">Served / Completed</span>
            <span className="w-9 h-9 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-[#241710] dark:text-white">
              {loading ? '—' : <CountUp value={metrics.completed} />}
            </p>
            <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-1.5 tabular-nums">
              {metrics.inProgress} active in kitchen
            </p>
          </div>
        </Card>
      </div>

      {/* Orders Chart */}
      <Card className="p-6 space-y-5 animate-fade-up">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#241710] dark:text-white">Your Order Activity</h2>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Orders you placed across the selected period</p>
          </div>
          {hasPermission('waiterOrders') && (
            <Link
              to="/waiter"
              className="text-xs font-semibold text-[#e8452e] hover:underline inline-flex items-center gap-1"
            >
              Take Order <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {chartData.length === 0 ? (
          <EmptyState
            title="No orders placed in this period"
            description="Open the Order Store to start taking customer orders for your tables."
            action={
              hasPermission('waiterOrders') ? (
                <Link to="/waiter">
                  <Button size="sm">
                    <UtensilsCrossed className="w-3.5 h-3.5" />
                    Open Order Store
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="miseWaiterArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#e8452e" stopOpacity={0.48} />
                    <stop offset="60%" stopColor="#e8452e" stopOpacity={0.14} />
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
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.65 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<WaiterTooltip />} />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="#e8452e"
                  strokeWidth={3}
                  fill="url(#miseWaiterArea)"
                  dot={{ r: 4, fill: '#e8452e', strokeWidth: 2, stroke: '#fff' }}
                  activeDot={{ r: 6, fill: '#e8452e', strokeWidth: 3, stroke: 'rgba(232,69,46,0.35)' }}
                  animationDuration={900}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* My Recent Orders */}
      <Card className="overflow-hidden animate-fade-up">
        <div className="px-6 py-4 border-b border-[#cbb79e]/40 dark:border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#241710] dark:text-white">Orders Placed by You</h2>
          <span className="text-xs font-mono text-[#6b5344] dark:text-stone-400">
            {filteredOrders.length} shown
          </span>
        </div>
        {filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6b5344] dark:text-stone-400">
            No orders found for this date window.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400 border-b border-[#cbb79e]/30 dark:border-white/[0.06]">
                <tr>
                  <th className="px-6 py-3.5">Order</th>
                  <th className="px-6 py-3.5">Table</th>
                  <th className="px-6 py-3.5">Customer</th>
                  <th className="px-6 py-3.5">Items</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5">Time</th>
                  <th className="px-6 py-3.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/30 dark:divide-white/[0.06]">
                {filteredOrders.slice(0, 20).map((ord) => (
                  <tr key={ord.id} className="hover:bg-[#e5d5c1]/40 dark:hover:bg-white/[0.04] transition-colors">
                    <td className="px-6 py-3.5 font-mono text-xs">{ord.orderNumber}</td>
                    <td className="px-6 py-3.5 font-medium tabular-nums">Table {ord.tableNumber}</td>
                    <td className="px-6 py-3.5">{ord.customerName}</td>
                    <td className="px-6 py-3.5 text-xs text-[#6b5344] dark:text-stone-400 max-w-[220px] truncate">
                      {(ord.items || []).map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </td>
                    <td className="px-6 py-3.5">
                      <StatusText
                        label={ord.status}
                        tone={
                          ord.status === 'served' || ord.status === 'completed' || ord.status === 'ready'
                            ? 'emerald'
                            : ord.status === 'cancelled'
                            ? 'rose'
                            : 'amber'
                        }
                      />
                    </td>
                    <td className="px-6 py-3.5 text-xs text-[#6b5344] dark:text-stone-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(ord.createdAt)}
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums font-bold">
                      {formatCurrency(ord.subtotal, sym)}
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
