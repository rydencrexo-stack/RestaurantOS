import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { Check, ChefHat, Clock } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { formatTimeOnly } from '@/src/lib/utils';
import { Button, Card, EmptyState, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import type { Order, OrderItem } from '@/src/types';

export function KitchenPage() {
  const { restaurant, writeAuditLog } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const q = query(
      collection(db, 'restaurants', rid, 'orders'),
      where('status', 'in', ['new', 'accepted', 'preparing']),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Order);
        setOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/orders`)
    );
    return unsub;
  }, [restaurant?.id]);

  const updateOrderStatus = async (order: Order, nextStatus: 'preparing' | 'ready') => {
    if (!restaurant?.id) return;
    try {
      const updatedItems: OrderItem[] = (order.items || []).map((item) => ({
        ...item,
        kitchenStatus: nextStatus === 'ready' ? 'ready' : 'preparing',
      }));
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'orders', order.id), {
        status: nextStatus,
        items: updatedItems,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('kitchen.status', 'order', `KDS marked ${order.orderNumber} as ${nextStatus}`, order.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/orders/${order.id}`);
    }
  };

  const toggleDishStatus = async (order: Order, itemIdx: number) => {
    if (!restaurant?.id) return;
    const nextItems = [...(order.items || [])];
    const current = nextItems[itemIdx].kitchenStatus;
    const next: OrderItem['kitchenStatus'] =
      current === 'new' ? 'preparing' : current === 'preparing' ? 'ready' : 'preparing';
    nextItems[itemIdx] = { ...nextItems[itemIdx], kitchenStatus: next };
    const allReady = nextItems.every((i) => i.kitchenStatus === 'ready');
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'orders', order.id), {
        items: nextItems,
        status: allReady ? 'ready' : 'preparing',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/orders/${order.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kitchen Display System"
        subtitle="Real-time incoming tickets. Tap dishes to update prep status or mark the whole order ready."
        actions={
          <div className="glass-control px-3.5 py-2 rounded-2xl flex items-center gap-2 text-xs text-[#5e4637] dark:text-stone-300">
            <ChefHat className="w-4 h-4 text-[#e8452e]" />
            <span className="tabular-nums font-semibold">{orders.length} active tickets</span>
          </div>
        }
      />

      {orders.length === 0 ? (
        <EmptyState
          title="Kitchen queue is clear"
          description="Incoming orders from waiters appear here automatically in real time."
        />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {orders.map((order) => (
            <Card key={order.id} hover className="flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 bg-[#e5d5c1]/45 dark:bg-white/[0.04] border-b border-[#cbb79e]/40 dark:border-white/[0.08] flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold tabular-nums text-[#241710] dark:text-white">
                    Table {order.tableNumber}
                  </h3>
                  <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400 flex items-center gap-1.5">
                    <span>{order.orderNumber}</span>
                    <span>·</span>
                    <Clock className="w-3 h-3" />
                    <span>{formatTimeOnly(order.createdAt)}</span>
                  </p>
                </div>
                <StatusText
                  label={order.status}
                  tone={order.status === 'preparing' ? 'amber' : 'sky'}
                />
              </div>

              <div className="p-5 flex-1 space-y-3">
                {(order.items || []).map((item, idx) => (
                  <button
                    key={`${order.id}-${idx}`}
                    type="button"
                    onClick={() => toggleDishStatus(order, idx)}
                    className="w-full text-left flex items-start justify-between gap-3 py-2 border-b last:border-0 border-[#cbb79e]/30 dark:border-white/[0.07] cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-[#241710] dark:text-stone-100">
                        <span className="font-mono font-semibold mr-2 tabular-nums text-[#d93822] dark:text-[#ff7864]">{item.quantity}×</span>
                        {item.name}
                      </p>
                      {item.specialInstructions && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          Note: {item.specialInstructions}
                        </p>
                      )}
                    </div>
                    <StatusText
                      label={item.kitchenStatus}
                      tone={item.kitchenStatus === 'ready' ? 'emerald' : item.kitchenStatus === 'preparing' ? 'amber' : 'slate'}
                    />
                  </button>
                ))}
                {order.notes && (
                  <p className="text-xs text-[#6b5344] dark:text-stone-400 pt-1">
                    Ticket note: {order.notes}
                  </p>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-[#cbb79e]/40 dark:border-white/[0.08] flex items-center gap-2">
                {order.status !== 'preparing' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                    onClick={() => updateOrderStatus(order, 'preparing')}
                  >
                    Start Preparing
                  </Button>
                )}
                <Button
                  size="sm"
                  className="flex-1"
                  onClick={() => updateOrderStatus(order, 'ready')}
                >
                  <Check className="w-3.5 h-3.5" />
                  Mark Ready
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
