import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Merge,
  MoreHorizontal,
  Plus,
  Printer,
  QrCode,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { canAccess, slugifyId } from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText } from '@/src/components/ui/Primitives';
import type { DiningTable, TableStatus } from '@/src/types';

const STATUS_TONES: Record<TableStatus, 'emerald' | 'amber' | 'sky' | 'slate'> = {
  empty: 'emerald',
  occupied: 'amber',
  reserved: 'sky',
  cleaning: 'slate',
};

export function TablesPage() {
  const { restaurant, role, writeAuditLog } = useAuth();
  const canManage = canAccess(role || 'owner', ['owner', 'manager']);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'all' | TableStatus>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DiningTable | null>(null);
  const [form, setForm] = useState({ tableNumber: '', capacity: '4', section: 'Main Hall' });

  const [qrTable, setQrTable] = useState<DiningTable | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [manageTable, setManageTable] = useState<DiningTable | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [actionMode, setActionMode] = useState<'transfer' | 'merge'>('transfer');

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const q = query(collection(db, 'restaurants', rid, 'tables'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as DiningTable)
          .sort((a, b) => a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true }));
        setTables(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/tables`)
    );
    return unsub;
  }, [restaurant?.id]);

  const openCreate = () => {
    setEditing(null);
    const nextNum = String(tables.length + 1).padStart(2, '0');
    setForm({ tableNumber: nextNum, capacity: '4', section: 'Main Hall' });
    setFormOpen(true);
  };

  const openEdit = (t: DiningTable) => {
    setManageTable(null);
    setEditing(t);
    setForm({
      tableNumber: t.tableNumber,
      capacity: String(t.capacity),
      section: t.section || 'Main Hall',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !form.tableNumber.trim()) return;
    const num = form.tableNumber.trim();
    const tableId = editing?.id || `table_${slugifyId(num)}`;
    const qrValue = `${window.location.origin}/waiter/${tableId}`;

    try {
      if (editing) {
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', tableId), {
          tableNumber: num,
          label: `Table ${num}`,
          capacity: Math.max(1, Number(form.capacity) || 4),
          section: form.section.trim() || 'Main Hall',
          qrCodeValue: qrValue,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('table.updated', 'table', `Updated Table ${num}`, tableId);
      } else {
        await setDoc(doc(db, 'restaurants', restaurant.id, 'tables', tableId), {
          id: tableId,
          restaurantId: restaurant.id,
          tableNumber: num,
          label: `Table ${num}`,
          capacity: Math.max(1, Number(form.capacity) || 4),
          section: form.section.trim() || 'Main Hall',
          qrCodeValue: qrValue,
          status: 'empty',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('table.created', 'table', `Created Table ${num}`, tableId);
      }
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/tables/${tableId}`);
    }
  };

  const handleDelete = async (t: DiningTable) => {
    if (!restaurant?.id || t.status === 'occupied') return;
    try {
      await deleteDoc(doc(db, 'restaurants', restaurant.id, 'tables', t.id));
      await writeAuditLog('table.deleted', 'table', `Deleted Table ${t.tableNumber}`, t.id);
      setManageTable(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `restaurants/${restaurant.id}/tables/${t.id}`);
    }
  };

  const handleStatusChange = async (t: DiningTable, status: TableStatus) => {
    if (!restaurant?.id) return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', t.id), {
        status,
        ...(status === 'empty' ? { activeSessionId: '' } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/tables/${t.id}`);
    }
  };

  const showQrModal = async (t: DiningTable) => {
    setQrTable(t);
    const url = await QRCode.toDataURL(`${window.location.origin}/waiter/${t.id}`, {
      width: 360,
      margin: 2,
      color: { dark: '#111111', light: '#ffffff' },
    });
    setQrDataUrl(url);
  };

  const downloadQr = () => {
    if (!qrDataUrl || !qrTable) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `table-${qrTable.tableNumber}-qr.png`;
    a.click();
  };

  const handleTransferOrMerge = async () => {
    if (!restaurant?.id || !manageTable || !transferTargetId) return;
    const target = tables.find((t) => t.id === transferTargetId);
    if (!target) return;

    try {
      if (actionMode === 'transfer') {
        const sessionId = manageTable.activeSessionId;
        if (sessionId) {
          await updateDoc(doc(db, 'restaurants', restaurant.id, 'tableSessions', sessionId), {
            tableId: target.id,
            tableNumber: target.tableNumber,
            updatedAt: serverTimestamp(),
          });
          const ordersSnap = await getDocs(
            query(collection(db, 'restaurants', restaurant.id, 'orders'), where('sessionId', '==', sessionId))
          );
          for (const d of ordersSnap.docs) {
            await updateDoc(d.ref, {
              tableId: target.id,
              tableNumber: target.tableNumber,
              updatedAt: serverTimestamp(),
            });
          }
          await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', target.id), {
            status: 'occupied',
            activeSessionId: sessionId,
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', manageTable.id), {
            status: 'cleaning',
            activeSessionId: '',
            updatedAt: serverTimestamp(),
          });
          await writeAuditLog('table.transferred', 'table', `Transferred Table ${manageTable.tableNumber} to Table ${target.tableNumber}`);
        }
      } else {
        await updateDoc(doc(db, 'restaurants', restaurant.id, 'tables', manageTable.id), {
          mergedWithTableId: target.id,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('table.merged', 'table', `Merged Table ${manageTable.tableNumber} with Table ${target.tableNumber}`);
      }
      setManageTable(null);
      setTransferTargetId('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/tables`);
    }
  };

  const filtered = filterStatus === 'all' ? tables : tables.filter((t) => t.status === filterStatus);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tables & QR"
        subtitle="Tap a table status directly or open Order / QR code."
        actions={
          <>
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'empty', 'occupied', 'reserved', 'cleaning'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-2xl capitalize transition-all duration-200 cursor-pointer active:scale-95 ${
                    filterStatus === st
                      ? 'bg-[#e8452e] text-white shadow-[0_8px_18px_-6px_rgba(232,69,46,0.7)]'
                      : 'glass-control hover:-translate-y-0.5'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {canManage && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-3.5 h-3.5" />
                Add Table
              </Button>
            )}
          </>
        }
      />

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="glass-card h-52 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No tables found"
          description="Add dining tables to generate unique QR codes and start taking orders."
          action={canManage ? <Button onClick={openCreate}>Add First Table</Button> : undefined}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((t) => (
            <Card key={t.id} hover className="p-6 flex flex-col gap-5 animate-fade-up">
              {/* Top: Table # & Status */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-2xl font-bold tracking-tight text-[#241710] dark:text-white tabular-nums">
                    Table {t.tableNumber}
                  </h3>
                  <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-0.5">
                    {t.capacity} seats · {t.section || 'Main Hall'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusText label={t.status} tone={STATUS_TONES[t.status]} />
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setManageTable(t);
                        setActionMode(t.status === 'occupied' ? 'transfer' : 'merge');
                        setTransferTargetId('');
                      }}
                      className="p-1.5 rounded-xl glass-control cursor-pointer hover:scale-105"
                      title="Manage Table"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* BIG Eye-Catching Status Switcher Buttons */}
              {canManage && t.status !== 'occupied' && (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleStatusChange(t, 'empty')}
                    className={`py-2.5 px-2 rounded-2xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                      t.status === 'empty'
                        ? 'bg-emerald-600 text-white shadow-[0_6px_16px_-6px_rgba(5,150,105,0.75)]'
                        : 'glass-control text-[#5e4637] dark:text-stone-300 hover:border-emerald-500/60'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Empty
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(t, 'reserved')}
                    className={`py-2.5 px-2 rounded-2xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                      t.status === 'reserved'
                        ? 'bg-sky-600 text-white shadow-[0_6px_16px_-6px_rgba(2,132,199,0.75)]'
                        : 'glass-control text-[#5e4637] dark:text-stone-300 hover:border-sky-500/60'
                    }`}
                  >
                    <CalendarClock className="w-4 h-4" />
                    Reserved
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(t, 'cleaning')}
                    className={`py-2.5 px-2 rounded-2xl text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                      t.status === 'cleaning'
                        ? 'bg-amber-600 text-white shadow-[0_6px_16px_-6px_rgba(217,119,6,0.75)]'
                        : 'glass-control text-[#5e4637] dark:text-stone-300 hover:border-amber-500/60'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                    Cleaning
                  </button>
                </div>
              )}

              {/* Primary Order + QR buttons */}
              <div className="flex items-center gap-2.5 pt-1">
                <Link to={`/waiter/${t.id}`} className="flex-1">
                  <Button size="md" className="w-full">
                    <ShoppingBag className="w-4 h-4" />
                    {t.status === 'occupied' ? 'Add Items' : 'Take Order'}
                  </Button>
                </Link>
                <Button variant="secondary" size="md" onClick={() => showQrModal(t)} title="View QR Code">
                  <QrCode className="w-4 h-4" />
                  QR
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit Table Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit Table ${editing.tableNumber}` : 'Add Table'}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Table Number">
              <Input
                value={form.tableNumber}
                onChange={(e) => setForm({ ...form, tableNumber: e.target.value })}
                placeholder="01"
                required
              />
            </Field>
            <Field label="Seating Capacity">
              <Input
                type="number"
                min="1"
                max="100"
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                required
              />
            </Field>
          </div>
          <Field label="Section">
            <Input
              value={form.section}
              onChange={(e) => setForm({ ...form, section: e.target.value })}
              placeholder="Main Hall, Patio..."
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save' : 'Create Table'}</Button>
          </div>
        </form>
      </Modal>

      {/* QR Code Modal */}
      <Modal
        open={Boolean(qrTable)}
        title={`Table ${qrTable?.tableNumber} QR Code`}
        description="Scan to open or resume this table's active order session."
        onClose={() => setQrTable(null)}
      >
        <div className="flex flex-col items-center gap-5 py-2">
          {qrDataUrl && (
            <div className="p-4 bg-white rounded-3xl shadow-lg">
              <img src={qrDataUrl} alt={`QR for Table ${qrTable?.tableNumber}`} className="w-60 h-60 rounded-xl" />
            </div>
          )}
          <div className="text-center space-y-1">
            <p className="text-sm font-bold text-[#241710] dark:text-white">{restaurant?.name}</p>
            <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">
              {window.location.origin}/waiter/{qrTable?.id}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={downloadQr}>
              <Download className="w-4 h-4" />
              Download PNG
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" />
              Print
            </Button>
          </div>
        </div>
      </Modal>

      {/* Manage Table Modal (Edit / Transfer / Merge / Delete) */}
      <Modal
        open={Boolean(manageTable)}
        title={`Manage Table ${manageTable?.tableNumber}`}
        onClose={() => setManageTable(null)}
      >
        {manageTable && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => openEdit(manageTable)}>
                Edit Details
              </Button>
              {manageTable.status !== 'occupied' && (
                <Button variant="danger" size="sm" onClick={() => handleDelete(manageTable)}>
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Table
                </Button>
              )}
            </div>

            <div className="pt-4 border-t border-[#cbb79e]/40 dark:border-white/[0.08] space-y-3">
              <div className="flex gap-2">
                {manageTable.status === 'occupied' && (
                  <button
                    type="button"
                    onClick={() => setActionMode('transfer')}
                    className={`flex-1 py-2 px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                      actionMode === 'transfer' ? 'bg-[#e8452e] text-white' : 'glass-control'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Transfer Session
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActionMode('merge')}
                  className={`flex-1 py-2 px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${
                    actionMode === 'merge' ? 'bg-[#e8452e] text-white' : 'glass-control'
                  }`}
                >
                  <Merge className="w-3.5 h-3.5" />
                  Merge Table
                </button>
              </div>
              <Field label="Target Table">
                <Select value={transferTargetId} onChange={(e) => setTransferTargetId(e.target.value)}>
                  <option value="">Select destination table</option>
                  {tables
                    .filter((t) => t.id !== manageTable.id && (actionMode === 'merge' || t.status === 'empty'))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        Table {t.tableNumber} ({t.status} · {t.capacity} seats)
                      </option>
                    ))}
                </Select>
              </Field>
              <Button className="w-full" onClick={handleTransferOrMerge} disabled={!transferTargetId}>
                Confirm {actionMode === 'transfer' ? 'Transfer' : 'Merge'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
