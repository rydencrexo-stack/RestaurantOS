import { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { canAccess, formatCurrency, formatDateTime } from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText } from '@/src/components/ui/Primitives';
import type { Order, OrderStatus } from '@/src/types';

const STATUS_TONE: Record<OrderStatus, 'sky' | 'amber' | 'emerald' | 'rose' | 'slate'> = {
  new: 'sky',
  accepted: 'sky',
  preparing: 'amber',
  ready: 'emerald',
  served: 'emerald',
  completed: 'slate',
  cancelled: 'rose',
};

export function OrdersPage() {
  const { restaurant, role, writeAuditLog } = useAuth();
  const sym = restaurant?.currencySymbol || '₹';
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [search, setSearch] = useState('');
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const q = query(collection(db, 'restaurants', rid, 'orders'), orderBy('createdAt', 'desc'), limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => setOrders(snap.docs.map((d) => d.data() as Order)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/orders`)
    );
    return unsub;
  }, [restaurant?.id]);

  const updateStatus = async (order: Order, nextStatus: OrderStatus, reason?: string) => {
    if (!restaurant?.id) return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'orders', order.id), {
        status: nextStatus,
        ...(reason ? { cancelReason: reason } : {}),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'order.status_changed',
        'order',
        `${order.orderNumber} marked ${nextStatus}${reason ? ` (${reason})` : ''}`,
        order.id
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/orders/${order.id}`);
    }
  };

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.tableNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [orders, statusFilter, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders"
        subtitle="Track live orders across every table session and update fulfillment statuses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order, table, guest..."
              className="w-56"
            />
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
              className="w-36"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="accepted">Accepted</option>
              <option value="preparing">Preparing</option>
              <option value="ready">Ready</option>
              <option value="served">Served</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        }
      />

      {filtered.length === 0 ? (
        <EmptyState
          title="No orders match this view"
          description="Orders placed from Waiter Order Console appear here in real time."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {filtered.map((ord) => (
                  <tr key={ord.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{ord.orderNumber}</td>
                    <td className="px-4 py-3 tabular-nums whitespace-nowrap">Table {ord.tableNumber}</td>
                    <td className="px-4 py-3">{ord.customerName}</td>
                    <td className="px-4 py-3 max-w-xs">
                      <p className="text-xs text-[#4d382c] dark:text-stone-300">
                        {(ord.items || []).map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                      {ord.notes && <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">{ord.notes}</p>}
                      {ord.cancelReason && (
                        <p className="text-xs text-[#d93822] dark:text-[#ff7864] mt-0.5">Cancelled: {ord.cancelReason}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#6b5344] dark:text-stone-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(ord.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText label={ord.status} tone={STATUS_TONE[ord.status]} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                      {formatCurrency(ord.subtotal, sym)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {ord.status === 'new' && canAccess(role || 'owner', ['owner', 'manager', 'kitchen']) && (
                          <Button size="sm" variant="secondary" onClick={() => updateStatus(ord, 'accepted')}>
                            Accept
                          </Button>
                        )}
                        {ord.status === 'accepted' && canAccess(role || 'owner', ['owner', 'manager', 'kitchen']) && (
                          <Button size="sm" variant="secondary" onClick={() => updateStatus(ord, 'preparing')}>
                            Prepare
                          </Button>
                        )}
                        {ord.status === 'preparing' && canAccess(role || 'owner', ['owner', 'manager', 'kitchen']) && (
                          <Button size="sm" onClick={() => updateStatus(ord, 'ready')}>
                            Ready
                          </Button>
                        )}
                        {ord.status === 'ready' && canAccess(role || 'owner', ['owner', 'manager', 'waiter']) && (
                          <Button size="sm" onClick={() => updateStatus(ord, 'served')}>
                            Served
                          </Button>
                        )}
                        {ord.status !== 'cancelled' &&
                          ord.status !== 'completed' &&
                          canAccess(role || 'owner', ['owner', 'manager', 'waiter']) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setCancelOrder(ord);
                                setCancelReason('');
                              }}
                              className="text-[#d93822] dark:text-[#ff7864]"
                            >
                              Cancel
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(cancelOrder)}
        title={`Cancel ${cancelOrder?.orderNumber || ''}`}
        onClose={() => setCancelOrder(null)}
      >
        <div className="space-y-4">
          <Field label="Cancellation Reason">
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g., Guest changed mind, ingredient out of stock"
              required
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelOrder(null)}>
              Keep Order
            </Button>
            <Button
              variant="danger"
              disabled={!cancelReason.trim()}
              onClick={async () => {
                if (!cancelOrder) return;
                await updateStatus(cancelOrder, 'cancelled', cancelReason.trim());
                setCancelOrder(null);
              }}
            >
              Confirm Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
