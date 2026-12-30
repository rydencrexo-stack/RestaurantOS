import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { generateId, isValidName, isValidPhone, sanitizeName, sanitizePhone, toDateInputValue } from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText, Textarea } from '@/src/components/ui/Primitives';
import type { DiningTable, Reservation, ReservationStatus } from '@/src/types';

export function ReservationsPage() {
  const { restaurant, user, writeAuditLog } = useAuth();
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    tableId: '',
    reservationDate: toDateInputValue(),
    reservationTime: '19:30',
    guests: '2',
    notes: '',
  });

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const u1 = onSnapshot(
      query(collection(db, 'restaurants', rid, 'reservations'), limit(150)),
      (snap) => setReservations(snap.docs.map((d) => d.data() as Reservation)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/reservations`)
    );
    const u2 = onSnapshot(
      query(collection(db, 'restaurants', rid, 'tables'), limit(100)),
      (snap) => setTables(snap.docs.map((d) => d.data() as DiningTable)),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/tables`)
    );
    return () => {
      u1();
      u2();
    };
  }, [restaurant?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !user || !form.tableId) return;
    if (!isValidName(form.customerName) || !isValidPhone(form.customerPhone)) return;
    const tbl = tables.find((t) => t.id === form.tableId);
    if (!tbl) return;
    const id = generateId('res');
    try {
      await setDoc(doc(db, 'restaurants', restaurant.id, 'reservations', id), {
        id,
        restaurantId: restaurant.id,
        tableId: tbl.id,
        tableNumber: tbl.tableNumber,
        customerName: form.customerName.trim(),
        customerPhone: form.customerPhone.trim(),
        reservationDate: form.reservationDate,
        reservationTime: form.reservationTime,
        guests: Math.max(1, Number(form.guests) || 2),
        notes: form.notes.trim(),
        status: 'confirmed',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', tbl.id), {
        status: 'reserved',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('reservation.created', 'reservation', `Reserved Table ${tbl.tableNumber} for ${form.customerName.trim()}`, id);
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `restaurants/${restaurant.id}/reservations/${id}`);
    }
  };

  const changeStatus = async (res: Reservation, next: ReservationStatus) => {
    if (!restaurant?.id) return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'reservations', res.id), {
        status: next,
        updatedAt: serverTimestamp(),
      });
      if (next === 'cancelled' || next === 'no_show' || next === 'completed') {
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', res.tableId), {
          status: 'empty',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/reservations/${res.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservations"
        subtitle="Manage table bookings and sync reserved statuses directly with the floor map."
        actions={
          <Button size="sm" onClick={() => setFormOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            New Reservation
          </Button>
        }
      />

      {reservations.length === 0 ? (
        <EmptyState
          title="No reservations scheduled"
          description="Create a reservation to hold a table and reflect it on Tables & QR."
          action={<Button onClick={() => setFormOpen(true)}>Create Reservation</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3 text-right">Guests</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {reservations.map((r) => (
                  <tr key={r.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">
                      {r.reservationDate} · {r.reservationTime}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#241710] dark:text-white">{r.customerName}</p>
                      <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">{r.customerPhone}</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">Table {r.tableNumber}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.guests}</td>
                    <td className="px-4 py-3">
                      <StatusText
                        label={r.status.replace('_', ' ')}
                        tone={r.status === 'confirmed' || r.status === 'seated' ? 'sky' : r.status === 'completed' ? 'emerald' : r.status === 'cancelled' || r.status === 'no_show' ? 'rose' : 'amber'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="w-36 ml-auto">
                        <Select
                          value={r.status}
                          onChange={(e) => changeStatus(r, e.target.value as ReservationStatus)}
                        >
                          <option value="pending">Pending</option>
                          <option value="confirmed">Confirmed</option>
                          <option value="seated">Seated</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                          <option value="no_show">No-show</option>
                        </Select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={formOpen} title="Create Reservation" onClose={() => setFormOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Customer Name" hint="Letters only, max 30 chars">
              <Input
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: sanitizeName(e.target.value) })}
                maxLength={30}
                required
              />
            </Field>
            <Field label="Mobile Number" hint="10 digits integer only">
              <Input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: sanitizePhone(e.target.value) })}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date">
              <Input type="date" value={form.reservationDate} onChange={(e) => setForm({ ...form, reservationDate: e.target.value })} required />
            </Field>
            <Field label="Time">
              <Input type="time" value={form.reservationTime} onChange={(e) => setForm({ ...form, reservationTime: e.target.value })} required />
            </Field>
            <Field label="Guests">
              <Input type="number" min="1" max="50" value={form.guests} onChange={(e) => setForm({ ...form, guests: e.target.value })} required />
            </Field>
          </div>
          <Field label="Select Table">
            <Select value={form.tableId} onChange={(e) => setForm({ ...form, tableId: e.target.value })} required>
              <option value="">Choose table...</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.tableNumber} ({t.capacity} seats · {t.status})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Notes">
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit">Confirm Reservation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
