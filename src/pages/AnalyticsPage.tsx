import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { downloadCsv, formatCurrency, generateId, parseTimestamp, toDateInputValue } from '@/src/lib/utils';
import { CountUp } from '@/src/components/ui/CountUp';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader } from '@/src/components/ui/Primitives';
import type { Expense, Invoice, Order, PaymentRecord } from '@/src/types';

const COLORS = ['#e8452e', '#d97706', '#0284c7', '#6b5344'];

function GlassAnalyticsTooltip({
  active,
  payload,
  label,
  symbol,
}: {
  active?: boolean;
  payload?: Array<{ value: number; name?: string }>;
  label?: string;
  symbol: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-dropdown rounded-2xl px-4 py-2.5 text-xs space-y-0.5 animate-pop-in">
      <p className="text-[#6b5344] dark:text-stone-400 font-medium">{label || payload[0].name}</p>
      <p className="text-base font-bold font-mono tabular-nums text-[#e8452e]">
        {formatCurrency(Number(payload[0].value), symbol)}
      </p>
    </div>
  );
}

export function AnalyticsPage() {
  const { restaurant, user, profile } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';

  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseModal, setExpenseModal] = useState(false);
  const [expForm, setExpForm] = useState({
    category: 'Supplies',
    description: '',
    amount: '',
    expenseDate: toDateInputValue(),
  });

  const loadData = async () => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    try {
      const [oSnap, iSnap, pSnap, eSnap] = await Promise.all([
        getDocs(query(collection(db, 'restaurants', rid, 'orders'), orderBy('createdAt', 'desc'), limit(300))),
        getDocs(query(collection(db, 'restaurants', rid, 'invoices'), orderBy('createdAt', 'desc'), limit(300))),
        getDocs(query(collection(db, 'restaurants', rid, 'payments'), limit(300))),
        getDocs(query(collection(db, 'restaurants', rid, 'expenses'), limit(200))),
      ]);
      setOrders(oSnap.docs.map((d) => d.data() as Order));
      setInvoices(iSnap.docs.map((d) => d.data() as Invoice));
      setPayments(pSnap.docs.map((d) => d.data() as PaymentRecord));
      setExpenses(eSnap.docs.map((d) => d.data() as Expense));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}`);
    }
  };

  useEffect(() => {
    loadData();
  }, [restaurant?.id]);

  const stats = useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== 'cancelled');
    const cancelledCount = orders.length - validOrders.length;
    const totalRevenue = invoices.reduce((s, i) => s + (i.paidAmount || 0), 0);
    const totalTax = invoices.reduce((s, i) => s + (i.gstAmount || 0), 0);
    const totalExpenses = expenses.reduce((s, e) => s + (e.amount || 0), 0);
    const avgOrderValue =
      validOrders.length > 0 ? validOrders.reduce((s, o) => s + o.subtotal, 0) / validOrders.length : 0;

    const dishMap = new Map<string, { name: string; qty: number; rev: number }>();
    validOrders.forEach((o) => {
      (o.items || []).forEach((it) => {
        const cur = dishMap.get(it.name) || { name: it.name, qty: 0, rev: 0 };
        cur.qty += it.quantity;
        cur.rev += it.lineTotal;
        dishMap.set(it.name, cur);
      });
    });
    const sortedDishes = Array.from(dishMap.values()).sort((a, b) => b.qty - a.qty);

    const payMap = new Map<string, number>();
    payments
      .filter((p) => !p.isRefund)
      .forEach((p) => {
        payMap.set(p.method.toUpperCase(), (payMap.get(p.method.toUpperCase()) || 0) + p.amount);
      });
    const paymentBreakdown = Array.from(payMap.entries()).map(([name, value]) => ({ name, value }));

    const dayMap = new Map<string, number>();
    invoices.forEach((inv) => {
      const d = parseTimestamp(inv.createdAt);
      if (!d) return;
      const key = d.toISOString().slice(0, 10);
      dayMap.set(key, (dayMap.get(key) || 0) + (inv.paidAmount || 0));
    });
    const dailyRevenue = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, revenue]) => ({ date, revenue }));

    return {
      totalRevenue,
      totalTax,
      totalExpenses,
      netProfit: totalRevenue - totalExpenses,
      totalOrders: orders.length,
      cancelledCount,
      avgOrderValue,
      bestDishes: sortedDishes.slice(0, 5),
      leastDishes: sortedDishes.slice(-5).reverse(),
      paymentBreakdown,
      dailyRevenue,
    };
  }, [orders, invoices, payments, expenses]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !user) return;
    const id = generateId('exp');
    try {
      await setDoc(doc(db, 'restaurants', restaurant.id, 'expenses', id), {
        id,
        restaurantId: restaurant.id,
        category: expForm.category.trim(),
        description: expForm.description.trim(),
        amount: Number(expForm.amount) || 0,
        expenseDate: expForm.expenseDate,
        recordedBy: user.uid,
        recordedByName: profile?.displayName || 'Manager',
        createdAt: serverTimestamp(),
      });
      setExpenseModal(false);
      setExpForm({ category: 'Supplies', description: '', amount: '', expenseDate: toDateInputValue() });
      await loadData();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `restaurants/${restaurant.id}/expenses/${id}`);
    }
  };

  const handleExportReport = () => {
    downloadCsv(
      `sales-report-${toDateInputValue()}.csv`,
      ['Invoice', 'Table', 'Customer', 'Subtotal', 'GST', 'Service Charge', 'Total', 'Paid', 'Status'],
      invoices.map((i) => [
        i.invoiceNumber,
        i.tableNumber,
        i.customerName,
        i.subtotal,
        i.gstAmount,
        i.serviceChargeAmount,
        i.totalAmount,
        i.paidAmount,
        i.paymentStatus,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        subtitle="Revenue curves, tax collection, payment mix, dish velocity, and expenses."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setExpenseModal(true)}>
              <Plus className="w-3.5 h-3.5" />
              Log Expense
            </Button>
            <Button size="sm" onClick={handleExportReport} disabled={invoices.length === 0}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
          </>
        }
      />

      {/* Bigger Animated Count-Up KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Collected Revenue', val: stats.totalRevenue, prefix: sym },
          { label: 'GST Collected', val: stats.totalTax, prefix: sym },
          { label: 'Expenses Logged', val: stats.totalExpenses, prefix: sym },
          { label: 'Net Operating', val: stats.netProfit, prefix: sym },
          { label: 'Avg Order Value', val: stats.avgOrderValue, prefix: sym },
        ].map((k) => (
          <Card key={k.label} hover className="p-5 space-y-2 animate-fade-up">
            <p className="text-xs font-semibold text-[#6b5344] dark:text-stone-400">{k.label}</p>
            <p className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241710] dark:text-white">
              <CountUp value={k.val} prefix={k.prefix} decimals={0} />
            </p>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="p-6 lg:col-span-2 space-y-4 animate-fade-up">
          <div>
            <h2 className="text-base font-bold text-[#241710] dark:text-white">Daily Revenue Curve</h2>
            <p className="text-xs text-[#6b5344] dark:text-stone-400">Settled invoice income over time</p>
          </div>
          {stats.dailyRevenue.length === 0 ? (
            <EmptyState title="No invoice data yet" description="Finalize bills to build your daily revenue curve." />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.dailyRevenue} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="analyticsTomatoGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#e8452e" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="#e8452e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 6" stroke="currentColor" strokeOpacity={0.12} vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.65 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'currentColor', opacity: 0.65 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<GlassAnalyticsTooltip symbol={sym} />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#e8452e"
                    strokeWidth={3}
                    fill="url(#analyticsTomatoGrad)"
                    dot={{ r: 4, fill: '#e8452e', strokeWidth: 2, stroke: '#fff' }}
                    animationDuration={1100}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-6 space-y-4 animate-fade-up">
          <h2 className="text-base font-bold text-[#241710] dark:text-white">Payment Breakdown</h2>
          {stats.paymentBreakdown.length === 0 ? (
            <p className="text-sm text-[#6b5344] dark:text-stone-400 py-10 text-center">No payments recorded yet.</p>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={stats.paymentBreakdown} dataKey="value" nameKey="name" innerRadius={52} outerRadius={86} paddingAngle={4}>
                    {stats.paymentBreakdown.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<GlassAnalyticsTooltip symbol={sym} />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="p-6 space-y-3 animate-fade-up">
          <h2 className="text-base font-bold text-[#241710] dark:text-white">Best-Selling Dishes</h2>
          {stats.bestDishes.length === 0 ? (
            <p className="text-xs text-[#6b5344] dark:text-stone-400">No orders yet.</p>
          ) : (
            stats.bestDishes.map((d) => (
              <div key={d.name} className="flex justify-between text-sm py-2 border-b last:border-0 border-[#cbb79e]/30 dark:border-white/[0.06]">
                <span className="font-semibold">{d.name}</span>
                <span className="font-mono tabular-nums text-xs text-[#6b5344] dark:text-stone-400">
                  {d.qty} sold · {formatCurrency(d.rev, sym)}
                </span>
              </div>
            ))
          )}
        </Card>

        <Card className="p-6 space-y-3 animate-fade-up">
          <h2 className="text-base font-bold text-[#241710] dark:text-white">Recent Expenses</h2>
          {expenses.length === 0 ? (
            <p className="text-xs text-[#6b5344] dark:text-stone-400">No expenses logged yet.</p>
          ) : (
            expenses.slice(0, 6).map((e) => (
              <div key={e.id} className="flex justify-between text-sm py-2 border-b last:border-0 border-[#cbb79e]/30 dark:border-white/[0.06]">
                <div>
                  <p className="font-semibold">{e.description}</p>
                  <p className="text-xs text-[#6b5344] dark:text-stone-400">{e.category} · {e.expenseDate}</p>
                </div>
                <span className="font-mono tabular-nums font-semibold">{formatCurrency(e.amount, sym)}</span>
              </div>
            ))
          )}
        </Card>
      </div>

      <Modal open={expenseModal} title="Log Operational Expense" onClose={() => setExpenseModal(false)}>
        <form onSubmit={handleAddExpense} className="space-y-4">
          <Field label="Category">
            <Input value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} placeholder="Supplies, Utilities, Wages..." required />
          </Field>
          <Field label="Description">
            <Input value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} required />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={`Amount (${sym})`}>
              <Input type="number" min="0" step="0.01" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} required />
            </Field>
            <Field label="Date">
              <Input type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} required />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExpenseModal(false)}>Cancel</Button>
            <Button type="submit">Save Expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
