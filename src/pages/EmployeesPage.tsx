import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Edit2, Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useAuth } from '@/src/context/AuthContext';
import { generateId, isValidName, isValidPhone, ROLE_LABELS, sanitizeName, sanitizePhone } from '@/src/lib/utils';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, StatusText } from '@/src/components/ui/Primitives';
import type { EmployeeRole, RestaurantMember } from '@/src/types';

export function EmployeesPage() {
  const { restaurant, writeAuditLog } = useAuth();
  const [members, setMembers] = useState<RestaurantMember[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantMember | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    username: '',
    email: '',
    phone: '',
    role: 'waiter' as EmployeeRole,
    shiftStart: '09:00',
    shiftEnd: '18:00',
    isActive: true,
  });

  useEffect(() => {
    if (!restaurant?.id) return;
    const rid = restaurant.id;
    const unsub = onSnapshot(
      query(collection(db, 'restaurants', rid, 'members'), limit(100)),
      (snap) => setMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RestaurantMember, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, `restaurants/${rid}/members`)
    );
    return unsub;
  }, [restaurant?.id]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      fullName: '',
      username: '',
      email: '',
      phone: '',
      role: 'waiter',
      shiftStart: '09:00',
      shiftEnd: '18:00',
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEdit = (m: RestaurantMember) => {
    setEditing(m);
    setForm({
      fullName: m.fullName,
      username: m.username || '',
      email: m.email || '',
      phone: m.phone || '',
      role: m.role,
      shiftStart: m.shiftStart || '09:00',
      shiftEnd: m.shiftEnd || '18:00',
      isActive: m.isActive,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurant?.id || !isValidName(form.fullName)) return;
    if (form.phone && !isValidPhone(form.phone)) return;
    const id = editing?.id || generateId('emp');
    try {
      await setDoc(
        doc(db, 'restaurants', restaurant.id, 'members', id),
        {
          uid: editing?.uid || id,
          restaurantId: restaurant.id,
          fullName: form.fullName.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          role: form.role,
          shiftStart: form.shiftStart,
          shiftEnd: form.shiftEnd,
          isActive: form.isActive,
          ...(editing ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await writeAuditLog(editing ? 'employee.updated' : 'employee.created', 'employee', `${form.fullName.trim()} (${form.role})`, id);
      setFormOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `restaurants/${restaurant.id}/members/${id}`);
    }
  };

  const toggleActive = async (m: RestaurantMember) => {
    if (!restaurant?.id || m.role === 'owner') return;
    try {
      await updateDoc(doc(db, 'restaurants', restaurant.id, 'members', m.id), {
        isActive: !m.isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `restaurants/${restaurant.id}/members/${m.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employees & Roles"
        subtitle="Manage restaurant staff, role-based access permissions, and shifts."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="w-3.5 h-3.5" />
            Add Employee
          </Button>
        }
      />

      {members.length === 0 ? (
        <EmptyState
          title="No staff added yet"
          description="Add managers, waiters, cashiers, and kitchen staff to track shifts and attendance."
          action={<Button onClick={openCreate}>Add First Employee</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#e5d5c1]/45 dark:bg-white/[0.04] text-left text-xs font-semibold text-[#6b5344] dark:text-stone-400">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Shift</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbb79e]/35 dark:divide-white/[0.07]">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-[#e5d5c1]/30 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#241710] dark:text-white">{m.fullName}</p>
                      {m.username && <p className="text-xs font-mono text-[#6b5344] dark:text-stone-400">@{m.username}</p>}
                    </td>
                    <td className="px-4 py-3">{ROLE_LABELS[m.role]}</td>
                    <td className="px-4 py-3 text-xs text-[#6b5344] dark:text-stone-400">
                      <p>{m.email || '—'}</p>
                      <p className="font-mono">{m.phone || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono tabular-nums text-[#6b5344] dark:text-stone-400">
                      {m.shiftStart || '09:00'}–{m.shiftEnd || '18:00'}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleActive(m)}
                        disabled={m.role === 'owner'}
                        className="cursor-pointer disabled:cursor-default"
                      >
                        <StatusText label={m.isActive ? 'Active' : 'Inactive'} tone={m.isActive ? 'emerald' : 'slate'} />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(m)}>
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={formOpen} title={editing ? 'Edit Employee' : 'Add Employee'} onClose={() => setFormOpen(false)}>
        <form onSubmit={handleSave} className="space-y-4">
          <Field label="Full Name" hint="Letters only, max 30 characters">
            <Input
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: sanitizeName(e.target.value) })}
              maxLength={30}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Username">
              <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </Field>
            <Field label="Role">
              <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as EmployeeRole })}>
                <option value="manager">Manager</option>
                <option value="waiter">Waiter</option>
                <option value="cashier">Cashier</option>
                <option value="kitchen">Kitchen Staff</option>
                <option value="owner">Owner</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Email">
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Phone" hint="10 digits integer only">
              <Input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: sanitizePhone(e.target.value) })}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Shift Start">
              <Input type="time" value={form.shiftStart} onChange={(e) => setForm({ ...form, shiftStart: e.target.value })} />
            </Field>
            <Field label="Shift End">
              <Input type="time" value={form.shiftEnd} onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Add Employee'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
