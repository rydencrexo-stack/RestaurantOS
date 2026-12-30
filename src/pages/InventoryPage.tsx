import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { AlertTriangle, Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { formatDateTime, generateId } from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, StatusText } from '@/src/components/ui/Primitives';
import type { InventoryItem, StockMovement } from '@/src/types';

export function InventoryPage() {
  const { restaurant, user, profile } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ name: '', unit: 'kg', quantity: '0', lowStockThreshold: '5' });

  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const u1 = onSnapshot(
      query(collection(db, 'restaurants', rid, 'inventory'), limit(150)),
      (snap) => setItems(snap.docs.map((d) => d.data() as InventoryItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/inventory`)
    );
    const u2 = onSnapshot(
      query(collection(db, 'restaurants', rid, 'stockMovements'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => setMovements(snap.docs.map((d) => d.data() as StockMovement)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/stockMovements`)
    );
    return () => {
      u1();
      u2();
    };
  }, [restaurant?.id]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !form.name.trim()) return;
    const id = generateId('ing');
    try {
      await setDoc(doc(db, 'restaurants', restaurant.id, 'inventory', id), {
        id,
        restaurantId: restaurant.id,
        name: form.name.trim(),
        unit: form.unit.trim() || 'kg',
        quantity: Number(form.quantity) || 0,
        lowStockThreshold: Number(form.lowStockThreshold) || 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFormOpen(false);
      setForm({ name: '', unit: 'kg', quantity: '0', lowStockThreshold: '5' });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `restaurants/${restaurant.id}/inventory/${id}`);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !user || !adjustItem) return;
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0 || !adjustReason.trim()) return;
    const nextQty = Math.max(0, adjustItem.quantity + delta);
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'inventory', adjustItem.id), {
        quantity: nextQty,
        lastMovementNote: adjustReason.trim(),
        updatedAt: serverTimestamp(),
      });
      const movId = generateId('mov');
      await setDoc(doc(db, 'restaurants', restaurant.id, 'stockMovements', movId), {
        id: movId,
        restaurantId: restaurant.id,
        ingredientId: adjustItem.id,
        ingredientName: adjustItem.name,
        delta,
        reason: adjustReason.trim(),
        actorUid: user.uid,
        actorName: profile?.displayName || 'Staff',
        createdAt: serverTimestamp(),
      });
      setAdjustItem(null);
      setAdjustDelta('');
      setAdjustReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/inventory/${adjustItem.id}`);
    }
  };

  const lowStock = items.filter((i) => i.quantity <= i.lowStockThreshold);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Management"
        subtitle="Track ingredient stock levels, low-stock thresholds, and stock movement history."
        actions={
          <Button size="sm" onClick={() => setFormOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Add Ingredient
          </Button>
        }
      />

      {lowStock.length > 0 && (
        <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 flex items-center gap-3 text-sm text-amber-900 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Low stock alert: {lowStock.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(', ')}
          </span>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          title="No ingredients tracked yet"
          description="Add kitchen ingredients with actual measured stock levels — no placeholder quantities are created."
          action={<Button onClick={() => setFormOpen(true)}>Add First Ingredient</Button>}
        />
      ) : (
        <div className="grid lg:grid-cols-3 gap-6 items-start">
          <Card className="lg:col-span-2 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                  <tr>
                    <th className="px-4 py-3">Ingredient</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3 text-right">Threshold</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                  {items.map((item) => {
                    const isLow = item.quantity <= item.lowStockThreshold;
                    return (
                      <tr key={item.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="px-4 py-3 font-medium">{item.name}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#6b5344] dark:text-stone-400">
                          {item.lowStockThreshold} {item.unit}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText label={isLow ? 'Low Stock' : 'Healthy'} tone={isLow ? 'rose' : 'emerald'} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button size="sm" variant="secondary" onClick={() => setAdjustItem(item)}>
                            Adjust
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#241710] dark:text-white">Recent Stock Movements</h2>
            {movements.length === 0 ? (
              <p className="text-xs text-[#6b5344] dark:text-stone-400 py-4">No movements recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07] text-xs">
                {movements.slice(0, 15).map((m) => (
                  <div key={m.id} className="py-2.5 space-y-0.5">
                    <div className="flex justify-between font-medium">
                      <span>{m.ingredientName}</span>
                      <span className={`font-mono tabular-nums ${m.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#d93822] dark:text-[#ff7864]'}`}>
                        {m.delta > 0 ? '+' : ''}{m.delta}
                      </span>
                    </div>
                    <p className="text-[#6b5344] dark:text-stone-400">{m.reason} · {formatDateTime(m.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal open={formOpen} title="Add Ingredient" onClose={() => setFormOpen(false)}>
        <form onSubmit={handleAdd} className="space-y-4">
          <Field label="Ingredient Name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Unit">
              <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="kg, L, pcs" required />
            </Field>
            <Field label="Current Stock">
              <Input type="number" step="0.01" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required />
            </Field>
            <Field label="Low Threshold">
              <Input type="number" step="0.01" value={form.lowStockThreshold} onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })} required />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">Add Ingredient</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(adjustItem)} title={`Adjust Stock — ${adjustItem?.name || ''}`} onClose={() => setAdjustItem(null)}>
        <form onSubmit={handleAdjust} className="space-y-4">
          <Field label={`Quantity Change (+ add / - deduct in ${adjustItem?.unit || ''})`}>
            <Input type="number" step="0.01" value={adjustDelta} onChange={(e) => setAdjustDelta(e.target.value)} placeholder="e.g., 5 or -2.5" required />
          </Field>
          <Field label="Reason">
            <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Restock purchase, daily prep, spoilage..." required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjustItem(null)}>Cancel</Button>
            <Button type="submit">Save Movement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
